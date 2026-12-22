package com.mobileagent.agent

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import androidx.core.content.ContextCompat
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Reads the words in new screenshots, on the phone. Only pictures in a
 * Screenshots folder, only from the day Dex was installed on, and only the
 * words are kept, never the picture.
 */
object ScreenshotReader {
    private val worker = Executors.newSingleThreadExecutor()
    private val busy = AtomicBoolean(false)
    private var observer: ContentObserver? = null
    private val main = Handler(Looper.getMainLooper())

    fun allowed(ctx: Context): Boolean {
        val p = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_IMAGES else Manifest.permission.READ_EXTERNAL_STORAGE
        return ContextCompat.checkSelfPermission(ctx, p) == PackageManager.PERMISSION_GRANTED
    }

    /** New screenshots are read a moment after they are taken, while Dex is running. */
    fun watch(ctx: Context) {
        if (observer != null || !allowed(ctx)) return
        val app = ctx.applicationContext
        val scan = Runnable { scan(app, 4) {} }
        observer = object : ContentObserver(main) {
            override fun onChange(selfChange: Boolean, uri: Uri?) {
                main.removeCallbacks(scan)
                main.postDelayed(scan, 2500)
            }
        }.also { app.contentResolver.registerContentObserver(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, true, it) }
    }

    /** Reads up to [most] screenshots Dex has not read yet; [done] gets how many were added. */
    fun scan(ctx: Context, most: Int, done: (Int) -> Unit) {
        if (!allowed(ctx) || !MemoryStore.isOn(ctx, MemoryStore.SHOT) || !busy.compareAndSet(false, true)) {
            done(0)
            return
        }
        worker.execute {
            var added = 0
            try {
                val reader = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
                val prefs = ctx.getSharedPreferences("dex_memory", Context.MODE_PRIVATE)
                for ((uri, at) in fresh(ctx, most)) {
                    try {
                        val image = InputImage.fromFilePath(ctx, uri)
                        val read = Tasks.await(reader.process(image), 20, TimeUnit.SECONDS)
                        // Not the clock and the signs at the top of the screen.
                        val bar = if (image.height > image.width) image.width / 10 else 0
                        val text = read.textBlocks.flatMap { it.lines }.filter { (it.boundingBox?.bottom ?: Int.MAX_VALUE) > bar }.joinToString("\n") { it.text }.trim()
                        if (text.length >= 3 && MemoryStore.add(ctx, MemoryStore.SHOT, "Screenshot", "Screenshot", text, at, false, "shot|$uri", uri.toString())) added += 1
                    } catch (_: Exception) {
                        // An unreadable picture: go on with the next one.
                    }
                    prefs.edit().putLong("shots_until", at).apply()
                }
                reader.close()
            } catch (_: Exception) {
            } finally {
                busy.set(false)
                done(added)
            }
        }
    }

    /** Oldest unread first, so nothing in between is missed. */
    private fun fresh(ctx: Context, most: Int): List<Pair<Uri, Long>> {
        val until = maxOf(ctx.getSharedPreferences("dex_memory", Context.MODE_PRIVATE).getLong("shots_until", 0L), ReadingSince.ms(ctx))
        val path = if (Build.VERSION.SDK_INT >= 29) MediaStore.Images.Media.RELATIVE_PATH else MediaStore.Images.Media.DATA
        val out = mutableListOf<Pair<Uri, Long>>()
        ctx.contentResolver.query(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
            arrayOf(MediaStore.Images.Media._ID, MediaStore.Images.Media.DATE_ADDED),
            "${MediaStore.Images.Media.DATE_ADDED} > ? AND ($path LIKE ? OR ${MediaStore.Images.Media.DISPLAY_NAME} LIKE ?)",
            arrayOf((until / 1000).toString(), "%creenshot%", "creenshot%"),
            "${MediaStore.Images.Media.DATE_ADDED} ASC",
        )?.use { c ->
            while (c.moveToNext() && out.size < most) {
                val at = c.getLong(1) * 1000
                if (at > until) out.add(ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, c.getLong(0)) to at)
            }
        }
        return out
    }
}
