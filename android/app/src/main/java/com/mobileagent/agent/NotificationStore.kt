package com.mobileagent.agent

import android.app.Notification
import android.app.RemoteInput
import java.util.concurrent.ConcurrentHashMap

data class CapturedNotification(
    val key: String,
    val packageName: String,
    val appName: String,
    val title: String,
    val text: String,
    val timestamp: Long,
    val canReply: Boolean,
    val dismissed: Boolean = false
)

data class ReplyHandle(
    val action: Notification.Action,
    val remoteInputs: Array<RemoteInput>
)

object NotificationStore {
    private const val MAX_ITEMS = 100
    private val items = mutableListOf<CapturedNotification>()
    private val replyHandles = ConcurrentHashMap<String, ReplyHandle>()

    fun upsert(notification: CapturedNotification, replyHandle: ReplyHandle? = null) {
        synchronized(items) {
            items.removeAll { it.key == notification.key }
            items.add(0, notification)
            while (items.size > MAX_ITEMS) {
                val removed = items.removeAt(items.lastIndex)
                replyHandles.remove(removed.key)
            }
        }
        if (replyHandle != null) {
            replyHandles[notification.key] = replyHandle
        } else {
            replyHandles.remove(notification.key)
        }
    }

    fun markDismissed(key: String) {
        synchronized(items) {
            val idx = items.indexOfFirst { it.key == key }
            if (idx >= 0) {
                items[idx] = items[idx].copy(dismissed = true)
            }
        }
        replyHandles.remove(key)
    }

    fun getRecent(appFilter: String?, limit: Int): List<CapturedNotification> {
        val safeLimit = limit.coerceIn(1, MAX_ITEMS)
        val filterLower = appFilter?.trim()?.lowercase()?.takeIf { it.isNotEmpty() }
        synchronized(items) {
            return items
                .asSequence()
                .filter { !it.dismissed }
                .filter { item ->
                    filterLower == null ||
                        item.appName.lowercase().contains(filterLower) ||
                        item.packageName.lowercase().contains(filterLower) ||
                        item.title.lowercase().contains(filterLower)
                }
                .take(safeLimit)
                .toList()
        }
    }

    fun getReplyHandle(key: String): ReplyHandle? = replyHandles[key]
}
