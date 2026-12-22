package com.mobileagent.agent

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.mobileagent.MainActivity
import com.mobileagent.R
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar

/**
 * "When Amma messages and I do not look for 10 minutes, ring loudly." The
 * rules are written by src/day/rules.ts; here they are watched and carried
 * out, with Dex open or closed. Nothing here ever sends a message or money.
 */
object RulesEngine {
    private const val PREFS = "dex_rules"
    private const val CHANNEL = "dex_rules"
    const val ACTION_CHECK = "com.mobileagent.RULE_CHECK"
    const val ACTION_TIME = "com.mobileagent.RULE_TIME"
    const val ACTION_STOP = "com.mobileagent.RULE_STOP"
    const val ACTION_MINE = "com.mobileagent.RULE_MINE"

    private val main = Handler(Looper.getMainLooper())
    private var receiver: BroadcastReceiver? = null
    private var devices: AudioDeviceCallback? = null
    private var headphonesOn = false
    private var lastBattery = -1
    private var ringer: MediaPlayer? = null
    /** The chat it rings for: opening that chat stops it. */
    private var ringsFor = ""
    private var volumeBefore = -1
    private var alarmAt = 0L

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun all(ctx: Context): JSONArray = try { JSONArray(prefs(ctx).getString("rules", "[]")) } catch (_: Exception) { JSONArray() }

    private fun live(ctx: Context): List<JSONObject> = all(ctx).let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) }.filter { it.optBoolean("on", true) } }

    private fun on(ctx: Context, type: String) = live(ctx).filter { it.optJSONObject("when")?.optString("type") == type }

    fun save(ctx: Context, rules: JSONArray) {
        val before = all(ctx)
        for (i in 0 until before.length()) before.optJSONObject(i)?.let { alarms(ctx).cancel(timed(ctx, it.optString("id"))) }
        prefs(ctx).edit().putString("rules", rules.toString()).commit()
        schedule(ctx)
    }

    /** When each rule last did something: id → { at, count }. */
    fun history(ctx: Context): JSONObject = try { JSONObject(prefs(ctx).getString("history", "{}")!!) } catch (_: Exception) { JSONObject() }

    private fun note(ctx: Context, id: String) {
        val h = history(ctx)
        val old = h.optJSONObject(id)
        h.put(id, JSONObject().put("at", System.currentTimeMillis()).put("count", (old?.optInt("count") ?: 0) + 1))
        prefs(ctx).edit().putString("history", h.toString()).apply()
    }

    // ---- Watching -----------------------------------------------------------

    /** While the notification access is on, Android keeps this process alive: the place to listen from. */
    fun start(ctx: Context) {
        val app = ctx.applicationContext
        schedule(app)
        if (receiver == null) {
            receiver = object : BroadcastReceiver() {
                override fun onReceive(c: Context, i: Intent) {
                    when (i.action) {
                        Intent.ACTION_POWER_CONNECTED -> on(app, "charging").filter { inside(it.getJSONObject("when")) }.forEach { run(app, it, "") }
                        Intent.ACTION_BATTERY_CHANGED -> battery(app, i)
                    }
                }
            }
            val f = IntentFilter().apply {
                addAction(Intent.ACTION_POWER_CONNECTED)
                addAction(Intent.ACTION_BATTERY_CHANGED)
            }
            ContextCompat.registerReceiver(app, receiver, f, ContextCompat.RECEIVER_EXPORTED)
        }
        if (devices == null) {
            val audio = app.getSystemService(Context.AUDIO_SERVICE) as AudioManager
            headphonesOn = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { isHeadphones(it) }
            devices = object : AudioDeviceCallback() {
                override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) {
                    if (headphonesOn || added.none { isHeadphones(it) }) return
                    headphonesOn = true
                    on(app, "headphones").forEach { run(app, it, "") }
                }

                override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) {
                    headphonesOn = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any { isHeadphones(it) }
                }
            }.also { audio.registerAudioDeviceCallback(it, main) }
        }
    }

    private fun isHeadphones(d: AudioDeviceInfo): Boolean = d.isSink && d.type in setOf(
        AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_USB_HEADSET, 26 /* BLE headset */,
    )

    private fun battery(ctx: Context, i: Intent) {
        val scale = i.getIntExtra(BatteryManager.EXTRA_SCALE, 100).coerceAtLeast(1)
        val now = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) * 100 / scale
        val before = lastBattery
        lastBattery = now
        if (before < 0 || now >= before) return
        on(ctx, "battery").filter { val b = it.getJSONObject("when").optInt("below", 15); now < b && before >= b }.forEach { run(ctx, it, "$now%") }
    }

    /** "after 23:00": until six in the morning. No time given: always. */
    private fun inside(w: JSONObject): Boolean {
        val after = minutes(w.optString("after")) ?: return true
        val c = Calendar.getInstance()
        val now = c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE)
        val until = if (after >= 18 * 60) 6 * 60 else 24 * 60
        return if (after < until) now in after until until else now >= after || now < until
    }

    private fun minutes(t: String): Int? {
        val m = Regex("^(\\d{1,2}):(\\d{2})$").find(t) ?: return null
        return m.groupValues[1].toInt() * 60 + m.groupValues[2].toInt()
    }

    private fun same(a: String, b: String): Boolean {
        val x = MemoryStore.fold(a).split(Regex("[^\\p{L}\\p{N}]+")).filter { it.isNotEmpty() }
        val y = MemoryStore.fold(b).split(Regex("[^\\p{L}\\p{N}]+")).filter { it.isNotEmpty() }
        return y.isNotEmpty() && x.containsAll(y)
    }

    /** A new message, from a chat app or by SMS. */
    fun onMessage(ctx: Context, key: String, who: String, group: String, text: String, at: Long) {
        for (r in live(ctx)) {
            val w = r.optJSONObject("when") ?: continue
            val person = w.optString("who")
            when (w.optString("type")) {
                "unseen" -> if (group.isEmpty() && same(who, person)) check(ctx, r.optString("id"), key, at, w.optInt("minutes", 10))
                "message" -> {
                    val word = w.optString("word")
                    val byName = person.isEmpty() || same(who, person) || (group.isNotEmpty() && same(group, person))
                    if ((person.isNotEmpty() || word.isNotEmpty()) && byName && (word.isEmpty() || MemoryStore.fold(text).contains(MemoryStore.fold(word)))) run(ctx, r, "$who: $text", key)
                }
            }
        }
        val nudge = nudge(ctx)
        if (group.isEmpty() && nudge.optBoolean("on")) {
            val names = nudge.optJSONArray("who") ?: JSONArray()
            if ((0 until names.length()).any { same(who, names.optString(it)) }) check(ctx, "nudge", key, at, nudge.optInt("minutes", 30))
        }
    }

    fun nudge(ctx: Context): JSONObject = try { JSONObject(prefs(ctx).getString("nudge", "{}")!!) } catch (_: Exception) { JSONObject() }
    fun saveNudge(ctx: Context, o: JSONObject) {
        prefs(ctx).edit().putString("nudge", o.toString()).commit()
        // Whoever is waiting already counts too, from when they wrote. One note a message, however often this is saved.
        val names = o.optJSONArray("who") ?: JSONArray()
        val told = told(ctx)
        for (n in NotificationStore.waiting()) {
            stopCheck(ctx, "nudge", n.key)
            val on = o.optBoolean("on") && !n.isGroup && (0 until names.length()).any { same(n.title, names.optString(it)) }
            if (on && told.optLong(n.key) < n.timestamp) check(ctx, "nudge", n.key, n.timestamp, o.optInt("minutes", 30))
        }
    }

    /** Chats a note was sent about: key → when they had written. */
    private fun told(ctx: Context): JSONObject = try { JSONObject(prefs(ctx).getString("told", "{}")!!) } catch (_: Exception) { JSONObject() }

    fun onPayment(ctx: Context, text: String) {
        val amount = Payments.wentOut(text) ?: return
        on(ctx, "payment").filter { amount > it.getJSONObject("when").optDouble("over", 0.0) }.forEach { run(ctx, it, text, amount = amount) }
    }

    /** The clock's alarm was ringing and has been stopped. */
    fun onAlarmDone(ctx: Context) {
        val now = System.currentTimeMillis()
        if (now - alarmAt < 30 * 60_000L) return
        alarmAt = now
        on(ctx, "alarm").forEach { run(ctx, it, "") }
    }

    // ---- Timers -------------------------------------------------------------

    private fun alarms(ctx: Context) = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager

    private fun wake(ctx: Context, at: Long, pi: PendingIntent) {
        if (PlansModule.canExact(ctx)) alarms(ctx).setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        else alarms(ctx).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
    }

    private fun check(ctx: Context, id: String, key: String, at: Long, mins: Int) {
        val i = Intent(ctx, RuleReceiver::class.java).setAction(ACTION_CHECK).putExtra("id", id).putExtra("key", key).putExtra("at", at)
        // One timer per person and rule: it starts with the first message, not the last.
        val pi = PendingIntent.getBroadcast(ctx, "$id|$key".hashCode(), i, PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)
        if (pi != null) return
        val now = System.currentTimeMillis()
        wake(ctx, maxOf(minOf(at, now) + mins * 60_000L, now + 60_000L), PendingIntent.getBroadcast(ctx, "$id|$key".hashCode(), i, PendingIntent.FLAG_IMMUTABLE))
    }

    private fun stopCheck(ctx: Context, id: String, key: String) {
        PendingIntent.getBroadcast(ctx, "$id|$key".hashCode(), Intent(ctx, RuleReceiver::class.java).setAction(ACTION_CHECK), PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)?.let {
            alarms(ctx).cancel(it)
            it.cancel()
        }
    }

    /** Opened or answered: the clock starts again with their next message. */
    fun onSeen(ctx: Context, key: String) {
        if (key.isNotEmpty() && key == ringsFor) main.post { stopRinging(ctx) }
        stopCheck(ctx, "nudge", key)
        on(ctx, "unseen").forEach { stopCheck(ctx, it.optString("id"), key) }
    }

    fun onCheck(ctx: Context, i: Intent) {
        val id = i.getStringExtra("id").orEmpty()
        val key = i.getStringExtra("key").orEmpty()
        stopCheck(ctx, id, key)
        val waits = NotificationStore.waiting().firstOrNull { it.key == key } ?: return
        if (id == "nudge") {
            val told = told(ctx)
            // Only what is still there is kept.
            val kept = JSONObject().put(key, waits.timestamp)
            for (n in NotificationStore.waiting()) if (n.key != key && told.has(n.key)) kept.put(n.key, told.optLong(n.key))
            prefs(ctx).edit().putString("told", kept.toString()).apply()
            post(ctx, "nudge|$key".hashCode(), "${waits.title} is waiting", waits.text.lines().last(), "people")
            return
        }
        live(ctx).firstOrNull { it.optString("id") == id }?.let { run(ctx, it, "${waits.title}: ${waits.text.lines().last()}", key) }
    }

    private fun timed(ctx: Context, id: String) = PendingIntent.getBroadcast(
        ctx, "time|$id".hashCode(), Intent(ctx, RuleReceiver::class.java).setAction(ACTION_TIME).putExtra("id", id),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    /** The next ring of every "at 10 PM" rule. Also after a restart of the phone. */
    fun schedule(ctx: Context) {
        for (r in on(ctx, "time")) {
            val w = r.getJSONObject("when")
            val at = minutes(w.optString("at")) ?: continue
            val days = w.optJSONArray("days")
            val c = Calendar.getInstance().apply { set(Calendar.HOUR_OF_DAY, at / 60); set(Calendar.MINUTE, at % 60); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0) }
            for (i in 0 until 8) {
                val day = c.get(Calendar.DAY_OF_WEEK) - 1
                val fits = days == null || days.length() == 0 || (0 until days.length()).any { days.optInt(it) == day }
                if (fits && c.timeInMillis > System.currentTimeMillis() + 1000) {
                    wake(ctx, c.timeInMillis, timed(ctx, r.optString("id")))
                    break
                }
                c.add(Calendar.DAY_OF_YEAR, 1)
            }
        }
    }

    fun onTime(ctx: Context, id: String) {
        on(ctx, "time").firstOrNull { it.optString("id") == id }?.let { run(ctx, it, "") }
        schedule(ctx)
    }

    // ---- Doing --------------------------------------------------------------

    private fun run(ctx: Context, rule: JSONObject, about: String, key: String = "", amount: Double = 0.0) {
        val t = rule.optJSONObject("then") ?: return
        val id = rule.optString("id")
        val audio = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val code = "rule|$id".hashCode()
        val ok = try {
            when (t.optString("type")) {
                "ring" -> { ring(ctx, code, key, about.substringBefore(":").ifEmpty { "Dex" }, about.substringAfter(": ", about)); true }
                "dnd" -> quiet(ctx, t.optBoolean("on", true))
                "ringer" -> {
                    audio.ringerMode = when (t.optString("mode")) { "silent" -> AudioManager.RINGER_MODE_SILENT; "vibrate" -> AudioManager.RINGER_MODE_VIBRATE; else -> AudioManager.RINGER_MODE_NORMAL }
                    true
                }
                "volume" -> {
                    val most = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
                    audio.setStreamVolume(AudioManager.STREAM_MUSIC, (most * t.optInt("level", 50) / 100f).toInt().coerceIn(0, most), 0)
                    true
                }
                "ask" -> { askPayment(ctx, code, amount, about); true }
                "brief" -> { speakDay(ctx); true }
                "read" -> { DayNotes.speak(ctx, if (about.contains(": ")) "Message from ${about.replaceFirst(": ", ". ")}" else about); true }
                "say" -> { DayNotes.speak(ctx, t.optString("text")); true }
                "play" -> open(ctx, code, Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com/results?search_query=${Uri.encode(t.optString("query"))}")), "Play ${t.optString("query")}")
                "open" -> {
                    val i = launch(ctx, t.optString("app"))
                    i != null && open(ctx, code, i, "Open ${t.optString("app")}")
                }
                "tell" -> { post(ctx, code, t.optString("text").ifEmpty { "Dex" }.replaceFirstChar { it.uppercase() }, about, "today"); true }
                else -> false
            }
        } catch (_: SecurityException) {
            false
        } catch (_: Exception) {
            false
        }
        if (ok) note(ctx, id)
        else post(ctx, code, "Dex could not do this", "${t.optString("say")} needs one more permission. Tap to see it.", "rules")
    }

    /** Notification access is enough for Do Not Disturb. */
    private fun quiet(ctx: Context, on: Boolean): Boolean {
        val svc = AgentNotificationListenerService.instance
        if (svc != null) {
            svc.requestInterruptionFilter(if (on) 2 /* priority only */ else 1 /* everything */)
            return true
        }
        val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (!nm.isNotificationPolicyAccessGranted) return false
        nm.setInterruptionFilter(if (on) NotificationManager.INTERRUPTION_FILTER_PRIORITY else NotificationManager.INTERRUPTION_FILTER_ALL)
        return true
    }

    /** Behind other apps Android lets an app open only with "show over other apps"; else it is one tap away. */
    private fun open(ctx: Context, code: Int, i: Intent, title: String): Boolean {
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (Settings.canDrawOverlays(ctx)) {
            ctx.startActivity(i)
            return true
        }
        val pi = PendingIntent.getActivity(ctx, code, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        show(ctx, code, builder(ctx).setContentTitle(title).setContentText("Tap to start").setContentIntent(pi))
        return true
    }

    private fun launch(ctx: Context, name: String): Intent? {
        val pm = ctx.packageManager
        val want = name.lowercase()
        val app = pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
            .map { it.loadLabel(pm).toString().lowercase() to it.activityInfo.packageName }
            .let { l -> l.firstOrNull { it.first == want } ?: l.firstOrNull { it.first.startsWith(want) } ?: l.firstOrNull { it.first.contains(want) } } ?: return null
        return pm.getLaunchIntentForPackage(app.second)
    }

    /** The day read out: the words come from the app's own code, run without a screen. */
    private fun speakDay(ctx: Context) {
        val task = JSONObject().put("id", "speak_day").put("title", "Your day").put("prompt", "speak my day")
        if (!ScheduledTaskService.start(ctx, task)) DayNotes.speakLast(ctx)
    }

    private fun ring(ctx: Context, code: Int, key: String, title: String, text: String) {
        stopRinging(ctx)
        ringsFor = key
        val audio = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        volumeBefore = audio.getStreamVolume(AudioManager.STREAM_ALARM)
        audio.setStreamVolume(AudioManager.STREAM_ALARM, audio.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0)
        val sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE) ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
        ringer = MediaPlayer().apply {
            setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
            setDataSource(ctx, sound)
            isLooping = true
            prepare()
            start()
        }
        main.postDelayed({ stopRinging(ctx) }, 30_000)
        val stop = PendingIntent.getBroadcast(ctx, code + 1, Intent(ctx, RuleReceiver::class.java).setAction(ACTION_STOP).putExtra("code", code), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        // In a group of its own: Android folds Dex's notes together, and the button has to stay in sight.
        show(ctx, code, builder(ctx).setContentTitle(title).setContentText(text).setContentIntent(page(ctx, code, "people")).setDeleteIntent(stop).addAction(0, "Stop ringing", stop)
            .setCategory(NotificationCompat.CATEGORY_ALARM).setGroup("ring"))
    }

    fun stopRinging(ctx: Context) {
        val p = ringer ?: return
        ringer = null
        ringsFor = ""
        try { p.stop(); p.release() } catch (_: Exception) {}
        if (volumeBefore >= 0) {
            (ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager).setStreamVolume(AudioManager.STREAM_ALARM, volumeBefore, 0)
            volumeBefore = -1
        }
    }

    private fun askPayment(ctx: Context, code: Int, amount: Double, text: String) {
        val said = if (amount % 1.0 == 0.0) String.format("%,d", amount.toLong()) else String.format("%,.2f", amount)
        val mine = PendingIntent.getBroadcast(ctx, code + 2, Intent(ctx, RuleReceiver::class.java).setAction(ACTION_MINE).putExtra("code", code), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val not = page(ctx, code + 3, "notme")
        show(ctx, code, builder(ctx).setContentTitle("₹$said went out. Was it you?").setContentText(text).setStyle(NotificationCompat.BigTextStyle().bigText(text)).setContentIntent(not).addAction(0, "It was me", mine).addAction(0, "Not me", not))
    }

    // ---- Notifications ------------------------------------------------------

    fun page(ctx: Context, code: Int, page: String): PendingIntent = PendingIntent.getActivity(
        ctx, code,
        Intent(ctx, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra(LaunchIntents.EXTRA_OPEN_SHEET, page)
        },
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    fun builder(ctx: Context): NotificationCompat.Builder {
        if (Build.VERSION.SDK_INT >= 26) {
            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (nm.getNotificationChannel(CHANNEL) == null) {
                nm.createNotificationChannel(NotificationChannel(CHANNEL, "When something happens", NotificationManager.IMPORTANCE_HIGH).apply { description = "What Dex is watching for" })
            }
        }
        return NotificationCompat.Builder(ctx, CHANNEL).setSmallIcon(R.drawable.ic_qs_dex).setColor(0xFF0B7D70.toInt()).setPriority(NotificationCompat.PRIORITY_HIGH).setAutoCancel(true)
    }

    fun show(ctx: Context, code: Int, b: NotificationCompat.Builder) {
        try {
            NotificationManagerCompat.from(ctx).notify(code, b.build())
        } catch (_: SecurityException) {
            // Notifications are off for Dex: nothing to show.
        }
    }

    fun post(ctx: Context, code: Int, title: String, text: String, page: String) =
        show(ctx, code, builder(ctx).setContentTitle(title).setContentText(text).setStyle(NotificationCompat.BigTextStyle().bigText(text)).setContentIntent(page(ctx, code, page)))
}

/** Money that left the account, read from a bank's message. */
object Payments {
    private val PAID = Regex("\\b(?:debited|spent|paid|sent|withdrawn|purchase|txn|transferred)\\b", RegexOption.IGNORE_CASE)
    private val NOT_PAID = Regex("\\b(?:credited to your|credited to a/?c|received|refund\\w*|otp|will be|requested|is due|failed|declined|reversed|offer|loan|not been debited)\\b", RegexOption.IGNORE_CASE)
    private val AMOUNT = Regex("(?:₹|\\brs\\.?|\\binr)\\s*([\\d,]+(?:\\.\\d{1,2})?)", RegexOption.IGNORE_CASE)

    /** The amount, or null for anything that is not a payment made. */
    fun wentOut(text: String): Double? {
        if (!PAID.containsMatchIn(text) || NOT_PAID.containsMatchIn(text)) return null
        return AMOUNT.find(text)?.groupValues?.get(1)?.replace(",", "")?.toDoubleOrNull()
    }
}

class RuleReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val code = intent.getIntExtra("code", 0)
        when (intent.action) {
            RulesEngine.ACTION_CHECK -> RulesEngine.onCheck(context.applicationContext, intent)
            RulesEngine.ACTION_TIME -> RulesEngine.onTime(context.applicationContext, intent.getStringExtra("id").orEmpty())
            RulesEngine.ACTION_STOP -> {
                RulesEngine.stopRinging(context.applicationContext)
                NotificationManagerCompat.from(context).cancel(code)
            }
            RulesEngine.ACTION_MINE -> NotificationManagerCompat.from(context).cancel(code)
        }
    }
}
