package com.mobileagent.agent

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.mobileagent.MainActivity
import com.mobileagent.R
import org.json.JSONObject

/**
 * Runs a scheduled task ("every morning at 8, brief me") when its alarm rings,
 * even if the app is closed: starts the JS agent headless, which posts the
 * answer as a notification and saves it as a chat.
 */
class ScheduledTaskService : HeadlessJsTaskService() {

    companion object {
        const val TASK_NAME = "MobileAgentScheduledTask"
        const val CHANNEL_ID = "mobileagent_tasks"
        private const val WORKING_ID = 0x5c7a

        fun ensureChannel(ctx: Context) {
            if (Build.VERSION.SDK_INT >= 26) {
                val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                    val ch = NotificationChannel(CHANNEL_ID, "Scheduled tasks", NotificationManager.IMPORTANCE_DEFAULT)
                    ch.description = "Answers from tasks you scheduled in Dex"
                    nm.createNotificationChannel(ch)
                }
            }
        }

        /** False when Android didn't allow it (e.g. no exact-alarm access). */
        fun start(ctx: Context, item: JSONObject): Boolean {
            val intent = Intent(ctx, ScheduledTaskService::class.java).apply {
                putExtra("id", item.optString("id"))
                putExtra("title", item.optString("title"))
                putExtra("prompt", item.optString("prompt"))
                putExtra("firedAt", System.currentTimeMillis().toDouble())
            }
            return try {
                ContextCompat.startForegroundService(ctx, intent)
                true
            } catch (_: Exception) {
                false
            }
        }

        /** Fallback when the task couldn't run in the background: tap to run it. */
        fun notifyTapToRun(ctx: Context, item: JSONObject) {
            ensureChannel(ctx)
            val id = item.optString("id")
            val open = PendingIntent.getActivity(
                ctx,
                ReminderScheduler.requestCode(id) + 5,
                Intent(ctx, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                    putExtra(LaunchIntents.EXTRA_PROMPT, item.optString("prompt"))
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            val n = NotificationCompat.Builder(ctx, CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(item.optString("title", "Scheduled task"))
                .setContentText("Tap to run it now")
                .setAutoCancel(true)
                .setContentIntent(open)
                .build()
            try {
                NotificationManagerCompat.from(ctx).notify(ReminderScheduler.requestCode(id), n)
            } catch (_: SecurityException) {
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ensureChannel(this)
        val title = intent?.getStringExtra("title") ?: "Scheduled task"
        val working = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("Working on: $title")
            .setContentText("Dex is running your scheduled task")
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(true)
            .setSilent(true)
            .build()
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(WORKING_ID, working, ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE)
            } else {
                startForeground(WORKING_ID, working)
            }
        } catch (_: Exception) {
            stopSelf()
            return Service.START_NOT_STICKY
        }
        super.onStartCommand(intent, flags, startId)
        // Never re-run a task after the process was killed: it could repeat a message.
        return Service.START_NOT_STICKY
    }

    override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? {
        val extras = intent?.extras ?: return null
        return HeadlessJsTaskConfig(TASK_NAME, Arguments.fromBundle(extras), 150_000L, true)
    }

    // Short services get about 3 minutes; Android calls this when time is up.
    override fun onTimeout(startId: Int) {
        stopSelf()
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        stopSelf()
    }

    override fun onDestroy() {
        if (Build.VERSION.SDK_INT >= 24) {
            stopForeground(Service.STOP_FOREGROUND_REMOVE)
        }
        super.onDestroy()
    }
}

/**
 * React Native (JS) looks for a module of this name to say that a task is done.
 * Its new architecture leaves the module out, so the service above never heard
 * and kept the phone awake until the time limit.
 */
class TaskDoneModule(ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
    override fun getName() = "HeadlessJsTaskSupport"

    @ReactMethod
    fun notifyTaskFinished(taskId: Double) =
        HeadlessJsTaskContext.getInstance(reactApplicationContext).finishTask(taskId.toInt())
}
