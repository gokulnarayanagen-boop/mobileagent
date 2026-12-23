package com.mobileagent.agent

import android.app.KeyguardManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.StatFs
import android.os.SystemClock
import android.provider.MediaStore
import android.view.Gravity
import android.view.WindowManager
import android.webkit.MimeTypeMap
import android.widget.TextView
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.mobileagent.R
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import java.util.zip.CRC32

/**
 * What a paired phone may do here: see this screen, touch it, and pass files.
 * Screen, touches and taking a file need "Let your phone control this device".
 * While the screen is being seen, a sign on it says so, with a way to stop.
 */
object MeshRemote {
    val PATHS = setOf("/screen", "/touch", "/file")

    /** "Let your phone control this device", as set in Devices. */
    @Volatile
    var allowed = false
        private set

    private const val WATCH_MS = 6_000L
    private const val MOST_FILE = 2L * 1024 * 1024 * 1024
    private const val SPARE = 200L * 1024 * 1024
    private const val CHANNEL = "dex_device_files"

    private val main = Handler(Looper.getMainLooper())
    private val shotLock = Any()
    private var lastShot = 0L

    @Volatile
    private var stopped = false
    private var sign: TextView? = null
    private val leave = Runnable { hideSign() }

    fun allow(on: Boolean) {
        allowed = on
        if (!on) main.post(leave)
    }

    fun answer(ctx: Context, head: MeshWire.Head, input: InputStream): MeshWire.Answer = when ("${head.method} ${head.path}") {
        "GET /screen" -> screen(ctx, head)
        "POST /touch" -> touch(ctx, MeshWire.readText(input, head.length, 64 * 1024))
        "POST /file" -> receive(ctx, head, input)
        "GET /file" -> give(ctx, head)
        else -> no(404, "unknown")
    }

    private fun no(status: Int, why: String) = MeshWire.Answer(status, JSONObject().put("error", why).toString())
    private fun yes(more: JSONObject.() -> Unit = {}) = MeshWire.Answer(200, JSONObject().put("ok", true).apply(more).toString())

    /** Why the screen can't be seen or touched now, or null when it can. */
    private fun refusal(): MeshWire.Answer? = when {
        !allowed -> no(403, "not_allowed")
        Build.VERSION.SDK_INT < Build.VERSION_CODES.R -> no(501, "too_old")
        AgentAccessibilityService.instance == null -> no(412, "no_access")
        stopped -> no(423, "stopped")
        else -> null
    }

    // ---- The screen ----

    private fun screen(ctx: Context, head: MeshWire.Head): MeshWire.Answer {
        val start = head.headers["x-start"] == "1"
        if (start) stopped = false
        refusal()?.let { return it }
        val svc = AgentAccessibilityService.instance ?: return no(412, "no_access")
        val power = ctx.getSystemService(Context.POWER_SERVICE) as PowerManager
        watch(svc, start)
        if (!power.isInteractive) {
            // The sign wakes the screen when it comes up.
            val until = SystemClock.elapsedRealtime() + if (start) 2_000 else 0
            while (!power.isInteractive && SystemClock.elapsedRealtime() < until) Thread.sleep(80)
            if (!power.isInteractive) return no(409, "asleep")
            Thread.sleep(400)
        }
        val shot = synchronized(shotLock) {
            // Android gives a picture about three times a second, one a second on Android 11.
            val gap = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) 345L else 1_020L
            var got: Pair<Bitmap?, Int> = null to 0
            for (turn in 1..2) {
                val wait = lastShot + gap - SystemClock.elapsedRealtime()
                if (wait > 0) Thread.sleep(wait)
                // Android counts from when it was asked, not from when the picture came.
                lastShot = SystemClock.elapsedRealtime()
                got = AgentAccessibilityService.grabScreen()
                if (got.second != TOO_SOON) break
            }
            got
        }
        val full = shot.first ?: return no(503, "no_picture")
        val side = (head.headers["x-side"]?.toIntOrNull() ?: 1280).coerceIn(480, 1920)
        val ratio = minOf(1f, side.toFloat() / maxOf(full.width, full.height))
        val small = if (ratio < 1f) Bitmap.createScaledBitmap(full, (full.width * ratio).toInt().coerceAtLeast(1), (full.height * ratio).toInt().coerceAtLeast(1), true) else full
        val out = ByteArrayOutputStream(160 * 1024)
        small.compress(Bitmap.CompressFormat.JPEG, 68, out)
        val bytes = out.toByteArray()
        val id = CRC32().apply { update(bytes) }.value.toString(36)
        val locked = (ctx.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).isKeyguardLocked
        val headers = mapOf(
            "X-Id" to id,
            "X-W" to full.width.toString(),
            "X-H" to full.height.toString(),
            "X-Locked" to if (locked) "1" else "0",
            "X-Dark" to if (isBlack(small)) "1" else "0",
        )
        if (small !== full) small.recycle()
        full.recycle()
        // Nothing moved: no need to send the same picture again.
        return if (id == head.headers["x-last"]) MeshWire.Answer(204, headers = headers) else MeshWire.Answer(200, bytes = bytes, headers = headers)
    }

    /** ERROR_TAKE_SCREENSHOT_INTERVAL_TIME_SHORT. */
    private const val TOO_SOON = 3

    /** Banks and films hide their screen: Android then gives a black one. */
    private fun isBlack(b: Bitmap): Boolean {
        var black = 0
        for (y in 0 until 20) for (x in 0 until 20) {
            if (b.getPixel((x * 2 + 1) * b.width / 40, (y * 2 + 1) * b.height / 40) and 0xFFFFFF == 0) black++
        }
        return black >= 380
    }

    // ---- The sign that says so ----

    private fun watch(svc: AgentAccessibilityService, start: Boolean) {
        main.post {
            main.removeCallbacks(leave)
            main.postDelayed(leave, WATCH_MS)
            if (start) hideSign()
            if (sign == null) showSign(svc)
        }
    }

    private fun showSign(svc: AgentAccessibilityService) {
        val dp = svc.resources.displayMetrics.density
        val view = TextView(svc).apply {
            text = "●  Your phone sees this screen  ·  Stop"
            textSize = 13f
            setTextColor(Color.WHITE)
            setPadding((16 * dp).toInt(), (9 * dp).toInt(), (16 * dp).toInt(), (9 * dp).toInt())
            background = GradientDrawable().apply {
                cornerRadius = 40 * dp
                setColor(0xF0C23B22.toInt())
            }
            contentDescription = "Your phone sees this screen. Tap to stop."
            setOnClickListener {
                stopped = true
                hideSign()
            }
        }
        @Suppress("DEPRECATION")
        val flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
            // The screen stays on while it is being looked at, and comes on for it.
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or
            WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
            WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
        val at = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, flags, PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            y = (6 * dp).toInt()
        }
        try {
            (svc.getSystemService(Context.WINDOW_SERVICE) as WindowManager).addView(view, at)
            sign = view
        } catch (_: Exception) {
            // Without the sign nothing is shown to the phone either.
            stopped = true
        }
    }

    private fun hideSign() {
        val view = sign ?: return
        sign = null
        try {
            (view.context.getSystemService(Context.WINDOW_SERVICE) as WindowManager).removeView(view)
        } catch (_: Exception) {
        }
    }

    // ---- Touches ----

    private fun touch(ctx: Context, body: String): MeshWire.Answer {
        refusal()?.let { return it }
        val svc = AgentAccessibilityService.instance ?: return no(412, "no_access")
        val ask = try { JSONObject(body) } catch (_: Exception) { return no(400, "bad") }
        watch(svc, false)
        val done = when {
            ask.has("points") -> {
                val list = ask.optJSONArray("points") ?: return no(400, "bad")
                val points = MeshWire.pointsOf((0 until list.length()).map { list.optDouble(it) }) ?: return no(400, "bad")
                svc.touchAt(points, ask.optLong("ms", 60))
            }
            ask.has("text") -> AgentAccessibilityService.performAction("type", 0, ask.optString("text").take(4_000)).first
            else -> when (val key = ask.optString("key")) {
                "back", "home", "recents", "enter", "lock" -> AgentAccessibilityService.performAction(key, 0, null).first
                "louder", "quieter" -> {
                    (ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager).adjustStreamVolume(
                        AudioManager.STREAM_MUSIC,
                        if (key == "louder") AudioManager.ADJUST_RAISE else AudioManager.ADJUST_LOWER,
                        AudioManager.FLAG_SHOW_UI,
                    )
                    true
                }
                else -> return no(400, "bad")
            }
        }
        return if (done) yes() else no(422, if (ask.has("text")) "no_box" else "not_done")
    }

    // ---- Files ----

    class Saved(val name: String, val path: String, val uri: Uri)

    /** Why a file can't be taken in, or null when it can. */
    private fun noRoom(size: Long): MeshWire.Answer? = when {
        Build.VERSION.SDK_INT < Build.VERSION_CODES.Q -> no(501, "too_old")
        size <= 0 -> no(400, "empty")
        size > MOST_FILE -> no(413, "too_big")
        StatFs(Environment.getExternalStorageDirectory().path).availableBytes < size + SPARE -> no(507, "no_room")
        else -> null
    }

    private fun receive(ctx: Context, head: MeshWire.Head, input: InputStream): MeshWire.Answer {
        // Asked first, before the whole file is on its way.
        if (head.headers["x-check"] == "1") return noRoom(head.headers["x-size"]?.toLongOrNull() ?: 0) ?: yes()
        noRoom(head.length)?.let { return it }
        val saved = try {
            save(ctx, MeshWire.unpack(head.headers["x-name"]), head.length, input)
        } catch (e: Exception) {
            return no(500, if (e is IOException) "broke_off" else "not_saved")
        }
        note(ctx, saved, MeshWire.unpack(head.headers["x-from"]).filter { it.code >= 32 }.take(40))
        return yes { put("name", saved.name) }
    }

    /** Puts what comes in into Downloads, under a name that isn't taken. A broken-off file is not kept. */
    fun save(ctx: Context, rawName: String, length: Long, input: InputStream): Saved {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) throw IllegalStateException("too_old")
        val name = MeshWire.cleanName(rawName)
        val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase()) ?: "application/octet-stream"
        val files = ctx.contentResolver
        val uri = files.insert(
            MediaStore.Downloads.EXTERNAL_CONTENT_URI,
            ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                put(MediaStore.MediaColumns.MIME_TYPE, mime)
                put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            },
        ) ?: throw IllegalStateException("not_saved")
        try {
            val whole = files.openOutputStream(uri)?.use { MeshWire.copyExactly(input, it, length) } ?: throw IllegalStateException("not_saved")
            if (!whole) throw IOException("broke_off")
            files.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
        } catch (e: Exception) {
            // Only the half file made just now.
            try { files.delete(uri, null, null) } catch (_: Exception) {}
            throw e
        }
        @Suppress("DEPRECATION")
        val columns = arrayOf(MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.DATA)
        files.query(uri, columns, null, null, null)?.use { c ->
            if (c.moveToFirst()) return Saved(c.getString(0) ?: name, c.getString(1).orEmpty(), uri)
        }
        return Saved(name, "", uri)
    }

    /** "resume.pdf from Phone": a tap opens it. Nothing opens by itself. */
    private fun note(ctx: Context, saved: Saved, from: String) {
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "Files from your devices", NotificationManager.IMPORTANCE_DEFAULT).apply { description = "When your phone or tablet sends a file here" })
        }
        val code = saved.uri.hashCode()
        val open = PendingIntent.getActivity(
            ctx, code,
            Intent(Intent.ACTION_VIEW).setDataAndType(saved.uri, ctx.contentResolver.getType(saved.uri)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val n = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_qs_dex)
            .setColor(0xFF0B7D70.toInt())
            .setContentTitle(saved.name)
            .setContentText("${if (from.isEmpty()) "Sent here" else "From $from"}. It is in Downloads; tap to open.")
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setAutoCancel(true)
            .setGroup("note")
            .setContentIntent(open)
            .build()
        try {
            NotificationManagerCompat.from(ctx).notify(code, n)
        } catch (_: SecurityException) {
        }
    }

    /** One file the phone asked for, from the shared folders only. */
    private fun give(ctx: Context, head: MeshWire.Head): MeshWire.Answer {
        if (!allowed) return no(403, "not_allowed")
        if (!PhoneFiles.allowed(ctx)) return no(412, "no_files")
        val file = try {
            java.io.File(MeshWire.unpack(head.headers["x-path"])).canonicalFile
        } catch (_: IOException) {
            return no(400, "bad")
        }
        if (!PhoneFiles.isShared(file.path)) return no(403, "not_shared")
        if (!file.isFile) return no(404, "gone")
        if (file.length() == 0L) return no(400, "empty")
        return MeshWire.Answer(200, file = file, headers = mapOf("X-Name" to MeshWire.pack(file.name)))
    }
}
