package com.mobileagent.agent

import android.app.Notification
import android.app.Person
import android.app.RemoteInput
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Telephony
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import java.util.concurrent.Executors

class AgentNotificationListenerService : NotificationListenerService() {

    companion object {
        @Volatile
        var isConnected: Boolean = false
            private set

        @Volatile
        var instance: AgentNotificationListenerService? = null
            private set

        /** "Amma (3 messages)" */
        private val COUNT = Regex("\\s*\\(\\d+\\s+(?:new\\s+)?(?:messages?|unread)\\)", RegexOption.IGNORE_CASE)
        private val OWN = setOf("you", "me")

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
                NotificationStore.markAnswered(key)
                RulesEngine.onSeen(context, key)
                true
            } catch (_: Exception) {
                false
            }
        }

        fun dismissNotifications(appFilter: String?): Int {
            val svc = instance ?: return 0
            val filter = appFilter?.trim()?.lowercase()?.takeIf { it.isNotEmpty() }
            var count = 0
            return try {
                val active = svc.activeNotifications ?: return 0
                for (sbn in active) {
                    if (sbn.packageName == svc.applicationContext.packageName) continue
                    val notif = sbn.notification ?: continue
                    val isOngoing = (notif.flags and Notification.FLAG_ONGOING_EVENT) != 0
                    if (isOngoing || !sbn.isClearable) continue
                    if (filter != null) {
                        val label = svc.resolveAppLabel(sbn.packageName).lowercase()
                        val title = notif.extras?.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.lowercase().orEmpty()
                        if (!label.contains(filter) && !sbn.packageName.lowercase().contains(filter) && !title.contains(filter)) {
                            continue
                        }
                    }
                    try {
                        // Cleared, not read: whoever wrote still waits.
                        NotificationStore.markDismissed(sbn.key, false)
                        svc.cancelNotification(sbn.key)
                        count += 1
                    } catch (_: Exception) {
                    }
                }
                count
            } catch (_: Exception) {
                count
            }
        }

        private fun pickActiveController(context: Context): MediaController? {
            return try {
                val mgr = context.getSystemService(Context.MEDIA_SESSION_SERVICE) as? MediaSessionManager ?: return null
                val comp = ComponentName(context, AgentNotificationListenerService::class.java)
                val sessions = mgr.getActiveSessions(comp)
                sessions.firstOrNull { it.playbackState?.state == PlaybackState.STATE_PLAYING }
                    ?: sessions.firstOrNull()
            } catch (_: SecurityException) {
                null
            } catch (_: Exception) {
                null
            }
        }

        fun getNowPlaying(context: Context): WritableMap {
            val ctrl = pickActiveController(context)
            if (ctrl == null) {
                return Arguments.createMap().apply {
                    putBoolean("hasSession", false)
                    putBoolean("playing", false)
                }
            }
            val meta = ctrl.metadata
            val state = ctrl.playbackState
            val playing = state?.state == PlaybackState.STATE_PLAYING
            val title = meta?.getString(MediaMetadata.METADATA_KEY_TITLE)
                ?: meta?.getString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE)
                ?: ""
            val artist = meta?.getString(MediaMetadata.METADATA_KEY_ARTIST)
                ?: meta?.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST)
                ?: meta?.getString(MediaMetadata.METADATA_KEY_AUTHOR)
                ?: ""
            val album = meta?.getString(MediaMetadata.METADATA_KEY_ALBUM) ?: ""
            val durationMs = meta?.getLong(MediaMetadata.METADATA_KEY_DURATION) ?: 0L
            val positionMs = state?.position ?: 0L
            val pkg = ctrl.packageName.orEmpty()
            val appName = try {
                val pm = context.packageManager
                pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
            } catch (_: Exception) {
                pkg.substringAfterLast('.')
            }
            return Arguments.createMap().apply {
                putBoolean("hasSession", title.isNotBlank() || playing)
                putBoolean("playing", playing)
                putString("title", title)
                putString("artist", artist)
                putString("album", album)
                putString("packageName", pkg)
                putString("appName", appName)
                putDouble("positionMs", positionMs.coerceAtLeast(0L).toDouble())
                putDouble("durationMs", durationMs.coerceAtLeast(0L).toDouble())
            }
        }

        fun seekMedia(context: Context, offsetMs: Long): Boolean {
            val ctrl = pickActiveController(context) ?: return false
            val currentPos = ctrl.playbackState?.position ?: 0L
            val duration = ctrl.metadata?.getLong(MediaMetadata.METADATA_KEY_DURATION) ?: 0L
            var nextPos = (currentPos + offsetMs).coerceAtLeast(0L)
            if (duration > 0L) {
                nextPos = nextPos.coerceAtMost(duration)
            }
            return try {
                ctrl.transportControls.seekTo(nextPos)
                true
            } catch (_: Exception) {
                false
            }
        }
    }

    /** Locking and writing to the memory, off the main thread and in order. */
    private val worker = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())

    /** Messages already looked at: an alert comes again with every new message in the chat. */
    private val seen = object : LinkedHashMap<String, Boolean>() {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Boolean>?): Boolean = size > 3000
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        instance = this
        isConnected = true
        val ctx = applicationContext
        // What came while Android had this part of Dex asleep still counts as new.
        val until = getSharedPreferences("dex_listener", MODE_PRIVATE).getLong("until", Long.MAX_VALUE)
        worker.execute { NotificationStore.loadSwiped(ctx) }
        try {
            activeNotifications?.sortedBy { it.postTime }?.forEach { captureNotification(it, until) }
        } catch (_: Exception) {
            // Ignore initial seed errors
        }
        try {
            RulesEngine.start(ctx)
            ScreenshotReader.watch(ctx)
        } catch (_: Exception) {
        }
    }

    override fun onListenerDisconnected() {
        isConnected = false
        if (instance === this) instance = null
        super.onListenerDisconnected()
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn != null) {
            captureNotification(sbn, 0L)
        }
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification?, rankingMap: RankingMap?, reason: Int) {
        if (sbn == null) return
        // Opened (1), or taken away by the app itself (8, 9) because the chat was read or answered.
        // Anything else is a swipe or a clean-up: they still wait for an answer.
        val opened = reason == 1 || reason == 8 || reason == 9
        NotificationStore.markDismissed(sbn.key, opened)
        val ctx = applicationContext
        if (opened) RulesEngine.onSeen(ctx, sbn.key)
        if (ChatApps.has(sbn.packageName)) {
            worker.execute {
                NotificationStore.saveSwiped(ctx)
                DexWidget.refresh(ctx)
                DayModule.changed()
            }
        }
        val n = sbn.notification ?: return
        if (n.category == Notification.CATEGORY_ALARM && (n.fullScreenIntent != null || (n.flags and Notification.FLAG_ONGOING_EVENT) != 0)) {
            main.postDelayed({ if (!isSnoozed(sbn.packageName)) RulesEngine.onAlarmDone(ctx) }, 2500)
        }
    }

    /** The clock says so in an alert of its own. */
    private fun isSnoozed(pkg: String): Boolean = try {
        activeNotifications.orEmpty().any { a ->
            a.packageName == pkg && listOf(Notification.EXTRA_TITLE, Notification.EXTRA_TEXT).any {
                a.notification?.extras?.getCharSequence(it)?.contains("snooz", ignoreCase = true) == true
            }
        }
    } catch (_: Exception) {
        false
    }

    private class Line(val who: String, val text: String, val at: Long, val mine: Boolean)

    /** [until]: only messages newer than this count as new. */
    private fun captureNotification(sbn: StatusBarNotification, until: Long) {
        val ctx = applicationContext
        if (sbn.packageName == ctx.packageName) return
        // Nothing from before Dex was installed, not even an alert still on the screen.
        val since = ReadingSince.ms(ctx)
        if (sbn.postTime < since) return

        val notification = sbn.notification ?: return
        val extras = notification.extras ?: Bundle.EMPTY
        val chat = ChatApps.has(sbn.packageName)
        val sms = ChatApps.isSms(sbn.packageName) || sbn.packageName == Telephony.Sms.getDefaultSmsPackage(ctx)
        // "5 messages from 3 chats" on top of the chats themselves.
        if ((chat || sms) && (notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return

        val replyHandle = extractReplyHandle(notification)
        val isOngoing = (notification.flags and Notification.FLAG_ONGOING_EVENT) != 0
        if (isOngoing && replyHandle == null) return

        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val lines = messagesIn(extras).filter { it.at >= since }
        val group = extras.getBoolean(Notification.EXTRA_IS_GROUP_CONVERSATION, false)
        val conversation = extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)?.toString()?.trim().orEmpty()
        var text = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim().orEmpty()
        if (text.isEmpty()) {
            text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        }
        if (text.isEmpty()) {
            text = lines.takeLast(3).joinToString("\n") { if (it.who.isNotEmpty()) "${it.who}: ${it.text}" else it.text }
        }

        if (title.isEmpty() && text.isEmpty()) return

        val appName = resolveAppLabel(sbn.packageName)
        val answered = lines.lastOrNull()?.mine == true
        NotificationStore.upsert(
            CapturedNotification(
                key = sbn.key,
                packageName = sbn.packageName,
                appName = appName,
                title = title.ifEmpty { appName },
                text = text,
                timestamp = lines.lastOrNull()?.at ?: sbn.postTime,
                canReply = replyHandle != null,
                dismissed = false,
                isGroup = group,
                answered = answered,
                count = lines.takeLastWhile { !it.mine }.size.coerceAtLeast(1),
            ),
            replyHandle,
        )

        val name = conversation.ifEmpty { title }.replace(COUNT, "").trim()
        when {
            chat -> {
                if (answered) RulesEngine.onSeen(ctx, sbn.key)
                // An alert without messages in it ("Checking for new messages") is not one.
                val all = lines.ifEmpty { if (replyHandle == null || text.isEmpty()) emptyList() else listOf(Line("", text, whenOf(sbn), false)) }
                for (l in all) onMessage(sbn, appName, name, group, l, until)
                worker.execute {
                    DexWidget.refresh(ctx)
                    DayModule.changed()
                }
                if (ScamGuard.isQuiet(ctx, name)) hush(sbn)
            }
            sms -> {
                val l = lines.lastOrNull() ?: Line("", text, whenOf(sbn), false)
                if (!l.mine && isNew(sbn, name, l, until)) {
                    RulesEngine.onMessage(ctx, sbn.key, name, "", l.text, l.at)
                    RulesEngine.onPayment(ctx, name, l.text)
                    ScamGuard.onMessage(ctx, "SMS", name, l.text)
                    // The SMS itself is written a moment after its alert.
                    main.postDelayed({ DayModule.changed() }, 1500)
                }
                if (ScamGuard.isQuiet(ctx, name)) hush(sbn)
            }
        }
    }

    private fun whenOf(sbn: StatusBarNotification): Long = sbn.notification.`when`.takeIf { it in 1L..System.currentTimeMillis() } ?: sbn.postTime

    private fun ref(sbn: StatusBarNotification, chat: String, l: Line): String = "chat|${sbn.packageName}|$chat|${l.at}|${l.text}"

    private fun isNew(sbn: StatusBarNotification, chat: String, l: Line, until: Long): Boolean {
        if (seen.put(ref(sbn, chat, l), true) != null || l.at <= until) return false
        val p = getSharedPreferences("dex_listener", MODE_PRIVATE)
        val now = maxOf(l.at, p.getLong("until", 0L))
        p.edit().putLong("until", now).apply()
        return true
    }

    private fun onMessage(sbn: StatusBarNotification, app: String, chat: String, group: Boolean, l: Line, until: Long) {
        val ctx = applicationContext
        val fresh = isNew(sbn, chat, l, until)
        val who = l.who.ifEmpty { chat }
        val id = ref(sbn, chat, l)
        worker.execute { MemoryStore.add(ctx, MemoryStore.CHAT, app, if (l.mine) chat else who, l.text, l.at, l.mine, id, if (group) chat else "") }
        if (!fresh || l.mine) return
        RulesEngine.onMessage(ctx, sbn.key, who, if (group) chat else "", l.text, l.at)
        ScamGuard.onMessage(ctx, app, who, l.text)
    }

    /** "Stop their alerts" was chosen for them. */
    private fun hush(sbn: StatusBarNotification) {
        NotificationStore.markDismissed(sbn.key, true)
        try { cancelNotification(sbn.key) } catch (_: Exception) {}
    }

    /** The messages an alert carries, oldest first, each with who wrote it and when. */
    @Suppress("DEPRECATION")
    private fun messagesIn(extras: Bundle): List<Line> {
        val raw = extras.getParcelableArray(Notification.EXTRA_MESSAGES) ?: return emptyList()
        val self = extras.getCharSequence(Notification.EXTRA_SELF_DISPLAY_NAME)?.toString()?.trim().orEmpty()
        return raw.mapNotNull { parcel ->
            val m = parcel as? Bundle ?: return@mapNotNull null
            val body = m.getCharSequence("text")?.toString()?.trim().orEmpty()
            if (body.isEmpty()) return@mapNotNull null
            val person = if (Build.VERSION.SDK_INT >= 28) (m.getParcelable<Person>("sender_person"))?.name?.toString()?.trim().orEmpty() else ""
            val who = person.ifEmpty { m.getCharSequence("sender")?.toString()?.trim().orEmpty() }
            // No name on it: the user's own answer.
            val mine = who.isEmpty() || (self.isNotEmpty() && who == self && self.lowercase() in OWN)
            Line(if (mine) "" else who, body, m.getLong("time"), mine)
        }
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
