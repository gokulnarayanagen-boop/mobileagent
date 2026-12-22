package com.mobileagent.agent

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import com.mobileagent.AssistActivity
import com.mobileagent.R
import org.json.JSONObject

/**
 * On the home screen: who is waiting, a big button to talk, the next plan and
 * the money. The app writes the plans and the money whenever it looks at the
 * day; who is waiting is counted here, so it is right with Dex closed too.
 */
class DexWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val v = views(context)
        ids.forEach { manager.updateAppWidget(it, v) }
    }

    companion object {
        fun save(ctx: Context, day: JSONObject) {
            MemoryStore.saveNote(ctx, "day", day.toString())
            refresh(ctx)
        }

        fun day(ctx: Context): JSONObject = try { JSONObject(MemoryStore.readNote(ctx, "day") ?: "{}") } catch (_: Exception) { JSONObject() }

        fun refresh(ctx: Context) {
            try {
                val m = AppWidgetManager.getInstance(ctx) ?: return
                val me = ComponentName(ctx, DexWidget::class.java)
                if (m.getAppWidgetIds(me).isNotEmpty()) m.updateAppWidget(me, views(ctx))
            } catch (_: Exception) {
            }
        }

        /** People in chat apps as of now, and by SMS as the app last saw them. */
        fun waiting(ctx: Context): List<String> {
            val chats = NotificationStore.waiting().filter { !it.isGroup }.sortedBy { it.timestamp }.map { it.title.replace(Regex("\\s*\\(\\d+ .*\\)$"), "").trim() }
            val sms = day(ctx).optJSONArray("sms")
            val other = if (sms == null) emptyList() else (0 until sms.length()).map { sms.optString(it) }
            val hidden = day(ctx).optJSONArray("hidden")
            val gone = if (hidden == null) emptySet() else (0 until hidden.length()).map { MemoryStore.fold(hidden.optString(it)) }.toSet()
            return (chats + other).filter { it.isNotEmpty() && MemoryStore.fold(it) !in gone }.distinctBy { MemoryStore.fold(it) }
        }

        private fun views(ctx: Context): RemoteViews {
            val v = RemoteViews(ctx.packageName, R.layout.widget_dex)
            val d = day(ctx)
            val names = waiting(ctx)
            v.setTextViewText(R.id.widget_waiting, if (names.isEmpty()) "No one waiting" else "${names.size} waiting")
            listOf(R.id.widget_a, R.id.widget_b, R.id.widget_c).forEachIndexed { i, id ->
                val n = names.getOrNull(i)
                v.setViewVisibility(id, if (n == null) View.GONE else View.VISIBLE)
                if (n != null) v.setTextViewText(id, (n.firstOrNull { it.isLetterOrDigit() } ?: '?').uppercase())
            }
            v.setOnClickPendingIntent(R.id.widget_people, RulesEngine.page(ctx, 9101, "people"))

            val next = d.optJSONArray("plans")?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) }.firstOrNull { it.optLong("at") > System.currentTimeMillis() } }
            v.setTextViewText(R.id.widget_time, next?.optString("time") ?: "Free")
            v.setTextViewText(R.id.widget_what, next?.optString("what") ?: "No more plans")
            v.setOnClickPendingIntent(R.id.widget_plans, RulesEngine.page(ctx, 9102, "plans"))
            // Written on another day: that amount says nothing about today.
            val fresh = d.optLong("on") >= java.util.Calendar.getInstance().apply {
                set(java.util.Calendar.HOUR_OF_DAY, 0); set(java.util.Calendar.MINUTE, 0); set(java.util.Calendar.SECOND, 0); set(java.util.Calendar.MILLISECOND, 0)
            }.timeInMillis
            v.setTextViewText(R.id.widget_amount, if (fresh) d.optString("amount").ifEmpty { "₹0" } else "Money")
            v.setTextViewText(R.id.widget_money_name, if (fresh) d.optString("moneyName").ifEmpty { "Spent today" } else "Tap to see today")
            v.setOnClickPendingIntent(R.id.widget_money, RulesEngine.page(ctx, 9103, "money"))

            val talk = Intent(ctx, AssistActivity::class.java).setAction(Intent.ACTION_ASSIST).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            v.setOnClickPendingIntent(R.id.widget_talk, PendingIntent.getActivity(ctx, 9104, talk, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
            return v
        }
    }
}
