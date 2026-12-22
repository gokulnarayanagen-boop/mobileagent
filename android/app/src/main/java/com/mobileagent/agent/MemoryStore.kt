package com.mobileagent.agent

import android.Manifest
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.net.Uri
import android.os.Build
import android.provider.ContactsContract
import android.provider.Telephony
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyStore
import java.security.SecureRandom
import java.text.Normalizer
import java.util.Calendar
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.Mac
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** The moment Dex was installed. Nothing older is read or kept, from any app. */
object ReadingSince {
    fun ms(ctx: Context): Long {
        val prefs = ctx.getSharedPreferences("dex_sms_policy", Context.MODE_PRIVATE)
        val saved = prefs.getLong("sms_since_ms", 0L)
        if (saved > 0L) return saved
        val cutoff = try {
            val pm = ctx.packageManager
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(ctx.packageName, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(ctx.packageName, 0)
            }
            maxOf(info.firstInstallTime, info.lastUpdateTime)
        } catch (_: Exception) {
            System.currentTimeMillis()
        }
        prefs.edit().putLong("sms_since_ms", cutoff).apply()
        return cutoff
    }
}

data class Remembered(
    val id: String,
    val kind: String,
    val app: String,
    val who: String,
    val body: String,
    val at: Long,
    val mine: Boolean,
    /** Group name for a message, the picture's address for a screenshot. */
    val extra: String,
    val score: Int = 0,
)

/**
 * What Dex remembers, on this phone only: messages from chat apps, the words
 * in screenshots and the night diary. Every entry is locked with a key that
 * itself is locked by the phone's keystore. SMS are not copied: the phone
 * keeps those, and they are searched where they are.
 */
object MemoryStore {
    const val CHAT = "chat"
    const val SHOT = "shot"
    const val DIARY = "diary"

    private const val PREFS = "dex_memory"
    private const val WRAP_ALIAS = "dex.memory.v1"
    private const val MOST = 40_000

    private class Db(ctx: Context) : SQLiteOpenHelper(ctx, "dex_memory.db", null, 1) {
        override fun onCreate(db: SQLiteDatabase) {
            db.execSQL(
                "CREATE TABLE items (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, app TEXT NOT NULL, " +
                    "ref TEXT NOT NULL UNIQUE, at INTEGER NOT NULL, mine INTEGER NOT NULL DEFAULT 0, locked BLOB NOT NULL)"
            )
            db.execSQL("CREATE INDEX items_at ON items (at)")
        }

        override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit
    }

    @Volatile private var db: Db? = null
    @Volatile private var dataKey: SecretKeySpec? = null
    private var purgedOn = 0L

    private fun open(ctx: Context): SQLiteDatabase =
        (db ?: synchronized(this) { db ?: Db(ctx.applicationContext).also { db = it } }).writableDatabase

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    // ---- Locking ------------------------------------------------------------

    private fun wrapKey(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(WRAP_ALIAS, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(
                KeyGenParameterSpec.Builder(WRAP_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build()
            )
            generateKey()
        }
    }

    private fun seal(key: SecretKey, plain: ByteArray): ByteArray {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, key)
        return c.iv + c.doFinal(plain)
    }

    private fun unseal(key: SecretKey, sealed: ByteArray): ByteArray {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, sealed, 0, 12))
        return c.doFinal(sealed, 12, sealed.size - 12)
    }

    /** One key for the entries, itself locked by the keystore: fast to use, useless off this phone. */
    private fun key(ctx: Context): SecretKeySpec {
        dataKey?.let { return it }
        synchronized(this) {
            dataKey?.let { return it }
            val saved = prefs(ctx).getString("key", null)
            if (saved != null) {
                try {
                    return SecretKeySpec(unseal(wrapKey(), Base64.decode(saved, Base64.NO_WRAP)), "AES").also { dataKey = it }
                } catch (_: Exception) {
                    // The phone's key is gone (a factory reset, a copied app): what it locked can't be opened by anyone.
                    open(ctx).delete("items", null, null)
                }
            }
            val fresh = ByteArray(32).also { SecureRandom().nextBytes(it) }
            prefs(ctx).edit().putString("key", Base64.encodeToString(seal(wrapKey(), fresh), Base64.NO_WRAP)).commit()
            return SecretKeySpec(fresh, "AES").also { dataKey = it }
        }
    }

    private fun mark(ctx: Context, text: String): String =
        Mac.getInstance("HmacSHA256").run {
            init(key(ctx))
            Base64.encodeToString(doFinal(text.toByteArray()), Base64.NO_WRAP or Base64.NO_PADDING)
        }

    // ---- What may be kept ---------------------------------------------------

    fun isOn(ctx: Context, kind: String): Boolean = prefs(ctx).getBoolean("keep_$kind", true)

    /** Months to keep things for; 0 is always. */
    fun months(ctx: Context): Int = prefs(ctx).getInt("months", 12)

    fun settings(ctx: Context): JSONObject = JSONObject()
        .put("chats", isOn(ctx, CHAT))
        .put("bank", isOn(ctx, "bank"))
        .put("shots", isOn(ctx, SHOT))
        .put("diary", isOn(ctx, DIARY))
        .put("months", months(ctx))

    fun change(ctx: Context, next: JSONObject) {
        val e = prefs(ctx).edit()
        for ((name, kind) in listOf("chats" to CHAT, "bank" to "bank", "shots" to SHOT, "diary" to DIARY)) {
            if (next.has(name)) e.putBoolean("keep_$kind", next.getBoolean(name))
        }
        if (next.has("months")) e.putInt("months", next.getInt("months"))
        if (next.has("hidden")) e.putString("hidden", next.getJSONArray("hidden").toString())
        e.commit()
        purge(ctx, true)
    }

    private fun isHidden(ctx: Context, who: String): Boolean {
        val list = try { JSONArray(prefs(ctx).getString("hidden", "[]")) } catch (_: Exception) { return false }
        val name = fold(who)
        return (0 until list.length()).any { fold(list.optString(it)) == name }
    }

    private val OTP = Regex(
        "\\b(?:otp|one[- ]time (?:password|pin|code)|verification code|security code|login code|passcode)\\b",
        RegexOption.IGNORE_CASE,
    )

    /** Codes are never kept, wherever they come from. */
    fun isOtp(text: String): Boolean = OTP.containsMatchIn(text) && Regex("\\d{4,8}").containsMatchIn(text)

    // ---- Adding and reading -------------------------------------------------

    fun add(ctx: Context, kind: String, app: String, who: String, body: String, at: Long, mine: Boolean, ref: String, extra: String = ""): Boolean {
        if (body.isBlank() || !isOn(ctx, kind) || at < ReadingSince.ms(ctx)) return false
        if (kind != DIARY && (isOtp(body) || isHidden(ctx, who) || (extra.isNotEmpty() && kind == CHAT && isHidden(ctx, extra)))) return false
        return try {
            val plain = JSONObject().put("w", who).put("b", body.take(8000)).put("x", extra).toString()
            val row = open(ctx).insertWithOnConflict("items", null, ContentValues().apply {
                put("kind", kind)
                put("app", app)
                put("ref", mark(ctx, ref))
                put("at", at)
                put("mine", if (mine) 1 else 0)
                put("locked", seal(key(ctx), plain.toByteArray()))
            }, SQLiteDatabase.CONFLICT_IGNORE)
            purge(ctx, false)
            row >= 0
        } catch (_: Exception) {
            false
        }
    }

    fun has(ctx: Context, ref: String): Boolean = try {
        open(ctx).rawQuery("SELECT 1 FROM items WHERE ref = ?", arrayOf(mark(ctx, ref))).use { it.moveToFirst() }
    } catch (_: Exception) {
        false
    }

    private fun each(ctx: Context, where: String?, args: Array<String>?, limit: Int, use: (Remembered) -> Unit) {
        val k = key(ctx)
        open(ctx).query("items", arrayOf("id", "kind", "app", "at", "mine", "locked"), where, args, null, null, "at DESC", limit.toString()).use { c ->
            while (c.moveToNext()) {
                val o = try { JSONObject(String(unseal(k, c.getBlob(5)))) } catch (_: Exception) { continue }
                use(Remembered("m${c.getLong(0)}", c.getString(1), c.getString(2), o.optString("w"), o.optString("b"), c.getLong(3), c.getInt(4) == 1, o.optString("x")))
            }
        }
    }

    fun list(ctx: Context, kind: String, limit: Int): List<Remembered> {
        val out = mutableListOf<Remembered>()
        each(ctx, "kind = ?", arrayOf(kind), limit) { out.add(it) }
        return out
    }

    /** New words for an entry; an empty title leaves the old one. */
    fun rewrite(ctx: Context, id: String, body: String, title: String): Boolean {
        val row = id.removePrefix("m").toLongOrNull() ?: return false
        var old: Remembered? = null
        each(ctx, "id = ?", arrayOf(row.toString()), 1) { old = it }
        val o = old ?: return false
        val plain = JSONObject().put("w", o.who).put("b", body.take(8000)).put("x", title.ifEmpty { o.extra }).toString()
        return open(ctx).update("items", ContentValues().apply { put("locked", seal(key(ctx), plain.toByteArray())) }, "id = ?", arrayOf(row.toString())) > 0
    }

    fun remove(ctx: Context, id: String): Boolean {
        val row = id.removePrefix("m").toLongOrNull() ?: return false
        return open(ctx).delete("items", "id = ?", arrayOf(row.toString())) > 0
    }

    fun count(ctx: Context, kind: String): Int = try {
        open(ctx).rawQuery("SELECT COUNT(*) FROM items WHERE kind = ?", arrayOf(kind)).use { if (it.moveToFirst()) it.getInt(0) else 0 }
    } catch (_: Exception) {
        0
    }

    /** Everything, and the key: what was there can't be brought back. */
    fun forget(ctx: Context) {
        synchronized(this) {
            open(ctx).delete("items", null, null)
            try { open(ctx).execSQL("VACUUM") } catch (_: Exception) {}
            prefs(ctx).edit().remove("key").remove("swiped").remove("day").remove("spoken").commit()
            dataKey = null
        }
        NotificationStore.clearSwiped()
    }

    private fun purge(ctx: Context, now: Boolean) {
        val today = System.currentTimeMillis() / 86_400_000L
        if (!now && purgedOn == today) return
        purgedOn = today
        try {
            val m = months(ctx)
            if (m > 0) {
                val cutoff = Calendar.getInstance().apply { add(Calendar.MONTH, -m) }.timeInMillis
                open(ctx).delete("items", "at < ?", arrayOf(cutoff.toString()))
            }
            open(ctx).execSQL("DELETE FROM items WHERE kind != '$DIARY' AND id NOT IN (SELECT id FROM items ORDER BY at DESC LIMIT $MOST)")
        } catch (_: Exception) {
        }
    }

    // ---- A small locked note (chats swiped away but not answered) -----------

    fun saveNote(ctx: Context, name: String, text: String) {
        try {
            prefs(ctx).edit().putString(name, Base64.encodeToString(seal(key(ctx), text.toByteArray()), Base64.NO_WRAP)).apply()
        } catch (_: Exception) {
        }
    }

    fun readNote(ctx: Context, name: String): String? {
        val raw = prefs(ctx).getString(name, null) ?: return null
        return try { String(unseal(key(ctx), Base64.decode(raw, Base64.NO_WRAP))) } catch (_: Exception) { null }
    }

    // ---- Search -------------------------------------------------------------

    fun fold(s: String): String =
        Normalizer.normalize(s.lowercase(), Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "").trim()

    /** A word counts where a word starts: "fri" finds "Friday", "art" does not find "party". */
    private fun hits(text: String, words: List<String>): Int {
        if (text.isEmpty()) return 0
        val t = " " + fold(text).replace(Regex("[^\\p{L}\\p{N}₹]+"), " ") + " "
        return words.count { t.contains(" $it") }
    }

    private fun canRead(ctx: Context, p: String) = ContextCompat.checkSelfPermission(ctx, p) == PackageManager.PERMISSION_GRANTED

    private fun digits(s: String): String = s.filter { it.isDigit() }.takeLast(10)

    private fun nameFor(ctx: Context, address: String, cache: HashMap<String, String>): String = cache.getOrPut(address) {
        if (address.none { it.isDigit() } || !canRead(ctx, Manifest.permission.READ_CONTACTS)) return@getOrPut ""
        try {
            val uri = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(address))
            ctx.contentResolver.query(uri, arrayOf(ContactsContract.PhoneLookup.DISPLAY_NAME), null, null, null)?.use {
                if (it.moveToFirst()) it.getString(0) else ""
            }.orEmpty()
        } catch (_: Exception) {
            ""
        }
    }

    /** Numbers of the people whose name has one of these words. */
    private fun numbersOf(ctx: Context, words: List<String>): Set<String> {
        if (!canRead(ctx, Manifest.permission.READ_CONTACTS)) return emptySet()
        val out = HashSet<String>()
        try {
            ctx.contentResolver.query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                arrayOf(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER),
                null, null, null,
            )?.use { c ->
                while (c.moveToNext()) {
                    if (hits(c.getString(0).orEmpty(), words) > 0) out.add(digits(c.getString(1).orEmpty()))
                }
            }
        } catch (_: Exception) {
        }
        return out
    }

    /**
     * Everything that has these words, best first: a name counts for more than
     * a word in the text. SMS come straight from the phone.
     */
    fun search(ctx: Context, words: List<String>, limit: Int, from: Long, to: Long): List<Remembered> {
        val want = words.map { fold(it).replace(Regex("[^\\p{L}\\p{N}₹]+"), "") }.filter { it.isNotEmpty() }.distinct()
        if (want.isEmpty()) return emptyList()
        val since = maxOf(from, ReadingSince.ms(ctx))
        val out = mutableListOf<Remembered>()
        each(ctx, "at >= ? AND at < ?", arrayOf(since.toString(), to.toString()), MOST) { r ->
            val s = hits(r.who, want) * 2 + hits(r.extra.takeIf { r.kind == CHAT }.orEmpty(), want) + hits(r.body, want)
            if (s > 0) out.add(r.copy(score = s))
        }
        if (canRead(ctx, Manifest.permission.READ_SMS)) {
            val people = numbersOf(ctx, want)
            val names = HashMap<String, String>()
            val bank = isOn(ctx, "bank")
            try {
                ctx.contentResolver.query(
                    Telephony.Sms.CONTENT_URI,
                    arrayOf(Telephony.Sms._ID, Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE, Telephony.Sms.TYPE),
                    "${Telephony.Sms.DATE} >= ? AND ${Telephony.Sms.DATE} < ?",
                    arrayOf(since.toString(), to.toString()),
                    "${Telephony.Sms.DATE} DESC",
                )?.use { c ->
                    var seen = 0
                    while (c.moveToNext() && seen < 8000) {
                        seen += 1
                        val address = c.getString(1).orEmpty()
                        val body = c.getString(2).orEmpty()
                        val byName = if (people.isNotEmpty() && digits(address) in people) 2 else hits(address, want)
                        val s = byName + hits(body, want)
                        if (s == 0 || isOtp(body)) continue
                        val company = address.any { it.isLetter() }
                        if (company && !bank) continue
                        val who = nameFor(ctx, address, names).ifEmpty { address }
                        if (isHidden(ctx, who)) continue
                        out.add(Remembered("s${c.getString(0)}", "sms", "SMS", who, body, c.getLong(3), c.getInt(4) != Telephony.Sms.MESSAGE_TYPE_INBOX, "", s))
                    }
                }
            } catch (_: Exception) {
            }
        }
        return out.sortedWith(compareByDescending<Remembered> { it.score }.thenByDescending { it.at }).take(limit)
    }
}
