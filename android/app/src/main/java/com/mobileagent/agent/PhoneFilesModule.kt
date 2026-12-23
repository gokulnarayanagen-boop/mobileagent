package com.mobileagent.agent

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.Settings
import android.webkit.MimeTypeMap
import androidx.annotation.RequiresApi
import androidx.core.content.FileProvider
import androidx.exifinterface.media.ExifInterface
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

/** A photo or screenshot: where it is and when it was taken, or saved when that isn't known. */
data class PhonePhoto(val name: String, val path: String, val size: Long, val at: Long, val width: Int, val height: Int)

/** Which pictures are asked for: by date and by the folder they are in, never by what is in them. */
data class PhotoWish(val album: String, val since: Long = 0, val until: Long = 0) {
    fun fits(path: String, folder: String, at: Long): Boolean {
        if (since > 0 && at < since) return false
        if (until > 0 && at >= until) return false
        if (!PhoneFiles.isShared(path) || path.contains("/.")) return false
        val shot = path.contains("/screenshots/", true) || path.substringAfterLast('/').startsWith("screenshot", true)
        return when (album) {
            "" -> !shot
            "screenshots" -> shot
            "camera" -> path.contains("/DCIM/", true) && !shot
            "whatsapp" -> path.contains("/WhatsApp", true)
            "telegram" -> path.contains("/Telegram", true)
            "downloads" -> path.contains("/Download/", true)
            // A folder the user named: "Goa", "Instagram".
            else -> named(folder)
        }
    }

    /** "goa" is in "Goa Trip" and "MyGoaTrip"; "cat" is not in "Education". */
    private fun named(folder: String): Boolean {
        val name = PhoneFiles.flat(album)
        return name.isNotEmpty() && folder.indices.any { i ->
            folder[i].isLetterOrDigit() &&
                (i == 0 || !folder[i - 1].isLetterOrDigit() || (folder[i].isUpperCase() && !folder[i - 1].isUpperCase()) || folder[i].isDigit() != folder[i - 1].isDigit()) &&
                PhoneFiles.flat(folder.substring(i)).startsWith(name)
        }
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

    /** Dex's own copies: what the user attached to a chat, and pictures fetched to share. */
    private fun isOwnCopy(context: Context, file: File): Boolean =
        listOf(File(context.filesDir, "attachments"), File(context.cacheDir, "pictures"))
            .any { file.path.startsWith("${it.canonicalPath}/") }

    /** The file the user tapped, checked again: still there, and in shared storage or one of Dex's own copies. */
    fun tapped(context: Context, path: String): File {
        val own = File(path.removePrefix("file://")).canonicalFile
        if (isOwnCopy(context, own)) return own.takeIf { it.isFile } ?: throw IllegalStateException("That picture isn’t there any more.")
        if (!allowed(context)) throw IllegalStateException("Turn on All files access for Dex first.")
        val file = File(path).canonicalFile
        if (!isShared(file.path)) throw IllegalStateException("Dex can’t open files in that folder.")
        if (!file.isFile) throw IllegalStateException("That file isn’t there any more. It was moved or deleted.")
        return file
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
        private const val MOST_KEPT = 400
        private const val MOST_PICTURE = 25L * 1024 * 1024
        private val READABLE = setOf("txt", "md", "csv", "json", "html", "htm", "xml", "log")
    }

    private val executor = Executors.newSingleThreadExecutor()
    private val drawing = Executors.newFixedThreadPool(3)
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

    /** The newest photos of a time or a folder, and how many there are. Only the phone's own list is read here, no photo is opened. */
    @ReactMethod
    fun photos(query: ReadableMap, promise: Promise) {
        executor.execute {
            try {
                if (!PhoneFiles.allowed(reactApplicationContext)) {
                    promise.reject("NO_ACCESS", "Needs permission: All files access")
                    return@execute
                }
                val wish = PhotoWish(query.getString("album").orEmpty(), number(query, "since"), number(query, "until"))
                val limit = number(query, "limit").toInt().coerceIn(1, 300)
                val found = ArrayList<PhonePhoto>()
                @Suppress("DEPRECATION")
                val columns = arrayOf(
                    MediaStore.Images.Media.DATA, MediaStore.Images.Media.DISPLAY_NAME, MediaStore.Images.Media.SIZE,
                    MediaStore.Images.Media.DATE_TAKEN, MediaStore.Images.Media.DATE_MODIFIED, MediaStore.Images.Media.BUCKET_DISPLAY_NAME,
                    MediaStore.Images.Media.WIDTH, MediaStore.Images.Media.HEIGHT, MediaStore.Images.Media.ORIENTATION,
                )
                reactApplicationContext.contentResolver.query(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, columns, null, null, null)?.use { c ->
                    while (c.moveToNext()) {
                        val path = c.getString(0) ?: continue
                        // Pictures from chats and the web carry no date taken.
                        val at = c.getLong(3).takeIf { it > 0 } ?: (c.getLong(4) * 1000)
                        if (!wish.fits(path, c.getString(5).orEmpty(), at)) continue
                        val turned = c.getInt(8) % 180 != 0
                        found.add(
                            PhonePhoto(
                                c.getString(1) ?: path.substringAfterLast('/'), path, c.getLong(2), at,
                                c.getInt(if (turned) 7 else 6), c.getInt(if (turned) 6 else 7),
                            ),
                        )
                    }
                }
                val list = Arguments.createArray()
                // The list can lag behind: only what is still there.
                found.sortedByDescending { it.at }.asSequence().filter { File(it.path).isFile }.take(limit).forEach { f ->
                    list.pushMap(Arguments.createMap().apply {
                        putString("name", f.name)
                        putString("path", f.path)
                        putDouble("size", f.size.toDouble())
                        putDouble("at", f.at.toDouble())
                        putInt("width", f.width)
                        putInt("height", f.height)
                    })
                }
                // Counted first: the list is empty once it has been put in the answer.
                val total = if (list.size() < limit) list.size() else found.size
                promise.resolve(Arguments.createMap().apply {
                    putArray("photos", list)
                    putInt("total", total)
                })
            } catch (e: Exception) {
                promise.reject("PHOTOS_ERROR", e.message ?: "Couldn’t look for photos", e)
            }
        }
    }

    /** Read at about the size needed (50 megapixels would not fit in memory whole) and turned the right way up. */
    @RequiresApi(Build.VERSION_CODES.P)
    private fun decode(file: File, side: Int): Bitmap =
        ImageDecoder.decodeBitmap(ImageDecoder.createSource(file)) { decoder, info, _ ->
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            val scale = side.toFloat() / maxOf(info.size.width, info.size.height)
            if (scale < 1f) decoder.setTargetSize((info.size.width * scale).toInt().coerceAtLeast(1), (info.size.height * scale).toInt().coerceAtLeast(1))
        }

    private fun decodeOld(file: File, side: Int): Bitmap {
        val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.path, size)
        var sample = 1
        while (maxOf(size.outWidth, size.outHeight) / (sample * 2) >= side) sample *= 2
        val read = BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample })
            ?: throw IllegalStateException("That picture couldn’t be opened.")
        val turn = try {
            ExifInterface(file.path).rotationDegrees.toFloat()
        } catch (_: Exception) {
            0f
        }
        val scale = (side.toFloat() / maxOf(read.width, read.height)).coerceAtMost(1f)
        return if (turn == 0f && scale == 1f) read
        else Bitmap.createBitmap(read, 0, 0, read.width, read.height, Matrix().apply { postScale(scale, scale); postRotate(turn) }, true)
    }

    /** A picture made small enough to show, the right way up: at most `side` long. Kept in the app's cache. */
    private fun smaller(file: File, side: Int): File {
        val dir = File(reactApplicationContext.cacheDir, "previews").apply { mkdirs() }
        val out = File(dir, "${Integer.toHexString(file.path.hashCode())}_${file.lastModified()}_${file.length()}_$side.jpg")
        if (out.isFile && out.length() > 0) {
            out.setLastModified(System.currentTimeMillis())
            return out
        }
        val drawn = (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) decode(file, side) else decodeOld(file, side))
        // Written whole before it gets its name, so a half-written one is never shown.
        val part = File(dir, "${out.name}.${Thread.currentThread().id}")
        part.outputStream().use {
            // Stickers and logos can be see-through: on white, not black.
            val solid = if (!drawn.hasAlpha()) drawn else Bitmap.createBitmap(drawn.width, drawn.height, Bitmap.Config.ARGB_8888).also { b ->
                android.graphics.Canvas(b).apply { drawColor(android.graphics.Color.WHITE); drawBitmap(drawn, 0f, 0f, null) }
            }
            solid.compress(Bitmap.CompressFormat.JPEG, 86, it)
        }
        part.renameTo(out)
        val kept = dir.listFiles().orEmpty()
        if (kept.size > MOST_KEPT) kept.sortedBy { it.lastModified() }.take(kept.size - MOST_KEPT / 2).forEach { it.delete() }
        return out
    }

    @ReactMethod
    fun preview(path: String, side: Int, promise: Promise) {
        drawing.execute {
            try {
                promise.resolve("file://${smaller(tapped(path), side.coerceIn(64, 2600)).path}")
            } catch (e: OutOfMemoryError) {
                promise.reject("TOO_BIG", "That picture is too big to show.")
            } catch (e: IllegalStateException) {
                promise.reject("PREVIEW_ERROR", e.message, e)
            } catch (e: Exception) {
                promise.reject("PREVIEW_ERROR", "That picture couldn’t be opened.", e)
            }
        }
    }

    /** A picture from the web that the user is looking at, saved in the app's cache to share it or ask about it. */
    @ReactMethod
    fun fetchPicture(url: String, promise: Promise) {
        drawing.execute {
            try {
                if (!url.startsWith("https://")) throw IllegalStateException("That picture can’t be fetched.")
                val ask = okhttp3.Request.Builder().url(url).header("User-Agent", PrivateHttp.USER_AGENT).build()
                PrivateHttp.client.newCall(ask).execute().use { reply ->
                    val body = reply.body
                    val type = reply.header("Content-Type").orEmpty().substringBefore(';').trim().lowercase()
                    val ext = mapOf("image/jpeg" to "jpg", "image/png" to "png", "image/webp" to "webp", "image/gif" to "gif")[type]
                    if (!reply.isSuccessful || body == null || ext == null) throw IllegalStateException("That picture couldn’t be fetched.")
                    val dir = File(reactApplicationContext.cacheDir, "pictures").apply { mkdirs() }
                    dir.listFiles().orEmpty().filter { System.currentTimeMillis() - it.lastModified() > 86_400_000L }.forEach { it.delete() }
                    val out = File(dir, "picture_${Integer.toHexString(url.hashCode())}.$ext")
                    out.outputStream().use { to ->
                        val from = body.byteStream()
                        val buf = ByteArray(32 * 1024)
                        var total = 0L
                        while (true) {
                            val n = from.read(buf)
                            if (n < 0) break
                            total += n
                            if (total > MOST_PICTURE) throw IllegalStateException("That picture is too big.")
                            to.write(buf, 0, n)
                        }
                    }
                    promise.resolve(out.path)
                }
            } catch (e: java.io.IOException) {
                promise.reject("NO_INTERNET", "The picture couldn’t be fetched. Check the internet.", e)
            } catch (e: Exception) {
                promise.reject("FETCH_ERROR", e.message ?: "That picture couldn’t be fetched.", e)
            }
        }
    }

    private fun tapped(path: String): File = PhoneFiles.tapped(reactApplicationContext, path)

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
                start(withoutDex(send, file.name))
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("SHARE_ERROR", e.message ?: "Couldn’t share that file", e)
            }
        }
    }

    /**
     * Opens another app with these files ready to send, in the right chat where the app can do that.
     * It never sends: the user looks at the file and the name there, and taps Send.
     */
    @ReactMethod
    fun sendTo(paths: ReadableArray, to: ReadableMap, promise: Promise) {
        executor.execute {
            try {
                val files = (0 until paths.size()).mapNotNull { paths.getString(it) }.map { tapped(it) }
                if (files.isEmpty()) throw IllegalStateException("There is no file to send.")
                val uris = ArrayList(files.map { uriOf(it) })
                val types = files.map { mimeOf(it) }.toSet()
                fun ready() = Intent(if (uris.size > 1) Intent.ACTION_SEND_MULTIPLE else Intent.ACTION_SEND).apply {
                    type = types.singleOrNull() ?: if (types.all { it.startsWith("image/") }) "image/*" else "*/*"
                    if (uris.size > 1) putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris) else putExtra(Intent.EXTRA_STREAM, uris[0])
                    clipData = ClipData.newRawUri(files[0].name, uris[0]).apply { uris.drop(1).forEach { addItem(ClipData.Item(it)) } }
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                val app = to.getString("app").orEmpty()
                val digits = worldDigits(reactApplicationContext, to.getString("number").orEmpty())
                val email = to.getString("email").orEmpty()
                val (label, packages) = when (app) {
                    "WhatsApp" -> "WhatsApp" to listOf("com.whatsapp", "com.whatsapp.w4b")
                    "Telegram" -> "Telegram" to listOf("org.telegram.messenger", "org.telegram.messenger.web", "org.thunderdog.challegram")
                    "Email" -> "Gmail" to listOf("com.google.android.gm")
                    else -> "" to emptyList()
                }
                for (pkg in packages) {
                    try {
                        start(ready().apply {
                            setPackage(pkg)
                            // The chat itself, when WhatsApp knows the number; otherwise it asks who.
                            if (app == "WhatsApp" && digits.length >= 8) putExtra("jid", "$digits@s.whatsapp.net")
                            if (app == "Email") {
                                if (email.isNotEmpty()) putExtra(Intent.EXTRA_EMAIL, arrayOf(email))
                                putExtra(Intent.EXTRA_SUBJECT, files[0].nameWithoutExtension.replace('_', ' '))
                            }
                        })
                        promise.resolve(Arguments.createMap().apply { putString("app", label) })
                        return@execute
                    } catch (_: android.content.ActivityNotFoundException) {
                    }
                }
                if (app == "WhatsApp" || app == "Telegram") throw IllegalStateException("$app isn’t installed on this phone. Pick another app on the card.")
                val any = ready().apply { if (email.isNotEmpty()) putExtra(Intent.EXTRA_EMAIL, arrayOf(email)) }
                start(withoutDex(any, files[0].name))
                promise.resolve(Arguments.createMap().apply { putString("app", "The share menu") })
            } catch (e: Exception) {
                promise.reject("SEND_ERROR", e.message ?: "Couldn’t hand over that file", e)
            }
        }
    }

    /** Android's share menu. Dex takes shared files too, but it already has this one. */
    private fun withoutDex(send: Intent, title: String): Intent {
        val chooser = Intent.createChooser(send, title).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        val own = reactApplicationContext.packageManager.queryIntentActivities(send, 0)
            .filter { it.activityInfo.packageName == reactApplicationContext.packageName }
            .map { ComponentName(it.activityInfo.packageName, it.activityInfo.name) }
        if (own.isNotEmpty()) chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, own.toTypedArray())
        return chooser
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
