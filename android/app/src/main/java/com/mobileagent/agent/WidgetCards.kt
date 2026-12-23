package com.mobileagent.agent

import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/** What the home-screen widget says, worked out from the day. No Android in here, so it can be tested. */
object WidgetCards {
    const val MIN = 60_000L
    const val HOUR = 60 * MIN
    private const val DAY = 24 * HOUR

    data class Waits(val name: String, val at: Long)
    data class Plan(
        val id: String, val kind: String, val at: Long, val timed: Boolean, val what: String,
        /** Over by itself once its time has come: a meeting, a calendar event. */
        val passes: Boolean = false, val reminderId: String = "", val repeats: Boolean = false,
    )
    /** [share]: how much of today's part is gone, 0 to 100; null without a limit. */
    data class Money(val spent: String, val left: String?, val share: Int?, val any: Boolean)
    data class Owed(val who: String, val dir: String, val line: String, val sum: String, val due: Long)

    data class Button(val text: String, val act: String)
    data class Card(
        /** people, plans, money or today: the colour, and the page it opens. */
        val kind: String,
        val small: String, val big: String,
        val first: Button? = null, val second: Button? = null,
        val bar: Int? = null,
        /** What a button is about. */
        val person: String = "", val plan: Plan? = null, val owed: Owed? = null,
        /** Under the big card, when it is pulled taller. */
        val title: String = big, val sub: String = small,
    )

    fun midnight(at: Long, days: Int = 0): Long = Calendar.getInstance().apply {
        timeInMillis = at
        set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
        add(Calendar.DAY_OF_YEAR, days)
    }.timeInMillis

    private fun hour(at: Long) = Calendar.getInstance().apply { timeInMillis = at }.get(Calendar.HOUR_OF_DAY)

    /** "6 pm", "9:30 am". */
    fun clock(at: Long): String {
        val c = Calendar.getInstance().apply { timeInMillis = at }
        val h = c.get(Calendar.HOUR_OF_DAY)
        val m = c.get(Calendar.MINUTE)
        return "${if (h % 12 == 0) 12 else h % 12}${if (m == 0) "" else ":%02d".format(Locale.US, m)} ${if (h < 12) "am" else "pm"}"
    }

    /** "just now", "40 minutes ago", "2 hours ago", "yesterday". */
    fun ago(at: Long, now: Long): String {
        val mins = ((now - at) / MIN).coerceAtLeast(0)
        fun n(x: Long, word: String) = "$x $word${if (x == 1L) "" else "s"} ago"
        return when {
            mins < 1 -> "just now"
            mins < 60 -> n(mins, "minute")
            at >= midnight(now) || mins < 360 -> n(mins / 60, "hour")
            at >= midnight(now, -1) -> "yesterday"
            else -> n(Math.round((midnight(now) - midnight(at)) / DAY.toDouble()), "day")
        }
    }

    /** "now", "in 1 minute", "in 40 minutes": to the nearest five when it is further off. */
    private fun soon(at: Long, now: Long): String {
        val exact = (at - now + MIN / 2) / MIN
        val mins = if (exact > 10) (exact + 2) / 5 * 5 else exact
        return if (mins < 1) "now" else if (mins == 1L) "in 1 minute" else if (mins >= 60) "in 1 hour" else "in $mins minutes"
    }

    private fun cap(s: String) = s.replaceFirstChar { it.uppercase() }

    private fun planCard(p: Plan, now: Long): Card {
        val today = midnight(now)
        val late = p.timed && p.at < now
        val small = when {
            p.kind == "bill" -> if (p.at < midnight(now, 1)) "To pay by tonight" else "To pay by tomorrow night"
            !p.timed -> "To do today"
            p.at < today -> "Left from before"
            late -> "Was at ${clock(p.at)}"
            p.at - now <= HOUR -> cap(soon(p.at, now))
            p.at < midnight(now, 1) -> "Later today"
            else -> "Tomorrow"
        }
        val at = p.timed && !late && p.kind != "bill"
        // "Tomorrow": the hour matters more than how the title is cut.
        val big = if (at && p.what.length <= 34) "${p.what} at ${clock(p.at)}" else p.what
        // Nothing to tick or move a day before.
        val ahead = p.timed && p.at >= midnight(now, 1) && p.kind != "bill"
        val done = if (ahead) null else if (p.kind == "bill") Button("Paid", "done") else Button("Done", "done")
        // The calendar is not Dex's to move, and a bill has its own day.
        val later = if (!ahead && p.timed && (p.kind == "reminder" || p.kind == "todo")) Button("1 hour later", "later") else null
        return Card("plans", if (at && p.what.length > 34) "${clock(p.at)}, ${small.lowercase()}" else small, big, done, later, plan = p)
    }

    /** Everything worth a line now, the most pressing first. */
    fun list(now: Long, waits: List<Waits>, plans: List<Plan>, money: Money?, owed: List<Owed>, names: Boolean): List<Card> {
        val open = plans.filter { !(it.passes && it.at < now) }
        val (near, rest) = open.partition { it.kind != "bill" && it.timed && it.at - now <= HOUR && it.at > now - 3 * HOUR }
        val today = rest.filter { it.timed && it.at >= now && it.at < midnight(now, 1) }.sortedBy { it.at }
        val loose = rest.filter { !it.timed || it.at < now }.sortedBy { it.at }
        val next = rest.filter { it.timed && it.at >= midnight(now, 1) }.sortedBy { it.at }

        val people = when {
            waits.isEmpty() -> emptyList()
            names -> waits.map { Card("people", "Wrote ${ago(it.at, now)}", "${it.name} needs an answer", Button("Reply", "reply"), Button("Later", "later"), person = it.name) }
            // Names switched off: how many, and nothing else.
            else -> listOf(Card("people", "Wrote ${ago(waits.first().at, now)}", if (waits.size == 1) "Someone needs an answer" else "${waits.size} people need an answer", Button("Reply", "reply")))
        }
        val pays = money?.let {
            val left = it.left
            when {
                left != null -> listOf(Card("money", "${it.spent} spent today", "$left left for today", bar = it.share))
                it.any -> listOf(Card("money", "No monthly limit yet", "${it.spent} spent today", Button("Set a limit", "limit")))
                else -> emptyList()
            }
        } ?: emptyList()
        val (dueNow, dueSoon) = owed.map {
            val day = midnight(it.due)
            val due = when {
                day < midnight(now) -> "Was due before today"
                day == midnight(now) -> "Due today"
                day == midnight(now, 1) -> "Due tomorrow"
                else -> "Due on ${SimpleDateFormat("EEEE", Locale.US).format(Date(it.due))}"
            }
            (day <= midnight(now)) to Card("money", due, it.line, Button(if (it.dir == "lent") "Got it back" else "Paid back", "back"), owed = it)
        }.let { all -> all.filter { it.first }.map { it.second } to all.filter { !it.first }.map { it.second } }

        val evening = hour(now) >= 20
        return near.sortedBy { it.at }.map { planCard(it, now) } +
            people +
            (if (evening) pays else emptyList()) +
            today.map { planCard(it, now) } +
            dueNow +
            loose.map { planCard(it, now) } +
            (if (evening) next.map { planCard(it, now) } else emptyList()) +
            dueSoon +
            (if (evening) emptyList() else pays) +
            (if (evening) emptyList() else next.map { planCard(it, now) })
    }

    /** [seesChats]: Dex may see who writes; without that, silence says nothing. */
    fun quiet(now: Long, seesChats: Boolean): Card =
        Card("today", SimpleDateFormat("EEEE d MMMM", Locale.US).format(Date(now)), if (seesChats) "Nothing is waiting" else "Nothing planned today")

    /** When the words above stop being right. */
    fun changesAt(now: Long, waits: List<Waits>, plans: List<Plan>): Long {
        val next = mutableListOf(midnight(now, 1))
        if (hour(now) < 20) next += midnight(now) + 20 * HOUR
        for (p in plans) if (p.timed) next += listOf(p.at - HOUR, p.at, p.at + 3 * HOUR).filter { it > now }
        val counting = plans.any { it.timed && it.at > now && it.at - now <= HOUR } || waits.any { now - it.at < HOUR }
        if (counting) next += now + 5 * MIN else if (waits.isNotEmpty()) next += now + 30 * MIN
        return next.min().coerceAtLeast(now + MIN)
    }
}
