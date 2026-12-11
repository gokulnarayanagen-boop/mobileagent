package com.mobileagent.agent

import android.app.Notification
import android.app.RemoteInput
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap

class AgentNotificationListenerService : NotificationListenerService() {

    companion object {
        @Volatile
        var isConnected: Boolean = false
            private set

        @Volatile
        var instance: AgentNotificationListenerService? = null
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
                        svc.cancelNotification(sbn.key)
                        NotificationStore.markDismissed(sbn.key)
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

    override fun onListenerConnected() {
        super.onListenerConnected()
        instance = this
        isConnected = true
        try {
            activeNotifications?.forEach { sbn -> captureNotification(sbn) }
        } catch (_: Exception) {
            // Ignore initial seed errors
        }
    }

    override fun onListenerDisconnected() {
        isConnected = false
        if (instance === this) instance = null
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
