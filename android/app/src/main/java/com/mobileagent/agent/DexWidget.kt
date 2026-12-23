package com.mobileagent.agent

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import com.mobileagent.AssistActivity
import com.mobileagent.R
import org.json.JSONArray
import org.json.JSONObject

/**
 * On the home screen: the one thing that matters now in big words, with its
 * buttons, and four quick ones below. The app writes the day whenever it looks
 * at it; who waits and what was tapped here is worked out on this side, so it
 * is right with Dex closed too.
 */
class DexWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = refresh(context)

    override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) = refresh(context)

    companion object {
        private const val ACTS_DP = 96
        private const val ROW_DP = 60

        fun save(ctx: Context, day: JSONObject) {
            // What was tapped here and is in the app's own lists by now.
            day.optJSONArray("taken")?.let { a -> WidgetTaps.forget(ctx, (0 until a.length()).map { a.optString(it) }.toSet()) }
            day.remove("taken")
            MemoryStore.saveNote(ctx, "day", day.toString())
            refresh(ctx)
        }

        fun day(ctx: Context): JSONObject = try { JSONObject(MemoryStore.readNote(ctx, "day") ?: "{}") } catch (_: Exception) { JSONObject() }

        fun refresh(ctx: Context) {
            try {
                val m = AppWidgetManager.getInstance(ctx) ?: return
                val ids = m.getAppWidgetIds(ComponentName(ctx, DexWidget::class.java))
                WidgetTaps.settle(ctx)
                if (ids.isEmpty()) return
                val now = System.currentTimeMillis()
                val d = day(ctx)
                val waits = waits(ctx, d)
                val plans = plans(ctx, d)
                val show = d.optJSONObject("show")
                val cards = WidgetCards.list(now, waits, plans, if (show?.optBoolean("money", true) == false) null else money(d, now), owed(ctx, d, show), show?.optBoolean("names", true) != false)
                ids.forEach { m.updateAppWidget(it, views(ctx, m.getAppWidgetOptions(it), cards, now)) }
                WidgetTaps.wake(ctx, minOf(WidgetCards.changesAt(now, waits, plans), WidgetTaps.changesAt(ctx, now)))
            } catch (_: Exception) {
            }
        }

        // ---- The day --------------------------------------------------------

        private fun JSONArray?.objects(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }

        /** People in chat apps as of now, and by SMS as the app last saw them, the longest wait first. */
        private fun waits(ctx: Context, d: JSONObject): List<WidgetCards.Waits> {
            val chats = NotificationStore.waiting().filter { !it.isGroup && ChatWords.isPerson(it.title, it.text) }.map { WidgetCards.Waits(ChatWords.name(it.title), it.timestamp) }
            val sms = d.optJSONArray("sms").objects().map { WidgetCards.Waits(it.optString("name"), it.optLong("at")) }
            val hidden = d.optJSONArray("hidden")
            val never = if (hidden == null) emptySet() else (0 until hidden.length()).map { MemoryStore.fold(hidden.optString(it)) }.toSet()
            // Answered in the app, or put off here: until they write again, or the time is up.
            val answered = d.optJSONArray("gone").objects().associate { MemoryStore.fold(it.optString("name")) to it.optLong("at") }
            val later = WidgetTaps.putOff(ctx)
            return (chats + sms).filter {
                val key = MemoryStore.fold(it.name)
                key.isNotEmpty() && key !in never && (answered[key] ?: 0) < it.at && (later[key] ?: 0) < it.at
            }.sortedByDescending { it.at }.distinctBy { MemoryStore.fold(it.name) }.sortedBy { it.at }
        }

        fun waiting(ctx: Context): List<String> = waits(ctx, day(ctx)).map { it.name }

        private fun plans(ctx: Context, d: JSONObject): List<WidgetCards.Plan> {
            val rings = ReminderStore.all(ctx).associateBy { it.optString("id") }
            val taps = WidgetTaps.all(ctx)
            return d.optJSONArray("plans").objects().mapNotNull { p ->
                val id = p.optString("id")
                val mine = taps.filter { it.optString("key") == id }
                if (mine.any { it.optString("act") == "done" }) return@mapNotNull null
                val ring = p.optString("reminderId")
                val kept = rings[ring]
                // Ticked in its notification, or taken off, since the app last looked.
                if (p.optString("kind") == "reminder" && (kept == null || kept.optBoolean("done"))) return@mapNotNull null
                val at = mine.lastOrNull { it.optString("act") == "later" }?.optLong("to")
                    ?: kept?.takeIf { p.optBoolean("timed", true) }?.optLong("dueAt")
                    ?: p.optLong("at")
                WidgetCards.Plan(id, p.optString("kind"), at, p.optBoolean("timed", true), p.optString("what"), p.optBoolean("passes"), ring)
            }
        }

        private fun money(d: JSONObject, now: Long): WidgetCards.Money? {
            // Written on another day: that amount says nothing about today.
            if (d.optLong("on") < WidgetCards.midnight(now)) return null
            val m = d.optJSONObject("money") ?: return null
            return WidgetCards.Money(m.optString("spent"), m.optString("left").ifEmpty { null }, if (m.has("share")) m.optInt("share") else null, m.optBoolean("any"))
        }

        private fun owed(ctx: Context, d: JSONObject, show: JSONObject?): List<WidgetCards.Owed> {
            if (show?.optBoolean("money", true) == false || show?.optBoolean("names", true) == false) return emptyList()
            val back = WidgetTaps.all(ctx).filter { it.optString("act") == "back" }.map { it.optString("key") }.toSet()
            return d.optJSONArray("owed").objects().filter { "${it.optString("dir")} ${it.optString("who")}" !in back }
                .map { WidgetCards.Owed(it.optString("who"), it.optString("dir"), it.optString("line"), it.optString("sum"), it.optLong("due")) }
        }

        // ---- Drawing --------------------------------------------------------

        private fun colour(kind: String): Int = when (kind) {
            "people" -> 0xFFFF9E86.toInt()
            "plans" -> 0xFFBDCFFF.toInt()
            "money" -> 0xFFFFD95A.toInt()
            else -> 0xFF2DD4BF.toInt()
        }

        private fun pill(kind: String): Int = when (kind) {
            "people" -> R.drawable.widget_pill_people
            "plans" -> R.drawable.widget_pill_plans
            else -> R.drawable.widget_pill_money
        }

        /** What a button does. [slot] keeps the buttons apart: Android would mix them up otherwise. */
        private fun press(ctx: Context, c: WidgetCards.Card, b: WidgetCards.Button, slot: Int, now: Long): PendingIntent = when (b.act) {
            "reply" -> RulesEngine.page(ctx, 9300 + slot, if (c.person.isEmpty()) "people" else "people:${c.person}")
            "limit" -> RulesEngine.page(ctx, 9300 + slot, "spend")
            else -> WidgetTaps.press(ctx, 9300 + slot, WidgetTaps.of(c, b.act, now))
        }

        private fun views(ctx: Context, o: Bundle, cards: List<WidgetCards.Card>, now: Long): RemoteViews {
            val v = RemoteViews(ctx.packageName, R.layout.widget_dex)
            val conf = ctx.resources.configuration
            val wide = conf.orientation == Configuration.ORIENTATION_LANDSCAPE
            val w = o.getInt(if (wide) AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH else AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH).let { if (it > 0) it else 320 }
            val h = o.getInt(if (wide) AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT else AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT).let { if (it > 0) it else 250 }
            // Bigger letters need more room for the same words.
            val f = conf.fontScale.coerceIn(1f, 1.3f)
            val narrow = w < 230
            val acts = !narrow && h >= 226 * f

            val undo = WidgetTaps.undo(ctx, now)
            val first = undo?.card ?: cards.firstOrNull() ?: WidgetCards.quiet(now, AgentNotificationListenerService.isConnected)
            val others = if (undo != null) cards.filter { it.plan?.id != undo.key } else cards.drop(1)
            val rows = if (acts) ((h - 235 * f) / (ROW_DP * f)).toInt().coerceIn(0, minOf(4, others.size)) else 0
            val room = h - (if (acts) ACTS_DP * f else 0f) - rows * ROW_DP * f

            v.setImageViewResource(R.id.widget_colour, if (acts) R.drawable.widget_top else R.drawable.widget_full)
            v.setInt(R.id.widget_colour, "setColorFilter", colour(first.kind))
            v.setTextViewText(R.id.widget_small, first.small)
            v.setTextViewText(R.id.widget_big, first.big)
            val buttons = first.first != null || first.bar == null
            v.setInt(R.id.widget_big, "setMaxLines", if (room >= (if (buttons) 162 else 130) * f) 2 else 1)
            v.setTextViewTextSize(R.id.widget_big, TypedValue.COMPLEX_UNIT_DIP, (if (narrow) 22f else if (room >= 210 * f) 32f else 26f) * f.coerceAtMost(1.15f))
            v.setOnClickPendingIntent(R.id.widget_top, RulesEngine.page(ctx, 9201, if (first.kind == "today") "today" else first.kind))

            v.setViewVisibility(R.id.widget_bar, if (first.bar != null) View.VISIBLE else View.GONE)
            first.bar?.let { v.setProgressBar(R.id.widget_bar, 100, it, false) }
            val tight = room < 118 * f
            val two = listOf(R.id.widget_first to first.first, R.id.widget_second to first.second.takeIf { !narrow })
            two.forEachIndexed { i, (id, b) ->
                v.setViewVisibility(id, if (b == null || tight) View.GONE else View.VISIBLE)
                if (b != null) {
                    v.setTextViewText(id, b.text)
                    v.setOnClickPendingIntent(id, undo?.press ?: press(ctx, first, b, i, now))
                }
            }
            val talk = PendingIntent.getActivity(
                ctx, 9104, Intent(ctx, AssistActivity::class.java).setAction(Intent.ACTION_ASSIST).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            v.setViewVisibility(R.id.widget_mic, if (acts) View.GONE else View.VISIBLE)
            v.setOnClickPendingIntent(R.id.widget_mic, talk)
            v.setViewVisibility(R.id.widget_line, if (acts && (first.first == null || tight)) View.GONE else View.VISIBLE)

            v.removeAllViews(R.id.widget_rows)
            others.take(rows).forEachIndexed { i, c ->
                val r = RemoteViews(ctx.packageName, R.layout.widget_row)
                r.setTextViewText(R.id.widget_row_title, c.title)
                r.setTextViewText(R.id.widget_row_sub, c.sub)
                val slot = 10 + i * 2
                r.setOnClickPendingIntent(R.id.widget_row, RulesEngine.page(ctx, 9300 + slot + 1, c.kind))
                val b = c.first
                r.setViewVisibility(R.id.widget_row_button, if (b == null) View.GONE else View.VISIBLE)
                if (b != null) {
                    r.setTextViewText(R.id.widget_row_button, b.text)
                    r.setInt(R.id.widget_row_button, "setBackgroundResource", pill(c.kind))
                    r.setOnClickPendingIntent(R.id.widget_row_button, press(ctx, c, b, slot, now))
                }
                v.addView(R.id.widget_rows, r)
            }

            v.setViewVisibility(R.id.widget_acts, if (acts) View.VISIBLE else View.GONE)
            v.setOnClickPendingIntent(R.id.widget_talk, talk)
            v.setOnClickPendingIntent(R.id.widget_spent, RulesEngine.page(ctx, 9205, "money:add"))
            v.setOnClickPendingIntent(R.id.widget_bill, RulesEngine.page(ctx, 9206, "money:bill"))
            v.setOnClickPendingIntent(R.id.widget_remind, RulesEngine.page(ctx, 9207, "plans:add"))
            return v
        }
    }
}

/** Chat alerts that are about a person, told the way src/day/waiting.ts does. */
object ChatWords {
    private val NOT_A_PERSON = Regex("^(?:\\d+\\s+(?:new\\s+)?(?:messages?|chats?|notifications?)|new messages?|whatsapp(?: web| business)?|telegram|signal|instagram|messenger|you|checking for new messages|backup.*|updates?|channels?)$", RegexOption.IGNORE_CASE)
    private val NOT_A_MESSAGE = Regex("^(?:\\d+\\s+(?:new\\s+)?messages?(?:\\s+from\\s+\\d+\\s+chats?)?|checking for new messages|backup in progress.*|.*\\bis (?:typing|calling)\\b.*|incoming (?:voice|video) call|ongoing (?:voice|video) call|calling…?|ringing…?|you may have new messages|waiting for this message.*|this message was deleted|.* (?:liked|reacted|started following|mentioned you|added to (?:her|his|their) story)\\b.*)$", RegexOption.IGNORE_CASE)
    private val GROUP = Regex("\\s@\\s|\\S:\\s\\S|~\\s")
    private val COUNT = Regex("\\s*\\(\\d+\\s+(?:new\\s+)?(?:messages?|unread)\\)(?::.*)?$", RegexOption.IGNORE_CASE)
    private val MISSED = Regex("^missed (?:voice|video) call$", RegexOption.IGNORE_CASE)

    fun name(title: String): String = title.replace(COUNT, "").trim()

    fun isPerson(title: String, text: String): Boolean {
        val last = text.split('\n').lastOrNull { it.isNotBlank() }?.trim() ?: return false
        // The name is in the text then: the app itself shows who it was.
        return name(title).isNotEmpty() && !MISSED.matches(title.trim()) && !NOT_A_PERSON.matches(name(title)) && !NOT_A_MESSAGE.matches(last) && !GROUP.containsMatchIn(name(title))
    }
}

/**
 * What was tapped on the widget. It waits a few seconds, for Undo, before it
 * really happens; to-dos, bills and loans are in the app's own lists, so those
 * wait here until the app takes them.
 */
class WidgetTaps : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val ctx = context.applicationContext
        val now = System.currentTimeMillis()
        when (intent.action) {
            TAP -> try {
                val tap = JSONObject(intent.getStringExtra("tap") ?: return)
                // The one before it can't be undone any more.
                save(ctx, all(ctx).map { if (it.optBoolean("set")) it else it.put("until", 0) } + tap.put("id", "tap_$now").put("when", now).put("until", now + UNDO_MS))
                Handler(Looper.getMainLooper()).postDelayed({ DexWidget.refresh(ctx) }, UNDO_MS + 100)
            } catch (_: Exception) {
            }
            UNDO -> save(ctx, all(ctx).filter { it.optBoolean("set") || it.optString("id") != intent.getStringExtra("id") })
        }
        DexWidget.refresh(ctx)
    }

    class Undo(val card: WidgetCards.Card, val press: PendingIntent, val key: String)

    companion object {
        private const val TAP = "com.mobileagent.WIDGET_TAP"
        private const val UNDO = "com.mobileagent.WIDGET_UNDO"
        private const val WAKE = "com.mobileagent.WIDGET_WAKE"
        private const val UNDO_MS = 8000L
        private const val PUT_OFF_MS = 2 * WidgetCards.HOUR
        private const val NOTE = "widgetTaps"

        @Synchronized
        fun all(ctx: Context): List<JSONObject> {
            val a = try { JSONArray(MemoryStore.readNote(ctx, NOTE) ?: "[]") } catch (_: Exception) { JSONArray() }
            return (0 until a.length()).mapNotNull { a.optJSONObject(it) }
        }

        @Synchronized
        private fun save(ctx: Context, taps: List<JSONObject>) = MemoryStore.saveNote(ctx, NOTE, JSONArray(taps.takeLast(60)).toString())

        /** "1 hour later": from its own time, or from now when that has gone. */
        private fun hourLater(at: Long, now: Long): Long {
            val five = 5 * WidgetCards.MIN
            return if (at > now) at + WidgetCards.HOUR else (now + WidgetCards.HOUR + five - 1) / five * five
        }

        fun of(c: WidgetCards.Card, act: String, now: Long): JSONObject {
            val o = JSONObject().put("act", act)
            c.plan?.let {
                o.put("key", it.id).put("kind", it.kind).put("ring", it.reminderId).put("what", it.what)
                if (act == "later") o.put("at", it.at)
            }
            c.owed?.let { o.put("key", "${it.dir} ${it.who}").put("kind", "owed").put("who", it.who).put("dir", it.dir).put("what", it.sum) }
            if (c.person.isNotEmpty()) o.put("key", MemoryStore.fold(c.person)).put("kind", "person").put("what", c.person)
            return o
        }

        fun press(ctx: Context, code: Int, tap: JSONObject): PendingIntent = PendingIntent.getBroadcast(
            ctx, code, Intent(ctx, WidgetTaps::class.java).setAction(TAP).putExtra("tap", tap.toString()), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        /** The one just tapped, while it can still be taken back. */
        fun undo(ctx: Context, now: Long): Undo? {
            val t = all(ctx).lastOrNull { !it.optBoolean("set") && it.optLong("until") > now } ?: return null
            val what = t.optString("what")
            val (small, big) = when {
                t.optString("kind") == "person" -> "Later" to "$what, again at ${WidgetCards.clock(now + PUT_OFF_MS)}"
                t.optString("kind") == "owed" -> (if (t.optString("dir") == "lent") "Got it back" to "$what from ${t.optString("who")}" else "Paid back" to "$what to ${t.optString("who")}")
                t.optString("act") == "later" -> "Moved" to "$what at ${WidgetCards.clock(t.optLong("to"))}"
                else -> (if (t.optString("kind") == "bill") "Paid" else "Done") to what
            }
            val press = PendingIntent.getBroadcast(ctx, 9290, Intent(ctx, WidgetTaps::class.java).setAction(UNDO).putExtra("id", t.optString("id")), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            return Undo(WidgetCards.Card("today", small, big, WidgetCards.Button("Undo", "undo")), press, t.optString("key"))
        }

        /** Does what can no longer be undone, as far as this side can; true when the app has something to take. */
        fun settle(ctx: Context) {
            val now = System.currentTimeMillis()
            val taps = all(ctx).toMutableList()
            var changed = false
            for (t in taps) {
                // The hour later is counted once, from the moment of the tap.
                if (t.optString("act") == "later" && t.has("at") && !t.has("to")) { t.put("to", hourLater(t.optLong("at"), now)); changed = true }
                if (t.optBoolean("set") || t.optLong("until") > now) continue
                t.put("set", true).put("since", now)
                changed = true
                val ring = t.optString("ring")
                if (ring.isNotEmpty()) {
                    if (t.optString("act") == "done") ReminderScheduler.done(ctx, ring) else ReminderScheduler.later(ctx, ring, t.optLong("to"))
                }
            }
            val left = taps.filter { !it.optBoolean("set") || it.optString("kind") != "person" || now - it.optLong("since") < PUT_OFF_MS }
            if (!changed && left.size == taps.size) return
            save(ctx, left)
            if (changed) DayModule.changed()
        }

        /** Put off with Later, and when: they come back here after two hours, or when they write again. */
        fun putOff(ctx: Context): Map<String, Long> = all(ctx).filter { it.optString("kind") == "person" }.associate { it.optString("key") to it.optLong("when") }

        /** For the app: what it has to do in its own lists. */
        fun forApp(ctx: Context): JSONArray {
            settle(ctx)
            return JSONArray(all(ctx).filter { it.optBoolean("set") && it.optString("kind") != "person" })
        }

        fun forget(ctx: Context, ids: Set<String>) {
            if (ids.isNotEmpty()) save(ctx, all(ctx).filter { it.optString("id") !in ids })
        }

        fun changesAt(ctx: Context, now: Long): Long = all(ctx).minOfOrNull {
            when {
                !it.optBoolean("set") -> maxOf(it.optLong("until"), now) + 200
                it.optString("kind") == "person" -> it.optLong("since") + PUT_OFF_MS
                else -> Long.MAX_VALUE
            }
        } ?: Long.MAX_VALUE

        /** Looks again then, but never wakes the phone for it: nobody reads a dark screen. */
        fun wake(ctx: Context, at: Long) {
            val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val p = PendingIntent.getBroadcast(ctx, 9291, Intent(ctx, WidgetTaps::class.java).setAction(WAKE), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            try {
                if (PlansModule.canExact(ctx)) am.setExact(AlarmManager.RTC, at, p) else am.set(AlarmManager.RTC, at, p)
            } catch (_: SecurityException) {
                am.set(AlarmManager.RTC, at, p)
            }
        }
    }
}
