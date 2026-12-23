package com.mobileagent.agent

import com.mobileagent.agent.WidgetCards.HOUR
import com.mobileagent.agent.WidgetCards.MIN
import com.mobileagent.agent.WidgetCards.Money
import com.mobileagent.agent.WidgetCards.Owed
import com.mobileagent.agent.WidgetCards.Plan
import com.mobileagent.agent.WidgetCards.Waits
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetCardsTest {
    private val day = WidgetCards.midnight(1_798_000_000_000L)
    private val five = day + 17 * HOUR + 20 * MIN
    private val money = Money("₹640", "₹360", 64, true)
    private fun plan(what: String, at: Long, kind: String = "reminder", timed: Boolean = true, passes: Boolean = false) = Plan(what, kind, at, timed, what, passes)
    private fun list(now: Long = five, waits: List<Waits> = emptyList(), plans: List<Plan> = emptyList(), m: Money? = money, owed: List<Owed> = emptyList(), names: Boolean = true) =
        WidgetCards.list(now, waits, plans, m, owed, names)

    @Test fun `a plan within the hour comes before people, a later one after`() {
        val waits = listOf(Waits("Asha", five - 2 * HOUR))
        val soon = list(waits = waits, plans = listOf(plan("Gym", day + 18 * HOUR)))
        assertEquals(listOf("Gym at 6 pm", "Asha needs an answer", "₹360 left for today"), soon.map { it.big })
        assertEquals("In 40 minutes", soon[0].small)
        assertEquals(listOf("Done", "1 hour later"), listOf(soon[0].first?.text, soon[0].second?.text))
        val later = list(waits = waits, plans = listOf(plan("Dinner", day + 20 * HOUR + 30 * MIN)))
        assertEquals(listOf("Asha needs an answer", "Dinner at 8:30 pm", "₹360 left for today"), later.map { it.big })
        assertEquals(listOf("Wrote 2 hours ago", "Later today"), later.take(2).map { it.small })
    }

    @Test fun `in the evening money comes before what is loose`() {
        val nine = day + 21 * HOUR
        val cards = list(now = nine, plans = listOf(plan("Buy milk", day + 24 * HOUR, "todo", timed = false), plan("Meeting", day + 34 * HOUR, "event")))
        assertEquals(listOf("₹360 left for today", "Buy milk", "Meeting at 10 am"), cards.map { it.big })
        assertEquals(64, cards[0].bar)
        assertEquals(listOf("To do today", "Tomorrow"), cards.drop(1).map { it.small })
        // Nothing to tick or move a day before.
        assertEquals(listOf("Done", null), cards.drop(1).map { it.first?.text })
        assertNull("the calendar can't be moved", cards[2].second)
    }

    @Test fun `what passed by itself is gone, what was missed stays`() {
        val cards = list(m = null, plans = listOf(plan("Stand-up", five - HOUR, "event", passes = true), plan("Call the bank", five - HOUR), plan("Post the letter", day - 5 * HOUR)))
        assertEquals(listOf("Call the bank" to "Was at 4:20 pm", "Post the letter" to "Left from before"), cards.map { it.big to it.small })
    }

    @Test fun `bills and money owed`() {
        val cards = list(m = null, plans = listOf(plan("Electricity, ₹1,240", day + 21 * HOUR, "bill")), owed = listOf(Owed("Ravi", "lent", "Ravi owes you ₹500", "₹500", day), Owed("Kiran", "borrowed", "You owe Kiran ₹200", "₹200", day + 48 * HOUR)))
        assertEquals(listOf("Electricity, ₹1,240", "Ravi owes you ₹500", "You owe Kiran ₹200"), cards.map { it.big })
        assertEquals(listOf("Paid", "Got it back", "Paid back"), cards.map { it.first?.text })
        assertEquals(listOf("To pay by tonight", "Due today"), cards.take(2).map { it.small })
    }

    @Test fun `names off, money off, no limit, nothing at all`() {
        val waits = listOf(Waits("Asha", five - 3 * MIN), Waits("Ravi", five))
        assertEquals(listOf("2 people need an answer"), list(waits = waits, m = null, names = false).map { it.big })
        assertTrue(list(waits = waits, names = false).none { "Asha" in it.big + it.small + it.person })
        assertEquals("₹640 spent today", list(m = Money("₹640", null, null, true)).single().big)
        assertTrue(list(m = Money("₹0", null, null, false)).isEmpty())
        assertEquals("Nothing is waiting", WidgetCards.quiet(five, true).big)
        assertEquals("Nothing planned today", WidgetCards.quiet(five, false).big)
    }

    @Test fun `a long plan keeps its hour in the small line`() {
        val c = list(m = null, plans = listOf(plan("Call the electrician about the kitchen fan", five + 25 * MIN))).single()
        assertEquals("Call the electrician about the kitchen fan", c.big)
        assertEquals("5:45 pm, in 25 minutes", c.small)
    }

    @Test fun `looks again when the words stop being right`() {
        val gym = plan("Gym", day + 18 * HOUR)
        assertEquals(five + 5 * MIN, WidgetCards.changesAt(five, emptyList(), listOf(gym)))
        assertEquals(day + 17 * HOUR, WidgetCards.changesAt(day + 12 * HOUR, emptyList(), listOf(gym)))
        assertEquals(five + 30 * MIN, WidgetCards.changesAt(five, listOf(Waits("Asha", five - 2 * HOUR)), emptyList()))
        assertEquals(day + 20 * HOUR, WidgetCards.changesAt(five, emptyList(), emptyList()))
        assertEquals(WidgetCards.midnight(five, 1), WidgetCards.changesAt(day + 22 * HOUR, emptyList(), emptyList()))
    }
}
