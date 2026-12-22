package com.mobileagent.agent

import org.json.JSONArray
import org.json.JSONObject

/** Why a message looks fake; the words behind each reason are in src/day/scam.ts. */
data class ScamHit(val pretends: String, val reasons: List<String>, val link: String)

/**
 * The same check as src/day/scam.ts, with the same patterns (assets/scam.json),
 * so a warning can come the moment a message does, with Dex closed.
 * Change both together: ScamCheckTest and scam.test.ts share their examples.
 */
class ScamCheck(rules: JSONObject) {
    private val signals = rules.getJSONObject("signals").let { o ->
        o.keys().asSequence().associateWith { Regex(o.getString(it), RegexOption.IGNORE_CASE) }
    }
    private val claims = rules.getJSONArray("claims").let { a ->
        (0 until a.length()).map { a.getJSONArray(it).getString(0) to Regex(a.getJSONArray(it).getString(1), RegexOption.IGNORE_CASE) }
    }
    private val official = strings(rules.getJSONArray("official"))
    private val short = strings(rules.getJSONArray("short"))
    private val oddEndings = strings(rules.getJSONArray("oddEndings")).toSet()
    private val mimic = Regex(rules.getString("mimic"), RegexOption.IGNORE_CASE)

    private fun strings(a: JSONArray) = (0 until a.length()).map { a.getString(it) }
    private fun has(name: String, text: String) = signals[name]?.containsMatchIn(text) == true
    private fun isUnder(host: String, domain: String) = host == domain || host.endsWith(".$domain")

    companion object {
        private val LINK = Regex("(?:https?://)?((?:[a-z0-9-]+\\.)+[a-z]{2,12})(?=[/:?\\s.,)]|$)(?:/\\S*)?", RegexOption.IGNORE_CASE)
        private val FILE = Regex("\\.(?:pdf|jpe?g|png|docx?|xlsx?|txt|mp[34]|zip)$", RegexOption.IGNORE_CASE)

        /** Web addresses in a text: "bank-kyc.example", "https://bit.ly/x". */
        fun hosts(text: String): List<String> = LINK.findAll(text)
            .filter { m -> m.value.contains("//") || (!FILE.containsMatchIn(m.groupValues[1]) && !Regex("[a-z0-9._%+-]@$", RegexOption.IGNORE_CASE).containsMatchIn(text.substring(0, m.range.first))) }
            .filter { m -> m.value.contains("//") || !Regex("^[a-z]+\\.[A-Z]").containsMatchIn(m.groupValues[1]) }
            .map { it.groupValues[1].lowercase() }.toList()

        /** "AX-HDFCBK": a company's own sender name, not a phone number. */
        fun isCompany(from: String): Boolean = Regex("^[A-Z]{2}-?[A-Z0-9]{3,9}(?:-[A-Z])?$").matches(from.trim())
        fun isNumber(from: String): Boolean = from.none { it.isLetter() } && from.count { it.isDigit() } >= 10
    }

    /** [known]: in the contacts. Null when nothing is wrong with it. */
    fun check(from: String, known: Boolean, text: String): ScamHit? {
        val rush = has("rush", text)
        val secret = has("secret", text) && !has("secretNot", text)
        val prize = has("prize", text)
        val app = has("app", text)
        val job = has("job", text)
        val arrest = has("arrest", text)
        val callback = has("callback", text)
        val money = has("money", text)
        val newNumber = has("newnumber", text) && money
        val links = hosts(text)
        val bad = links.firstOrNull { h -> official.none { isUnder(h, it) } }
        val hidden = bad != null && short.any { isUnder(bad, it) }
        val odd = bad != null && (hidden || bad.substringAfterLast('.') in oddEndings || mimic.containsMatchIn(bad))
        val pretends = claims.firstOrNull { it.second.containsMatchIn(text) }?.first.orEmpty()
        val claim = pretends.isNotEmpty()

        val points = when {
            // Even a friend's number can be in someone else's hands.
            known -> if (secret || app) 3 else 0
            isCompany(from) -> if (odd && (secret || prize || rush)) 3 else 0
            else ->
                (if (secret) 3 else 0) + (if (app) 3 else 0) + (if (arrest) 3 else 0) + (if (newNumber) 3 else 0) +
                    (if (claim && rush) 2 else 0) + (if (claim && bad != null) 3 else 0) + (if (claim && callback && rush) 1 else 0) +
                    (if (odd) 2 else 0) + (if (rush && bad != null) 1 else 0) +
                    (if (prize) 2 else 0) + (if (prize && (bad != null || callback || money)) 1 else 0) +
                    (if (job) 2 else 0) + (if (job && (links.isNotEmpty() || callback || Regex("\\b(?:whatsapp|telegram)\\b", RegexOption.IGNORE_CASE).containsMatchIn(text))) 1 else 0)
        }
        if (points < 3) return null
        val reasons = mutableListOf<String>()
        if (arrest) reasons.add("arrest")
        if (secret) reasons.add("secret")
        if (app) reasons.add("app")
        if (newNumber) reasons.add("newnumber")
        if (rush) reasons.add("rush")
        if (bad != null) reasons.add(if (hidden) "hidden" else "link")
        if (prize) reasons.add("prize")
        if (job) reasons.add("job")
        if (claim && !known && isNumber(from)) reasons.add("sender")
        if (callback && claim) reasons.add("callback")
        return ScamHit(pretends, reasons.take(3), bad.orEmpty())
    }
}
