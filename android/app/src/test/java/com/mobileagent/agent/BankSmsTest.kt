package com.mobileagent.agent

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File

class BankSmsTest {
    private fun read(path: String): String = listOf(path, "app/$path", "android/app/$path").map { File(it) }.first { it.exists() }.readText()
    private val bank = BankSms(JSONObject(read("src/main/assets/bank.json")))

    /** The messages of __tests__/BankSms.test.ts: the alert goes off for the payments it is sure of, and for no other. */
    @Test
    fun agreesWithTheAppOnEveryMessage() {
        val messages = read("../../__tests__/fixtures/bankSms.tsv").lines().filter { it.isNotBlank() }.map { it.split("\t") }
        val answers = read("../../__tests__/fixtures/bankSmsExpected.tsv").lines().filter { it.isNotBlank() }.map { it.split("\t") }
        assertEquals(247, messages.size)
        val wrong = mutableListOf<String>()
        messages.forEachIndexed { i, (from, body) ->
            val want = answers[i].takeIf { it[0] == "DETECT" }?.get(1)?.toDouble()
            val got = bank.wentOut(body, from)
            val foreign = Regex("\\b(?:USD|EUR|GBP|AED|SGD)\\b|[$£€]").containsMatchIn(body)
            val person = ScamCheck.isNumber(from)
            if (got != (if (foreign || person) null else want)) wrong.add("${i + 1} [$from] $body → $got, not $want")
        }
        assertEquals(wrong.joinToString("\n"), 0, wrong.size)
    }

    @Test
    fun moneyThatWentOut() {
        val hdfc = "VM-HDFCBK"
        assertEquals(500.0, bank.wentOut("Sent Rs.500.00 From HDFC Bank A/C x1234 To SWIGGY On 22/12/26. Not You? Call 18002586161", hdfc))
        assertEquals(2540.0, bank.wentOut("INR 2,540.00 debited from A/c XX12 on 22-12-26 to AMAZON. Avl Bal INR 10,000", hdfc))
        assertEquals(1200.0, bank.wentOut("₹1,200 spent on your card at Reliance", hdfc))
        assertEquals(450.0, bank.wentOut("Rs.450.00 debited from A/c XX1234 to SAMPLE STORE. Pre-approved loan of Rs.500000. Apply now!", hdfc))
        for (no in listOf(
            "Rs.50,000 credited to your a/c XX12 by NEFT",
            "482913 is your OTP for a txn of Rs.2,000",
            "Rs.999 will be debited on 25 Dec for Netflix",
            "Your payment of Rs 300 failed",
            "Get ₹100 cashback on your next purchase at ZOMATO with Credit Card XX4632.",
            "You spent Rs.12,000 at AMAZON this month. See your summary.",
            "See you at 5",
        )) assertEquals(no, null, bank.wentOut(no, hdfc))
        // The bank under its own name, as some message apps show it; and a friend.
        assertEquals(500.0, bank.wentOut("Rs.500 debited from A/c XX1234 to SWIGGY", "HDFC Bank"))
        assertEquals(null, bank.wentOut("paid Rs.500 to the plumber", "Ravi"))
        assertEquals(null, bank.wentOut("Rs.500 debited from A/c XX1234 to SWIGGY", "+919800000002"))
    }
}
