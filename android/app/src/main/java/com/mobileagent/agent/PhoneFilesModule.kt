package com.mobileagent.agent

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.Settings
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.ReadableMap
import java.io.File
import java.io.InputStream
import java.util.concurrent.Executors
import java.util.zip.ZipInputStream

/** A file on the phone: its name and where it is, never what is in it. */
data class PhoneFile(val name: String, val path: String, val size: Long, val modified: Long)

/** What is looked for: a name with one of the words, one of the types, in a span of time (0: any). */
data class FileWish(val words: List<String>, val exts: Set<String>, val since: Long = 0, val until: Long = 0) {
    fun fits(name: String, modified: Long): Boolean {
        if (name.startsWith(".")) return false
        if (exts.isNotEmpty() && name.substringAfterLast('.', "").lowercase() !in exts) return false
        if (since > 0 && modified < since) return false
        if (until > 0 && modified >= until) return false
        if (words.isEmpty()) return true
        val flat = PhoneFiles.flat(name)
        return words.any { it in flat }
    }
}

object PhoneFiles {
    /** "Pan-Card (1).PDF" → "pancard1pdf", so a name is found however it is split. */
    fun flat(name: String): String {
        // Thousands of names are looked at: only the few with accents need the slow way.
        val plain = if (name.all { it.code < 128 }) name else java.text.Normalizer.normalize(name, java.text.Normalizer.Form.NFD)
        return plain.lowercase().filter { it.isLetterOrDigit() }
    }

    /** The folders where papers end up. The phone's own list can miss some of these, so they are looked through too. */
    val PAPER_FOLDERS = listOf(
        "Download", "Documents", "Telegram", "Bluetooth",
        "Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Documents",
        "Android/media/com.whatsapp.w4b/WhatsApp Business/Media/WhatsApp Business Documents",
        "WhatsApp/Media/WhatsApp Documents",
        "WhatsApp Business/Media/WhatsApp Business Documents",
    )

    /** Files under a folder that fit, without going too deep or taking too long. */
    fun walk(root: File, wish: FileWish, until: Long, into: MutableMap<String, PhoneFile>, depth: Int = 0) {
        if (depth > 5 || System.currentTimeMillis() > until) return
        val inside = root.listFiles() ?: return
        for (f in inside) {
            if (f.name.startsWith(".")) continue
            if (f.isDirectory) walk(f, wish, until, into, depth + 1)
            else if (f.path !in into && wish.fits(f.name, f.lastModified())) into[f.path] = PhoneFile(f.name, f.path, f.length(), f.lastModified())
        }
    }

    /** True for a file in the phone's shared storage; never the app's own files, or another app's. */
    fun isShared(path: String): Boolean =
        Regex("^/storage/(?:emulated/\\d+|[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4})/.+").matches(path) &&
            !Regex("^/storage/[^/]+/(?:\\d+/)?Android/(?:data|obb)/", RegexOption.IGNORE_CASE).containsMatchIn(path)

    private const val MOST_TEXT = 4_000_000

    /** The words of a Word file: the paragraphs of its main part, as plain text. Null when it isn't one. */
    fun docxText(input: InputStream): String? {
        ZipInputStream(input).use { zip ->
            while (true) {
                val entry = zip.nextEntry ?: return null
                if (entry.name != "word/document.xml") continue
                // Read up to a limit: a small file can unpack to a huge one.
                val out = java.io.ByteArrayOutputStream()
                val buf = ByteArray(16 * 1024)
                while (out.size() < MOST_TEXT) {
                    val n = zip.read(buf)
                    if (n < 0) break
                    out.write(buf, 0, n)
                }
                return out.toString("UTF-8")
                    .replace(Regex("<w:(?:tab|ptab)\\b[^>]*/>"), "\t")
                    .replace(Regex("<w:(?:br|cr)\\b[^>]*/>|</w:p>"), "\n")
                    .replace(Regex("<[^>]*>?"), "")
                    .replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&")
                    .replace(Regex("\n{3,}"), "\n\n")
                    .trim()
            }
        }
    }

    /** Whether the user lets Dex see the files on the phone. */
    fun allowed(context: Context): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) Environment.isExternalStorageManager()
        else context.checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
}

/**
 * Finds files by name, and opens, shares or reads the one the user taps.
 * Nothing here changes, moves or deletes a file.
 */
class PhoneFilesModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), ActivityEventListener {

    companion object {
        private const val REQ_ACCESS = 7206
        private const val WALK_MS = 2500L
        private const val MOST_BYTES = 80L * 1024 * 1024
        private val READABLE = setOf("txt", "md", "csv", "json", "html", "htm", "xml", "log")
    }

    private val executor = Executors.newSingleThreadExecutor()
    private var asking: Promise? = null

    init {
        reactContext.addActivityEventListener(this)
    }

    override fun getName(): String = "PhoneFiles"

    @ReactMethod
    fun allowed(promise: Promise) {
        promise.resolve(PhoneFiles.allowed(reactApplicationContext))
    }

    /** Opens Android's "All files access" page; answers when the user comes back. */
    @ReactMethod
    fun askAccess(promise: Promise) {
        val activity = reactApplicationContext.currentActivity
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || activity == null) {
            promise.resolve(PhoneFiles.allowed(reactApplicationContext))
            return
        }
        asking?.resolve(false)
        asking = promise
        val pages = listOf(
            Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:${reactApplicationContext.packageName}")),
            Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION),
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${reactApplicationContext.packageName}")),
        )
        for (page in pages) {
            try {
                activity.startActivityForResult(page, REQ_ACCESS)
                return
            } catch (_: Exception) {
                // Not every phone has every page.
            }
        }
        asking = null
        promise.reject("NO_PAGE", "Turn on All files access for Dex in the phone’s settings.")
    }

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != REQ_ACCESS) return
        asking?.resolve(PhoneFiles.allowed(reactApplicationContext))
        asking = null
    }

    override fun onNewIntent(intent: Intent) {}

    private fun strings(list: ReadableArray?): List<String> =
        if (list == null) emptyList() else (0 until list.size()).mapNotNull { list.getString(it) }

    private fun number(map: ReadableMap, key: String): Long = if (map.hasKey(key) && !map.isNull(key)) map.getDouble(key).toLong() else 0L

    @ReactMethod
    fun find(query: ReadableMap, promise: Promise) {
        executor.execute {
            try {
                if (!PhoneFiles.allowed(reactApplicationContext)) {
                    promise.reject("NO_ACCESS", "Needs permission: All files access")
                    return@execute
                }
                val wish = FileWish(
                    strings(query.getArray("words")).map { PhoneFiles.flat(it) }.filter { it.isNotEmpty() },
                    strings(query.getArray("exts")).map { it.lowercase() }.toSet(),
                    number(query, "since"),
                    number(query, "until"),
                )
                val limit = number(query, "limit").toInt().coerceIn(1, 5000)
                val found = LinkedHashMap<String, PhoneFile>()
                fromIndex(wish, limit, found)
                val until = System.currentTimeMillis() + WALK_MS
                @Suppress("DEPRECATION")
                val root = Environment.getExternalStorageDirectory()
                for (folder in PhoneFiles.PAPER_FOLDERS) PhoneFiles.walk(File(root, folder), wish, until, found)
                val out = Arguments.createArray()
                found.values.sortedByDescending { it.modified }.take(limit).forEach { f ->
                    out.pushMap(Arguments.createMap().apply {
                        putString("name", f.name)
                        putString("path", f.path)
                        putDouble("size", f.size.toDouble())
                        putDouble("modified", f.modified.toDouble())
                    })
                }
                promise.resolve(out)
            } catch (e: Exception) {
                promise.reject("FIND_ERROR", e.message ?: "Couldn’t look through the files", e)
            }
        }
    }

    /** The phone's own list of files, which covers every shared folder at once. */
    private fun fromIndex(wish: FileWish, limit: Int, into: MutableMap<String, PhoneFile>) {
        @Suppress("DEPRECATION")
        val pathColumn = MediaStore.MediaColumns.DATA
        val nameColumn = MediaStore.MediaColumns.DISPLAY_NAME
        val types = wish.exts.joinToString(" OR ") { "$nameColumn LIKE ?" }
        reactApplicationContext.contentResolver.query(
            MediaStore.Files.getContentUri("external"),
            arrayOf(pathColumn, nameColumn, MediaStore.MediaColumns.DATE_MODIFIED),
            types.ifEmpty { null },
            if (types.isEmpty()) null else wish.exts.map { "%.$it" }.toTypedArray(),
            "${MediaStore.MediaColumns.DATE_MODIFIED} DESC",
        )?.use { c ->
            while (c.moveToNext() && into.size < limit) {
                val path = c.getString(0) ?: continue
                val name = c.getString(1) ?: path.substringAfterLast('/')
                if (!wish.fits(name, c.getLong(2) * 1000) || !PhoneFiles.isShared(path) || path.contains("/.")) continue
                // The list can lag behind: only what is still there.
                val file = File(path)
                if (!file.isFile) continue
                into[path] = PhoneFile(name, path, file.length(), file.lastModified())
            }
        }
    }

    /** The file the user tapped, checked again: still there, and in shared storage. */
    private fun tapped(path: String): File {
        if (!PhoneFiles.allowed(reactApplicationContext)) throw IllegalStateException("Turn on All files access for Dex first.")
        val file = File(path).canonicalFile
        if (!PhoneFiles.isShared(file.path)) throw IllegalStateException("Dex can’t open files in that folder.")
        if (!file.isFile) throw IllegalStateException("That file isn’t there any more. It was moved or deleted.")
        return file
    }

    private fun mimeOf(file: File): String =
        MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase()) ?: "application/octet-stream"

    /** An address other apps can read this one file from. */
    private fun uriOf(file: File): Uri = try {
        FileProvider.getUriForFile(reactApplicationContext, "${reactApplicationContext.packageName}.fileprovider", file)
    } catch (_: IllegalArgumentException) {
        // On a memory card: by its number in the phone's list.
        @Suppress("DEPRECATION")
        val column = MediaStore.MediaColumns.DATA
        val list = MediaStore.Files.getContentUri("external")
        reactApplicationContext.contentResolver.query(list, arrayOf(MediaStore.MediaColumns._ID), "$column = ?", arrayOf(file.path), null)?.use { c ->
            if (c.moveToFirst()) Uri.withAppendedPath(list, c.getLong(0).toString()) else null
        } ?: throw IllegalStateException("Dex can’t open files in that folder.")
    }

    private fun start(intent: Intent) {
        val activity = reactApplicationContext.currentActivity
        if (activity != null) activity.startActivity(intent)
        else reactApplicationContext.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    @ReactMethod
    fun open(path: String, promise: Promise) {
        executor.execute {
            try {
                val file = tapped(path)
                start(
                    Intent(Intent.ACTION_VIEW)
                        .setDataAndType(uriOf(file), mimeOf(file))
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),
                )
                promise.resolve(true)
            } catch (_: android.content.ActivityNotFoundException) {
                promise.reject("NO_APP", "No app on this phone opens .${path.substringAfterLast('.')} files.")
            } catch (e: Exception) {
                promise.reject("OPEN_ERROR", e.message ?: "Couldn’t open that file", e)
            }
        }
    }

    @ReactMethod
    fun share(path: String, promise: Promise) {
        executor.execute {
            try {
                val file = tapped(path)
                val uri = uriOf(file)
                val send = Intent(Intent.ACTION_SEND).apply {
                    type = mimeOf(file)
                    putExtra(Intent.EXTRA_STREAM, uri)
                    clipData = ClipData.newRawUri(file.name, uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                val chooser = Intent.createChooser(send, file.name).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                // Dex takes shared files too, but it already has this one.
                val own = reactApplicationContext.packageManager.queryIntentActivities(send, 0)
                    .filter { it.activityInfo.packageName == reactApplicationContext.packageName }
                    .map { ComponentName(it.activityInfo.packageName, it.activityInfo.name) }
                if (own.isNotEmpty()) chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, own.toTypedArray())
                start(chooser)
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("SHARE_ERROR", e.message ?: "Couldn’t share that file", e)
            }
        }
    }

    /** A copy in the app's own files, for a question about it. Read on the phone, like any attached file. */
    @ReactMethod
    fun attach(path: String, promise: Promise) {
        executor.execute {
            try {
                val file = tapped(path)
                if (file.length() > MOST_BYTES) throw IllegalStateException("That file is too big for Dex to read.")
                val ext = file.extension.lowercase()
                val mime = mimeOf(file)
                val result = when {
                    ext == "pdf" || mime.startsWith("image/") || ext in READABLE ->
                        FilesModule.importSharedStream(reactApplicationContext, Uri.fromFile(file), mime)
                    ext == "docx" -> file.inputStream().use { PhoneFiles.docxText(it) }?.let { text ->
                        val copy = File(File(reactApplicationContext.filesDir, "attachments").apply { mkdirs() }, "doc_${System.currentTimeMillis()}.txt")
                        copy.writeText(text)
                        android.os.Bundle().apply {
                            putString("kind", "text")
                            putString("path", copy.absolutePath)
                            putDouble("bytes", copy.length().toDouble())
                        }
                    }
                    else -> throw IllegalStateException("Dex can’t read .$ext files yet.")
                } ?: throw IllegalStateException("Dex couldn’t read that file.")
                result.putString("name", file.name)
                promise.resolve(Arguments.fromBundle(result))
            } catch (e: Exception) {
                promise.reject("ATTACH_ERROR", e.message ?: "Couldn’t read that file", e)
            }
        }
    }
}
