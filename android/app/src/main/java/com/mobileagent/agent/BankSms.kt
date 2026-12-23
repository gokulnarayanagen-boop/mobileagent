package com.mobileagent.agent

import android.content.Context
import org.json.JSONObject
import java.text.Normalizer

/**
 * Money that left the account, read from a bank's message while Dex is closed.
 * The same steps as readPayment in src/day/bankSms.ts, with the same rules
 * (assets/bank.json, copied from bankRules.ts): BankSmsTest and BankSms.test.ts
 * read the same messages and must agree.
 */
class BankSms(rules: JSONObject) {
    private val re = rules.keys().asSequence().associateWith { Regex(rules.getString(it), RegexOption.IGNORE_CASE) }
    private fun rule(name: String): Regex = re.getValue(name)
    private fun has(name: String, text: String) = rule(name).containsMatchIn(text)
    private fun cut(name: String, text: String) = rule(name).replace(text, " ")

    companion object {
        @Volatile private var made: BankSms? = null
        fun get(ctx: Context): BankSms = made ?: BankSms(
            JSONObject(ctx.assets.open("bank.json").bufferedReader().use { it.readText() })
        ).also { made = it }

        /** Styled letters ("𝗱𝗲𝗯𝗶𝘁𝗲𝗱") and Hindi or Telugu digits, as plain ones, on one line. */
        private fun plain(text: String): String = Normalizer.normalize(text, Normalizer.Form.NFKC)
            .map { if (it in '\u0966'..'\u096F' || it in '\u0C66'..'\u0C6F') Character.digit(it, 10).digitToChar() else it }
            .joinToString("").replace(Regex("\\s+"), " ").trim()
    }

    /** The message without its "get ₹100 back on your next purchase" lines. */
    private fun withoutOffers(body: String): String {
        if (!has("nextSpend", body) || !has("reward", body)) return body
        val out = StringBuilder()
        var start = 0
        for (end in rule("clauseEnd").findAll(body)) {
            val line = body.substring(start, end.range.first)
            start = end.range.last + 1
            val next = rule("nextSpend").find(line)
            if (next != null && has("reward", line)) {
                val from = rule("rewardVerb").find(line)?.range?.first?.takeIf { it < next.range.first } ?: next.range.first
                val before = line.substring(0, from)
                val offer = line.substring(from)
                if (listOf("state", "debitRegional", "notDebitRegional", "unfinished").none { has(it, offer) }) {
                    if (listOf("debit", "debitRegional", "moved", "state").any { has(it, before) }) out.append(before).append(end.value)
                    continue
                }
            }
            out.append(line).append(end.value)
        }
        return out.toString().trimStart()
    }

    private fun number(raw: String?): Double? = raw?.replace(",", "")?.toDoubleOrNull()

    /** The amount written nearest to "debited", in rupees. */
    private fun amount(text: String): Double? {
        val found = rule("amount").findAll(text).toList()
        if (found.isEmpty()) return number(rule("amountAfterDebit").find(text)?.groupValues?.get(1))
        val verbs = rule("debit").findAll(text).map { it.range }.toList()
        val best = found.minByOrNull { m ->
            verbs.minOfOrNull { v -> if (m.range.first > v.last) m.range.first - v.last - 1 else if (v.first > m.range.last) v.first - m.range.last - 1 else 0 } ?: 0
        } ?: return null
        if (has("foreign", best.value)) return null
        return number(best.groupValues.drop(1).firstOrNull { it.isNotEmpty() })
    }

    /** The amount in rupees, or null for anything that is not a payment made. [from]: who wrote it, as the alert shows them. */
    fun wentOut(body: String, from: String): Double? {
        val text = withoutOffers(plain(body))
        // A person can write "paid 500 to the plumber": only a bank names the account too.
        if (ScamCheck.isNumber(from) || (!ScamCheck.isCompany(from) && !has("last4", text) && !has("upiReference", text))) return null
        if (has("chat", text) || has("notDebitRegional", text)) return null
        val status = cut("ifReversed", text)
        if (has("unfinished", status) || has("notDone", status) || has("otpCode", text)) return null
        val debit = rule("debit").find(text)
        if (has("offerLead", text.substring(0, debit?.range?.first ?: text.length).trim()) || has("recap", text)) return null
        if (debit == null && !has("debitRegional", text)) return null
        return amount(listOf("support", "balance", "maskedDigits", "referenceDigits").fold(text) { t, name -> cut(name, t) })?.takeIf { it > 0 }
    }
}
