package com.mobileagent.agent

import android.app.Notification
import android.app.RemoteInput
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

class AgentNotificationListenerService : NotificationListenerService() {

    companion object {
        @Volatile
        var isConnected: Boolean = false
            private set

        fun replyToNotification(context: Context, key: String, messageText: String): Boolean {
            val handle = NotificationStore.getReplyHandle(key) ?: return false
            val fillInIntent = Intent()
            val results = Bundle()
            for (ri in handle.remoteInputs) {
                results.putCharSequence(ri.resultKey, messageText)
            }
            RemoteInput.addResultsToIntent(handle.remoteInputs, fillInIntent, results)
            return try {
                handle.action.actionIntent.send(context, 0, fillInIntent)
                true
            } catch (_: Exception) {
                false
            }
        }
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        isConnected = true
        try {
            activeNotifications?.forEach { sbn -> captureNotification(sbn) }
        } catch (_: Exception) {
            // Ignore initial seed errors
        }
    }

    override fun onListenerDisconnected() {
        isConnected = false
        super.onListenerDisconnected()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn != null) {
            captureNotification(sbn)
        }
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?) {
        if (sbn != null) {
            NotificationStore.markDismissed(sbn.key)
        }
    }

    private fun captureNotification(sbn: StatusBarNotification) {
        if (sbn.packageName == applicationContext.packageName) return

        val notification = sbn.notification ?: return
        val extras = notification.extras ?: Bundle.EMPTY

        val replyHandle = extractReplyHandle(notification)
        val isOngoing = (notification.flags and Notification.FLAG_ONGOING_EVENT) != 0
        if (isOngoing && replyHandle == null) return

        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        var text = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim().orEmpty()
        if (text.isEmpty()) {
            text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        }
        if (text.isEmpty()) {
            text = extractMessagingStyleText(extras)
        }

        if (title.isEmpty() && text.isEmpty()) return

        val appName = resolveAppLabel(sbn.packageName)
        val captured = CapturedNotification(
            key = sbn.key,
            packageName = sbn.packageName,
            appName = appName,
            title = title.ifEmpty { appName },
            text = text,
            timestamp = sbn.postTime,
            canReply = replyHandle != null,
            dismissed = false
        )
        NotificationStore.upsert(captured, replyHandle)
    }

    @Suppress("DEPRECATION")
    private fun extractMessagingStyleText(extras: Bundle): String {
        val messages = extras.getParcelableArray(Notification.EXTRA_MESSAGES) ?: return ""
        val lines = mutableListOf<String>()
        for (parcel in messages.takeLast(3)) {
            if (parcel is Bundle) {
                val sender = parcel.getCharSequence("sender")?.toString()?.trim().orEmpty()
                val body = parcel.getCharSequence("text")?.toString()?.trim().orEmpty()
                if (body.isNotEmpty()) {
                    lines.add(if (sender.isNotEmpty()) "$sender: $body" else body)
                }
            }
        }
        return lines.joinToString("\n")
    }

    private fun extractReplyHandle(notification: Notification): ReplyHandle? {
        val actions = notification.actions ?: return null
        for (action in actions) {
            val remoteInputs = action.remoteInputs
            if (remoteInputs != null && remoteInputs.isNotEmpty() && action.actionIntent != null) {
                return ReplyHandle(action, remoteInputs)
            }
        }
        return null
    }

    private fun resolveAppLabel(packageName: String): String {
        return try {
            val pm = applicationContext.packageManager
            val appInfo = pm.getApplicationInfo(packageName, 0)
            pm.getApplicationLabel(appInfo).toString()
        } catch (_: Exception) {
            packageName.substringAfterLast('.')
        }
    }
}
