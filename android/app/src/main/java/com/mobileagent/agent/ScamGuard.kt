package com.mobileagent.agent

import android.content.Context
import androidx.core.app.NotificationManagerCompat
import org.json.JSONObject

/** Warns about a message that looks fake the moment it comes, checked on this phone only. */
object ScamGuard {
    private const val PREFS = "dex_scam"
    @Volatile private var checker: ScamCheck? = null

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    private fun get(ctx: Context): ScamCheck = checker ?: ScamCheck(
        JSONObject(ctx.assets.open("scam.json").bufferedReader().use { it.readText() })
    ).also { checker = it }

    fun isOn(ctx: Context): Boolean = prefs(ctx).getBoolean("on", true)
    fun setOn(ctx: Context, on: Boolean) { prefs(ctx).edit().putBoolean("on", on).commit() }

    private fun list(ctx: Context, name: String): Set<String> = prefs(ctx).getStringSet(name, emptySet()).orEmpty()

    /** The same sender, however the number is written: "+91 98765 43210" is "9876543210". */
    private fun key(sender: String): String = if (ScamCheck.isNumber(sender)) sender.filter { it.isDigit() }.takeLast(10) else MemoryStore.fold(sender)

    /** "quiet": no more alerts from them. "trusted": no more warnings about them. */
    fun mark(ctx: Context, sender: String, name: String, on: Boolean) {
        val s = key(sender)
        prefs(ctx).edit().putStringSet(name, if (on) list(ctx, name) + s else list(ctx, name) - s).commit()
        // Settled: the warning that is still up goes too.
        if (on) NotificationManagerCompat.from(ctx).cancel("scam|$s".hashCode())
    }

    fun marked(ctx: Context, name: String): Set<String> = list(ctx, name)
    fun isQuiet(ctx: Context, sender: String): Boolean = key(sender) in list(ctx, "quiet")

    /** An alert shows the contact's name; a number, or a "~name" they gave themselves, is nobody the user knows. */
    fun isKnown(sender: String): Boolean = !sender.startsWith("~") && !ScamCheck.isCompany(sender) && !ScamCheck.isNumber(sender) && sender.any { it.isLetter() }

    fun onMessage(ctx: Context, app: String, sender: String, text: String) {
        if (!isOn(ctx) || key(sender) in list(ctx, "trusted") || isQuiet(ctx, sender)) return
        val hit = try { get(ctx).check(sender, isKnown(sender), text) } catch (_: Exception) { null } ?: return
        val title = when {
            "secret" in hit.reasons -> "Do not share that code"
            "app" in hit.reasons -> "Do not install that"
            hit.link.isNotEmpty() -> "Do not tap that link"
            else -> "This message looks fake"
        }
        val whose = if (hit.pretends.isNotEmpty()) "It is not ${hit.pretends}. " else ""
        RulesEngine.post(ctx, "scam|${key(sender)}".hashCode(), title, "$whose$app from $sender. Tap to see why.", "scam")
    }
}
