package com.mobileagent.agent

import android.app.Notification
import android.app.RemoteInput
import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap

data class CapturedNotification(
    val key: String,
    val packageName: String,
    val appName: String,
    val title: String,
    val text: String,
    val timestamp: Long,
    val canReply: Boolean,
    val dismissed: Boolean = false,
    val isGroup: Boolean = false,
    /** The last message in it is the user's own: answered. */
    val answered: Boolean = false,
    /** Messages in it since the user last wrote. */
    val count: Int = 1,
)

data class ReplyHandle(
    val action: Notification.Action,
    val remoteInputs: Array<RemoteInput>
)

object NotificationStore {
    private const val MAX_ITEMS = 100
    private const val WAIT_MS = 3 * 86_400_000L
    private val items = mutableListOf<CapturedNotification>()
    private val replyHandles = ConcurrentHashMap<String, ReplyHandle>()

    /** Messages swiped away without being opened: the person still waits. */
    private val swiped = LinkedHashMap<String, CapturedNotification>()

    fun upsert(notification: CapturedNotification, replyHandle: ReplyHandle? = null) {
        synchronized(items) {
            items.removeAll { it.key == notification.key }
            items.add(0, notification)
            swiped.remove(notification.key)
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

    fun find(key: String): CapturedNotification? = synchronized(items) { items.firstOrNull { it.key == key } }

    /** Gone from the shade: [seen] when it was opened or answered, not just swiped away. */
    fun markDismissed(key: String, seen: Boolean = true) {
        synchronized(items) {
            val idx = items.indexOfFirst { it.key == key }
            if (idx >= 0) {
                val n = items[idx]
                items[idx] = n.copy(dismissed = true)
                if (!seen && !n.dismissed && !n.answered && ChatApps.has(n.packageName)) swiped[key] = n
            }
            if (seen) swiped.remove(key)
        }
        if (seen) replyHandles.remove(key)
    }

    /** Answered from Dex. The way to answer stays, for one more message. */
    fun markAnswered(key: String) {
        synchronized(items) {
            val idx = items.indexOfFirst { it.key == key }
            if (idx >= 0) items[idx] = items[idx].copy(answered = true)
            swiped.remove(key)
        }
    }

    /** Chats not opened and not answered, the swiped ones too. */
    fun waiting(): List<CapturedNotification> {
        val oldest = System.currentTimeMillis() - WAIT_MS
        synchronized(items) {
            swiped.values.removeAll { it.timestamp < oldest }
            return (items.filter { !it.dismissed && !it.answered && ChatApps.has(it.packageName) } + swiped.values).distinctBy { it.key }
        }
    }

    fun clearSwiped() = synchronized(items) { swiped.clear() }

    /** Kept over a restart, locked like the rest of the memory. */
    fun saveSwiped(ctx: Context) {
        val arr = JSONArray()
        synchronized(items) { swiped.values.toList() }.forEach {
            arr.put(JSONObject().put("k", it.key).put("p", it.packageName).put("a", it.appName).put("t", it.title).put("m", it.text).put("at", it.timestamp).put("g", it.isGroup))
        }
        MemoryStore.saveNote(ctx, "swiped", arr.toString())
    }

    fun loadSwiped(ctx: Context) {
        val arr = try { JSONArray(MemoryStore.readNote(ctx, "swiped") ?: return) } catch (_: Exception) { return }
        synchronized(items) {
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val key = o.optString("k")
                // The way to answer from Dex does not survive a restart; opening the app does.
                if (key !in swiped && items.none { it.key == key }) {
                    swiped[key] = CapturedNotification(key, o.optString("p"), o.optString("a"), o.optString("t"), o.optString("m"), o.optLong("at"), false, true, o.optBoolean("g"))
                }
            }
        }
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

/** Apps people write in. */
object ChatApps {
    private val chats = setOf(
        "com.whatsapp", "com.whatsapp.w4b", "org.telegram.messenger", "org.telegram.messenger.web", "org.thunderdog.challegram",
        "org.thoughtcrime.securesms", "com.facebook.orca", "com.instagram.android", "com.aratai.chat",
    )
    private val sms = setOf(
        "com.google.android.apps.messaging", "com.android.mms", "com.samsung.android.messaging", "com.vivo.message", "com.truecaller", "com.oneplus.mms", "com.android.messaging",
    )

    fun has(pkg: String): Boolean = pkg in chats
    fun isSms(pkg: String): Boolean = pkg in sms
}
