package com.mobileagent.agent

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.mobileagent.R
import java.util.Locale

/** The morning and evening note: the day in one sentence, with Listen and Open. */
object DayNotes {
    private const val CHANNEL = "dex_day"
    private const val NOTE_ID = 0x0da7
    const val ACTION_LISTEN = "com.mobileagent.DAY_LISTEN"

    private var tts: TextToSpeech? = null
    @Volatile private var talking = false

    fun setVoice(ctx: Context, name: String?, rate: Float) {
        ctx.getSharedPreferences("dex_day", Context.MODE_PRIVATE).edit().putString("voice", name).putFloat("rate", rate).apply()
    }

    fun post(ctx: Context, title: String, text: String, spoken: String) {
        if (Build.VERSION.SDK_INT >= 26) {
            val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (nm.getNotificationChannel(CHANNEL) == null) {
                nm.createNotificationChannel(NotificationChannel(CHANNEL, "Morning and evening", NotificationManager.IMPORTANCE_DEFAULT).apply { description = "Your day in one sentence" })
            }
        }
        MemoryStore.saveNote(ctx, "spoken", spoken)
        val open = RulesEngine.page(ctx, NOTE_ID, "today")
        val listen = PendingIntent.getBroadcast(ctx, NOTE_ID + 1, Intent(ctx, DayNoteReceiver::class.java).setAction(ACTION_LISTEN), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_qs_dex)
            .setColor(0xFF0B7D70.toInt())
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            // Names and bills stay hidden on a locked screen, if the phone hides them.
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setAutoCancel(true)
            // Alone: Android folds an app's alerts into one, and hides their buttons.
            .setGroup("note")
            .setContentIntent(open)
            .addAction(0, "Listen", listen)
            .addAction(0, "Open", open)
            .build()
        try {
            NotificationManagerCompat.from(ctx).notify(NOTE_ID, n)
        } catch (_: SecurityException) {
        }
    }

    /** Listen, and a second tap stops it. */
    fun toggle(ctx: Context) {
        if (talking) stop() else speakLast(ctx)
    }

    fun speakLast(ctx: Context) {
        MemoryStore.readNote(ctx, "spoken")?.let { speak(ctx, it) }
    }

    fun stop() {
        talking = false
        try { tts?.stop(); tts?.shutdown() } catch (_: Exception) {}
        tts = null
    }

    fun speak(ctx: Context, text: String) {
        if (text.isBlank()) return
        stop()
        talking = true
        val app = ctx.applicationContext
        val prefs = app.getSharedPreferences("dex_day", Context.MODE_PRIVATE)
        tts = TextToSpeech(app) { status ->
            val t = tts
            if (status != TextToSpeech.SUCCESS || t == null) {
                stop()
                return@TextToSpeech
            }
            val wanted = prefs.getString("voice", null)
            val voice = try { t.voices?.firstOrNull { it.name == wanted } } catch (_: Exception) { null }
            if (voice != null) t.voice = voice else t.language = Locale("en", "IN")
            t.setSpeechRate(prefs.getFloat("rate", 1f).coerceIn(0.5f, 2f))
            t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(id: String?) = Unit
                override fun onDone(id: String?) { if (id == "last") stop() }
                @Deprecated("Deprecated in Java")
                override fun onError(id: String?) = stop()
            })
            // Long texts are said in pieces: some voices refuse one long one.
            val parts = text.split(Regex("(?<=[.?!…])\\s+")).filter { it.isNotBlank() }
            parts.forEachIndexed { i, p -> t.speak(p.take(3500), TextToSpeech.QUEUE_ADD, null, if (i == parts.lastIndex) "last" else "p$i") }
        }
    }
}

class DayNoteReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == DayNotes.ACTION_LISTEN) DayNotes.toggle(context.applicationContext)
    }
}
