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
}
