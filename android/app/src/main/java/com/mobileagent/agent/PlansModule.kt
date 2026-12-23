package com.mobileagent.agent

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.CalendarContract
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.mobileagent.MainActivity
import com.mobileagent.R
import org.json.JSONArray
import org.json.JSONObject
import java.util.TimeZone

/** Reminders persisted natively so they survive app death and reboots. */
object ReminderStore {
    private const val PREFS = "mobileagent.reminders"
    private const val KEY = "items"

    fun all(ctx: Context): MutableList<JSONObject> {
        val raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "[]") ?: "[]"
        val arr = try { JSONArray(raw) } catch (_: Exception) { JSONArray() }
        val out = mutableListOf<JSONObject>()
        for (i in 0 until arr.length()) arr.optJSONObject(i)?.let { out.add(it) }
        return out
    }

    fun save(ctx: Context, items: List<JSONObject>) {
        val arr = JSONArray()
        items.forEach { arr.put(it) }
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, arr.toString()).apply()
    }

    fun upsert(ctx: Context, item: JSONObject) {
        val items = all(ctx).filter { it.optString("id") != item.optString("id") }.toMutableList()
        items.add(item)
        // Keep the store small: drop finished reminders older than 30 days.
        val cutoff = System.currentTimeMillis() - 30L * 24 * 3600 * 1000
        save(ctx, items.filter { !(it.optBoolean("done") && it.optLong("dueAt") < cutoff) })
    }

    fun find(ctx: Context, id: String): JSONObject? = all(ctx).firstOrNull { it.optString("id") == id }

    fun remove(ctx: Context, id: String) {
        save(ctx, all(ctx).filter { it.optString("id") != id })
    }
}

object ReminderScheduler {
    const val CHANNEL_ID = "mobileagent_reminders"
    const val ACTION_FIRE = "com.mobileagent.REMINDER_FIRE"
    const val ACTION_DONE = "com.mobileagent.REMINDER_DONE"
    const val ACTION_SNOOZE = "com.mobileagent.REMINDER_SNOOZE"
    const val EXTRA_ID = "reminderId"

    fun requestCode(id: String): Int = id.hashCode()

    private fun fireIntent(ctx: Context, id: String): PendingIntent {
        val intent = Intent(ctx, ReminderReceiver::class.java).apply {
            action = ACTION_FIRE
            putExtra(EXTRA_ID, id)
        }
        return PendingIntent.getBroadcast(
            ctx,
            requestCode(id),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    /** Returns true when an exact alarm was used. */
    fun schedule(ctx: Context, id: String, atMs: Long): Boolean {
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = fireIntent(ctx, id)
        val at = maxOf(atMs, System.currentTimeMillis() + 1000)
        return if (PlansModule.canExact(ctx)) {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            true
        } else {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            false
        }
    }

    fun cancel(ctx: Context, id: String) {
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        am.cancel(fireIntent(ctx, id))
        NotificationManagerCompat.from(ctx).cancel(requestCode(id))
    }

    /** Done for today. One that repeats goes on from its next day; it is not over. */
    fun done(ctx: Context, id: String) {
        val item = ReminderStore.find(ctx, id) ?: return
        if (!skipToday(ctx, item)) {
            item.put("done", true)
            ReminderStore.upsert(ctx, item)
            cancel(ctx, id)
        }
        NotificationManagerCompat.from(ctx).cancel(requestCode(id))
        PlansModule.emitChanged("done", id)
    }

    /** Rings at another time. One that repeats keeps its own hour: only today's moves. */
    fun later(ctx: Context, id: String, at: Long) {
        val item = ReminderStore.find(ctx, id) ?: return
        val one = if (item.optString("repeat", "none") == "none") item else JSONObject(item.toString()).put("id", "${id}_later").put("repeat", "none")
        if (one !== item) skipToday(ctx, item)
        ReminderStore.upsert(ctx, one.put("dueAt", at).put("done", false))
        schedule(ctx, one.optString("id"), at)
        NotificationManagerCompat.from(ctx).cancel(requestCode(id))
        PlansModule.emitChanged("snoozed", id)
    }

    /** False when it does not repeat. Already on its next day: left there. */
    private fun skipToday(ctx: Context, item: JSONObject): Boolean {
        val repeat = item.optString("repeat", "none")
        var next = item.optLong("dueAt")
        if (nextRepeat(next, repeat) == null) return false
        val tomorrow = WidgetCards.midnight(System.currentTimeMillis(), 1)
        if (next >= tomorrow) return true
        while (next < tomorrow) next = nextRepeat(next, repeat) ?: return false
        ReminderStore.upsert(ctx, item.put("dueAt", next).put("done", false))
        schedule(ctx, item.optString("id"), next)
        return true
    }

    fun ensureChannel(ctx: Context) {
        if (Build.VERSION.SDK_INT >= 26) {
            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                val ch = NotificationChannel(CHANNEL_ID, "Reminders", NotificationManager.IMPORTANCE_HIGH)
                ch.description = "Reminders you set with Dex"
                ch.enableVibration(true)
                nm.createNotificationChannel(ch)
            }
        }
    }

    fun rescheduleAll(ctx: Context) {
        val now = System.currentTimeMillis()
        ReminderStore.all(ctx).forEach { r ->
            if (!r.optBoolean("done") && r.optLong("dueAt") > now - 60_000) {
                schedule(ctx, r.optString("id"), r.optLong("dueAt"))
            }
        }
    }

    fun nextRepeat(dueAt: Long, repeat: String): Long? = when (repeat) {
        "daily" -> dueAt + 24L * 3600 * 1000
        "weekly" -> dueAt + 7L * 24 * 3600 * 1000
        "weekdays" -> {
            val cal = java.util.Calendar.getInstance().apply { timeInMillis = dueAt }
            do {
                cal.add(java.util.Calendar.DAY_OF_YEAR, 1)
            } while (cal.get(java.util.Calendar.DAY_OF_WEEK) == java.util.Calendar.SATURDAY ||
                cal.get(java.util.Calendar.DAY_OF_WEEK) == java.util.Calendar.SUNDAY)
            cal.timeInMillis
        }
        else -> null
    }
}

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getStringExtra(ReminderScheduler.EXTRA_ID) ?: return
        val item = ReminderStore.find(context, id) ?: return
        when (intent.action) {
            ReminderScheduler.ACTION_FIRE -> notify(context, item)
            ReminderScheduler.ACTION_DONE -> {
                ReminderScheduler.done(context, id)
                DexWidget.refresh(context)
            }
            ReminderScheduler.ACTION_SNOOZE -> {
                val at = System.currentTimeMillis() + 10 * 60 * 1000
                item.put("dueAt", at)
                item.put("done", false)
                ReminderStore.upsert(context, item)
                ReminderScheduler.schedule(context, id, at)
                NotificationManagerCompat.from(context).cancel(ReminderScheduler.requestCode(id))
                PlansModule.emitChanged("snoozed", id)
                DexWidget.refresh(context)
            }
        }
    }

    private fun notify(ctx: Context, item: JSONObject) {
        val id = item.optString("id")
        if (item.optString("prompt", "").isNotBlank()) {
            // A scheduled task: run it instead of showing a reminder.
            if (!ScheduledTaskService.start(ctx, item)) {
                ScheduledTaskService.notifyTapToRun(ctx, item)
            }
            rollForward(ctx, item)
            return
        }
        ReminderScheduler.ensureChannel(ctx)
        val code = ReminderScheduler.requestCode(id)

        fun action(act: String, offset: Int): PendingIntent = PendingIntent.getBroadcast(
            ctx,
            code + offset,
            Intent(ctx, ReminderReceiver::class.java).apply {
                action = act
                putExtra(ReminderScheduler.EXTRA_ID, id)
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val open = PendingIntent.getActivity(
            ctx,
            code + 3,
            Intent(ctx, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                putExtra(LaunchIntents.EXTRA_OPEN_SHEET, "plans")
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val note = item.optString("note", "")
        val builder = NotificationCompat.Builder(ctx, ReminderScheduler.CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(item.optString("title", "Reminder"))
            .setContentText(if (note.isNotBlank()) note else "Reminder from Dex")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setContentIntent(open)
            .addAction(0, "Done", action(ReminderScheduler.ACTION_DONE, 1))
            .addAction(0, "Snooze 10 min", action(ReminderScheduler.ACTION_SNOOZE, 2))

        val granted = Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(
            ctx,
            Manifest.permission.POST_NOTIFICATIONS,
        ) == PackageManager.PERMISSION_GRANTED
        if (granted) {
            try {
                NotificationManagerCompat.from(ctx).notify(code, builder.build())
            } catch (_: SecurityException) {
            }
        }

        rollForward(ctx, item)
    }

    /** Repeating items move to their next time; one-off reminders stay until Done. */
    private fun rollForward(ctx: Context, item: JSONObject) {
        val id = item.optString("id")
        val next = ReminderScheduler.nextRepeat(item.optLong("dueAt"), item.optString("repeat", "none"))
        if (next != null) {
            item.put("dueAt", next)
            ReminderStore.upsert(ctx, item)
            ReminderScheduler.schedule(ctx, id, next)
        } else if (item.optString("prompt", "").isNotBlank()) {
            // A one-off task is finished once it has run.
            item.put("done", true)
            ReminderStore.upsert(ctx, item)
        }
        PlansModule.emitChanged("fired", id)
        DexWidget.refresh(ctx)
    }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        ReminderScheduler.rescheduleAll(context)
        try {
            PlaceWatch.arm(context.applicationContext)
        } catch (_: Exception) {
        }
        RulesEngine.schedule(context.applicationContext)
    }
}

class PlansModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        @Volatile private var liveContext: ReactApplicationContext? = null

        fun canExact(ctx: Context): Boolean {
            if (Build.VERSION.SDK_INT < 31) return true
            val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            return am.canScheduleExactAlarms()
        }

        fun emitChanged(kind: String, id: String) {
            val ctx = liveContext ?: return
            try {
                ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    .emit("PlansEvent", Arguments.createMap().apply {
                        putString("type", kind)
                        putString("id", id)
                    })
            } catch (_: Exception) {
            }
        }
    }

    init {
        liveContext = reactContext
    }

    override fun getName(): String = "Plans"

    @ReactMethod
    fun addListener(eventName: String) {
    }

    @ReactMethod
    fun removeListeners(count: Int) {
    }

    private fun toJson(map: ReadableMap): JSONObject {
        val o = JSONObject()
        o.put("id", map.getString("id"))
        o.put("title", map.getString("title") ?: "Reminder")
        o.put("note", if (map.hasKey("note") && !map.isNull("note")) map.getString("note") else "")
        o.put("dueAt", map.getDouble("dueAt").toLong())
        o.put("createdAt", if (map.hasKey("createdAt")) map.getDouble("createdAt").toLong() else System.currentTimeMillis())
        o.put("repeat", if (map.hasKey("repeat") && !map.isNull("repeat")) map.getString("repeat") else "none")
        o.put("done", map.hasKey("done") && map.getBoolean("done"))
        o.put("prompt", if (map.hasKey("prompt") && !map.isNull("prompt")) map.getString("prompt") else "")
        return o
    }

    private fun toMap(o: JSONObject) = Arguments.createMap().apply {
        putString("id", o.optString("id"))
        putString("title", o.optString("title"))
        putString("note", o.optString("note"))
        putDouble("dueAt", o.optLong("dueAt").toDouble())
        putDouble("createdAt", o.optLong("createdAt").toDouble())
        putString("repeat", o.optString("repeat", "none"))
        putBoolean("done", o.optBoolean("done"))
        putString("prompt", o.optString("prompt", ""))
    }

    /** The answer of a scheduled task; tapping opens its chat. */
    @ReactMethod
    fun postTaskResult(id: String, title: String, body: String, sessionId: String, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            ScheduledTaskService.ensureChannel(ctx)
            val code = ReminderScheduler.requestCode(id) + 7
            val open = PendingIntent.getActivity(
                ctx,
                code,
                Intent(ctx, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                    putExtra(LaunchIntents.EXTRA_OPEN_SESSION, sessionId)
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val n = NotificationCompat.Builder(ctx, ScheduledTaskService.CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setContentIntent(open)
                .build()
            val granted = Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(
                ctx,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (granted) NotificationManagerCompat.from(ctx).notify(code, n)
            promise.resolve(granted)
        } catch (e: Exception) {
            promise.reject("NOTIFY_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun scheduleReminder(map: ReadableMap, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val item = toJson(map)
            ReminderScheduler.ensureChannel(ctx)
            ReminderStore.upsert(ctx, item)
            // One put back after its time (Undo) must not ring again.
            val exact = if (!item.optBoolean("done") && item.optLong("dueAt") > System.currentTimeMillis() - 10_000) {
                ReminderScheduler.schedule(ctx, item.optString("id"), item.optLong("dueAt"))
            } else {
                ReminderScheduler.cancel(ctx, item.optString("id"))
                canExact(ctx)
            }
            promise.resolve(Arguments.createMap().apply { putBoolean("exact", exact) })
        } catch (e: Exception) {
            promise.reject("REMINDER_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun cancelReminder(id: String, promise: Promise) {
        try {
            ReminderScheduler.cancel(reactApplicationContext, id)
            ReminderStore.remove(reactApplicationContext, id)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("REMINDER_CANCEL_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun listReminders(promise: Promise) {
        try {
            val arr = Arguments.createArray()
            ReminderStore.all(reactApplicationContext)
                .sortedBy { it.optLong("dueAt") }
                .forEach { arr.pushMap(toMap(it)) }
            promise.resolve(arr)
        } catch (e: Exception) {
            promise.reject("REMINDER_LIST_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun canScheduleExactAlarms(promise: Promise) {
        promise.resolve(canExact(reactApplicationContext))
    }

    // -------------------------------------------------------------- calendar

    private fun hasPerm(p: String) =
        ContextCompat.checkSelfPermission(reactApplicationContext, p) == PackageManager.PERMISSION_GRANTED

    @ReactMethod
    fun getCalendarEvents(startMs: Double, endMs: Double, promise: Promise) {
        if (!hasPerm(Manifest.permission.READ_CALENDAR)) {
            promise.reject("CALENDAR_PERMISSION", "Calendar permission is not granted")
            return
        }
        try {
            val uri = CalendarContract.Instances.CONTENT_URI.buildUpon().also {
                ContentUris.appendId(it, startMs.toLong())
                ContentUris.appendId(it, endMs.toLong())
            }.build()
            val projection = arrayOf(
                CalendarContract.Instances.EVENT_ID,
                CalendarContract.Instances.TITLE,
                CalendarContract.Instances.BEGIN,
                CalendarContract.Instances.END,
                CalendarContract.Instances.ALL_DAY,
                CalendarContract.Instances.EVENT_LOCATION,
                CalendarContract.Instances.CALENDAR_DISPLAY_NAME,
                CalendarContract.Instances.VISIBLE,
            )
            val arr = Arguments.createArray()
            reactApplicationContext.contentResolver.query(
                uri,
                projection,
                null,
                null,
                "${CalendarContract.Instances.BEGIN} ASC",
            )?.use { c ->
                while (c.moveToNext() && arr.size() < 200) {
                    if (c.getInt(7) == 0) continue
                    arr.pushMap(Arguments.createMap().apply {
                        putString("id", "${c.getLong(0)}-${c.getLong(2)}")
                        putString("title", c.getString(1) ?: "(No title)")
                        putDouble("startAt", c.getLong(2).toDouble())
                        putDouble("endAt", c.getLong(3).toDouble())
                        putBoolean("allDay", c.getInt(4) == 1)
                        putString("location", c.getString(5) ?: "")
                        putString("calendarName", c.getString(6) ?: "")
                    })
                }
            }
            promise.resolve(arr)
        } catch (e: Exception) {
            promise.reject("CALENDAR_READ_ERROR", e.message, e)
        }
    }

    private fun writableCalendarId(): Long? {
        val projection = arrayOf(
            CalendarContract.Calendars._ID,
            CalendarContract.Calendars.IS_PRIMARY,
            CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL,
            CalendarContract.Calendars.VISIBLE,
        )
        var best: Long? = null
        var bestScore = -1
        reactApplicationContext.contentResolver.query(
            CalendarContract.Calendars.CONTENT_URI,
            projection,
            "${CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL} >= ?",
            arrayOf(CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR.toString()),
            null,
        )?.use { c ->
            while (c.moveToNext()) {
                val score = (if (c.getInt(1) == 1) 2 else 0) + (if (c.getInt(3) == 1) 1 else 0)
                if (score > bestScore) {
                    bestScore = score
                    best = c.getLong(0)
                }
            }
        }
        return best
    }

    @ReactMethod
    fun addCalendarEvent(map: ReadableMap, promise: Promise) {
        if (!hasPerm(Manifest.permission.WRITE_CALENDAR)) {
            promise.reject("CALENDAR_PERMISSION", "Calendar permission is not granted")
            return
        }
        try {
            val calId = writableCalendarId()
            if (calId == null) {
                promise.reject("NO_CALENDAR", "No calendar on this phone accepts new events")
                return
            }
            val start = map.getDouble("startAt").toLong()
            val end = if (map.hasKey("endAt")) map.getDouble("endAt").toLong() else start + 3600_000
            val allDay = map.hasKey("allDay") && map.getBoolean("allDay")
            val values = ContentValues().apply {
                put(CalendarContract.Events.CALENDAR_ID, calId)
                put(CalendarContract.Events.TITLE, map.getString("title") ?: "Event")
                put(CalendarContract.Events.DTSTART, start)
                put(CalendarContract.Events.DTEND, end)
                put(CalendarContract.Events.ALL_DAY, if (allDay) 1 else 0)
                put(CalendarContract.Events.EVENT_TIMEZONE, if (allDay) "UTC" else TimeZone.getDefault().id)
                if (map.hasKey("location") && !map.isNull("location")) {
                    put(CalendarContract.Events.EVENT_LOCATION, map.getString("location"))
                }
            }
            val uri = reactApplicationContext.contentResolver.insert(CalendarContract.Events.CONTENT_URI, values)
            val id = uri?.lastPathSegment ?: ""
            promise.resolve(Arguments.createMap().apply {
                putString("id", id)
                putDouble("startAt", start.toDouble())
                putDouble("endAt", end.toDouble())
            })
        } catch (e: Exception) {
            promise.reject("CALENDAR_WRITE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun deleteCalendarEvent(eventId: String, promise: Promise) {
        if (!hasPerm(Manifest.permission.WRITE_CALENDAR)) {
            promise.reject("CALENDAR_PERMISSION", "Calendar permission is not granted")
            return
        }
        try {
            val id = eventId.substringBefore("-").toLong()
            val rows = reactApplicationContext.contentResolver.delete(
                ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, id),
                null,
                null,
            )
            promise.resolve(rows > 0)
        } catch (e: Exception) {
            promise.reject("CALENDAR_DELETE_ERROR", e.message, e)
        }
    }
}
