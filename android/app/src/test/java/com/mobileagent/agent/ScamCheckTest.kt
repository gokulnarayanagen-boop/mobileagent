package com.mobileagent.agent

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The same examples as __tests__/scam.test.ts: both checks must agree on every one. */
class ScamCheckTest {
    private fun read(path: String): String = listOf(path, "app/$path").map { File(it) }.first { it.exists() }.readText()

    @Test
    fun agreesWithTheAppOnEveryExample() {
        val check = ScamCheck(JSONObject(read("src/main/assets/scam.json")))
        val cases = JSONObject(read("src/test/resources/scam-cases.json"))
        val wrong = mutableListOf<String>()
        var seen = 0
        for ((name, fake) in listOf("fake" to true, "fine" to false)) {
            val list = cases.getJSONArray(name)
            for (i in 0 until list.length()) {
                val c = list.getJSONObject(i)
                seen += 1
                val hit = check.check(c.getString("from"), c.optBoolean("known"), c.getString("text"))
                if ((hit != null) != fake) wrong.add("$name $i: ${c.getString("text")} → $hit")
                val why = c.optJSONArray("reasons")
                if (hit != null && why != null) {
                    val want = (0 until why.length()).map { why.getString(it) }
                    if (hit.reasons != want) wrong.add("$name $i: ${hit.reasons} should be $want")
                }
                if (hit != null && c.has("pretends") && hit.pretends != c.getString("pretends")) wrong.add("$name $i: pretends to be ${hit.pretends}")
            }
        }
        assertEquals(wrong.joinToString("\n"), 0, wrong.size)
        assertTrue("only $seen examples", seen > 25)
    }

    @Test
    fun moneyThatWentOut() {
        assertEquals(500.0, Payments.wentOut("Sent Rs.500.00 From HDFC Bank A/C x1234 To SWIGGY On 22/12/26. Not You? Call 18002586161"))
        assertEquals(2540.0, Payments.wentOut("INR 2,540.00 debited from A/c XX12 on 22-12-26 to AMAZON. Avl Bal INR 10,000"))
        assertEquals(1200.0, Payments.wentOut("₹1,200 spent on your card at Reliance"))
        assertEquals(null, Payments.wentOut("Rs.50,000 credited to your a/c XX12 by NEFT"))
        assertEquals(null, Payments.wentOut("482913 is your OTP for a txn of Rs.2,000"))
        assertEquals(null, Payments.wentOut("Rs.999 will be debited on 25 Dec for Netflix"))
        assertEquals(null, Payments.wentOut("Your payment of Rs 300 failed"))
        assertEquals(null, Payments.wentOut("See you at 5"))
    }
}
