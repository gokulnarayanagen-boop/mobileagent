package com.mobileagent.agent

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import android.provider.OpenableColumns
import androidx.core.content.FileProvider
import androidx.exifinterface.media.ExifInterface
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.WritableMap
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.Executors

/**
 * Files for the chat: backups (save / open a document), photos and camera,
 * documents, and reading text in images and PDFs with on-device ML Kit.
 * Attachments are copied into the app's own files so chats keep them.
 */
class FilesModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), ActivityEventListener {

    companion object {
        private const val REQ_SAVE = 7101
        private const val REQ_OPEN_TEXT = 7102
        private const val REQ_PICK_IMAGE = 7103
        private const val REQ_CAMERA = 7104
        private const val REQ_PICK_DOC = 7105
        private const val MAX_IMAGE_SIDE = 2048

        private fun attachmentsDirFor(context: Context): File =
            File(context.filesDir, "attachments").apply { mkdirs() }

        private fun queryDisplayName(context: Context, uri: Uri): String? {
            if (uri.scheme == "file") return uri.lastPathSegment
            return try {
                context.contentResolver.query(uri, null, null, null, null)?.use { c ->
                    val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (c.moveToFirst() && idx >= 0) c.getString(idx) else null
                }
            } catch (_: Exception) {
                null
            }
        }

        fun saveImageBundle(context: Context, uri: Uri, name: String): android.os.Bundle {
            val resolver = context.contentResolver
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
            var sample = 1
            while (bounds.outWidth / (sample * 2) >= MAX_IMAGE_SIDE || bounds.outHeight / (sample * 2) >= MAX_IMAGE_SIDE) {
                sample *= 2
            }
            val decoded = resolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample })
            } ?: throw IllegalStateException("That photo couldn’t be opened")

            val rotation = try {
                resolver.openInputStream(uri)?.use {
                    when (ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                        ExifInterface.ORIENTATION_ROTATE_90 -> 90f
                        ExifInterface.ORIENTATION_ROTATE_180 -> 180f
                        ExifInterface.ORIENTATION_ROTATE_270 -> 270f
                        else -> 0f
                    }
                } ?: 0f
            } catch (_: Exception) {
                0f
            }
            var bmp = decoded
            val scale = MAX_IMAGE_SIDE.toFloat() / maxOf(bmp.width, bmp.height)
            if (rotation != 0f || scale < 1f) {
                val m = Matrix().apply {
                    if (scale < 1f) postScale(scale, scale)
                    if (rotation != 0f) postRotate(rotation)
                }
                bmp = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, m, true)
            }
            val target = File(attachmentsDirFor(context), "img_${System.currentTimeMillis()}.jpg")
            FileOutputStream(target).use { bmp.compress(Bitmap.CompressFormat.JPEG, 88, it) }
            return android.os.Bundle().apply {
                putString("kind", "image")
                putString("path", target.absolutePath)
                putString("name", name)
                putDouble("width", bmp.width.toDouble())
                putDouble("height", bmp.height.toDouble())
                putDouble("bytes", target.length().toDouble())
            }
        }

        /** Copies an image or PDF shared from another app while its temporary URI grant is active. */
        fun importSharedStream(context: Context, uri: Uri, mimeHint: String? = null): android.os.Bundle? {
            return try {
                val mime = (context.contentResolver.getType(uri) ?: mimeHint.orEmpty()).lowercase()
                val name = queryDisplayName(context, uri)
                    ?: if (mime.startsWith("image/")) "Shared photo" else if (mime.startsWith("audio/")) "Voice note" else "Shared document"
                if (mime.startsWith("image/")) {
                    saveImageBundle(context, uri, name)
                } else if (mime.startsWith("audio/") || mime == "application/ogg") {
                    val target = File(attachmentsDirFor(context), "note_${System.currentTimeMillis()}.audio")
                    context.contentResolver.openInputStream(uri)?.use { input ->
                        FileOutputStream(target).use { input.copyTo(it, 64 * 1024) }
                    } ?: return null
                    android.os.Bundle().apply {
                        putString("kind", "audio")
                        putString("path", target.absolutePath)
                        putString("name", name)
                        putDouble("bytes", target.length().toDouble())
                    }
                } else {
                    val isPdf = mime == "application/pdf" || name.endsWith(".pdf", ignoreCase = true)
                    val ext = if (isPdf) "pdf" else "txt"
                    val target = File(attachmentsDirFor(context), "doc_${System.currentTimeMillis()}.$ext")
                    context.contentResolver.openInputStream(uri)?.use { input ->
                        FileOutputStream(target).use { input.copyTo(it, 64 * 1024) }
                    } ?: return null
                    android.os.Bundle().apply {
                        putString("kind", if (isPdf) "pdf" else "text")
                        putString("path", target.absolutePath)
                        putString("name", name)
                        putDouble("bytes", target.length().toDouble())
                    }
                }
            } catch (_: Exception) {
                null
            }
        }
    }

    private val executor = Executors.newSingleThreadExecutor()
    private var pending: Promise? = null
    private var pendingRequest = 0
    private var pendingSaveText: String? = null
    private var cameraFile: File? = null
    private val recognizer by lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }

    init {
        reactContext.addActivityEventListener(this)
    }

    override fun getName(): String = "Files"

    private fun attachmentsDir(): File =
        File(reactApplicationContext.filesDir, "attachments").apply { mkdirs() }

    private fun begin(promise: Promise, request: Int, intent: Intent) {
        val activity = reactApplicationContext.currentActivity
        if (activity == null) {
            promise.reject("NO_ACTIVITY", "Open Dex first")
            return
        }
        if (pending != null) {
            pending?.reject("CANCELLED", "Replaced by a new request")
        }
        pending = promise
        pendingRequest = request
        try {
            activity.startActivityForResult(intent, request)
        } catch (e: Exception) {
            pending = null
            promise.reject("PICKER_ERROR", e.message ?: "Could not open the picker", e)
        }
    }

    // ---- Backups -----------------------------------------------------------------

    @ReactMethod
    fun saveTextDocument(fileName: String, mime: String, text: String, promise: Promise) {
        pendingSaveText = text
        begin(
            promise,
            REQ_SAVE,
            Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = mime
                putExtra(Intent.EXTRA_TITLE, fileName)
            },
        )
    }

    @ReactMethod
    fun openTextDocument(mimes: ReadableArray, promise: Promise) {
        val types = (0 until mimes.size()).mapNotNull { mimes.getString(it) }.toTypedArray()
        begin(
            promise,
            REQ_OPEN_TEXT,
            Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = if (types.size == 1) types[0] else "*/*"
                if (types.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, types)
            },
        )
    }

    // ---- Attachments -------------------------------------------------------------

    @ReactMethod
    fun pickImage(promise: Promise) {
        val intent = if (Build.VERSION.SDK_INT >= 33) {
            Intent(MediaStore.ACTION_PICK_IMAGES).apply { type = "image/*" }
        } else {
            Intent(Intent.ACTION_GET_CONTENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "image/*"
            }
        }
        begin(promise, REQ_PICK_IMAGE, intent)
    }

    @ReactMethod
    fun takePhoto(promise: Promise) {
        try {
            val dir = File(reactApplicationContext.cacheDir, "camera").apply { mkdirs() }
            val file = File(dir, "photo_${System.currentTimeMillis()}.jpg")
            cameraFile = file
            val uri = FileProvider.getUriForFile(
                reactApplicationContext,
                "${reactApplicationContext.packageName}.fileprovider",
                file,
            )
            begin(
                promise,
                REQ_CAMERA,
                Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                    putExtra(MediaStore.EXTRA_OUTPUT, uri)
                    addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                },
            )
        } catch (e: Exception) {
            promise.reject("CAMERA_ERROR", e.message ?: "Could not open the camera", e)
        }
    }

    @ReactMethod
    fun pickDocument(promise: Promise) {
        begin(
            promise,
            REQ_PICK_DOC,
            Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "*/*"
                putExtra(
                    Intent.EXTRA_MIME_TYPES,
                    arrayOf("application/pdf", "text/*", "image/*", "application/json"),
                )
            },
        )
    }

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode !in REQ_SAVE..REQ_PICK_DOC || requestCode != pendingRequest) return
        val promise = pending ?: return
        pending = null
        pendingRequest = 0
        if (resultCode != Activity.RESULT_OK) {
            pendingSaveText = null
            promise.reject("CANCELLED", "Cancelled")
            return
        }
        executor.execute {
            try {
                when (requestCode) {
                    REQ_SAVE -> {
                        val uri = data?.data ?: throw IllegalStateException("No file chosen")
                        val text = pendingSaveText ?: ""
                        pendingSaveText = null
                        reactApplicationContext.contentResolver.openOutputStream(uri, "wt")?.use {
                            it.write(text.toByteArray(Charsets.UTF_8))
                        } ?: throw IllegalStateException("Could not write the file")
                        promise.resolve(Arguments.createMap().apply {
                            putString("name", displayName(uri) ?: "backup")
                            putDouble("bytes", text.length.toDouble())
                        })
                    }
                    REQ_OPEN_TEXT -> {
                        val uri = data?.data ?: throw IllegalStateException("No file chosen")
                        val text = reactApplicationContext.contentResolver.openInputStream(uri)?.use { input ->
                            input.readBytes().toString(Charsets.UTF_8)
                        } ?: throw IllegalStateException("Could not read the file")
                        promise.resolve(Arguments.createMap().apply {
                            putString("name", displayName(uri) ?: "file")
                            putString("text", text)
                        })
                    }
                    REQ_PICK_IMAGE -> {
                        val uri = data?.data ?: throw IllegalStateException("No photo chosen")
                        promise.resolve(saveImage(uri, displayName(uri) ?: "Photo"))
                    }
                    REQ_CAMERA -> {
                        val file = cameraFile ?: throw IllegalStateException("No photo taken")
                        cameraFile = null
                        if (!file.exists() || file.length() == 0L) throw IllegalStateException("No photo taken")
                        val res = saveImage(Uri.fromFile(file), "Camera photo")
                        file.delete()
                        promise.resolve(res)
                    }
                    REQ_PICK_DOC -> {
                        val uri = data?.data ?: throw IllegalStateException("No file chosen")
                        val mime = reactApplicationContext.contentResolver.getType(uri) ?: ""
                        val name = displayName(uri) ?: "Document"
                        if (mime.startsWith("image/")) {
                            promise.resolve(saveImage(uri, name))
                        } else {
                            val ext = when {
                                mime == "application/pdf" || name.endsWith(".pdf", true) -> "pdf"
                                else -> "txt"
                            }
                            val target = File(attachmentsDir(), "doc_${System.currentTimeMillis()}.$ext")
                            reactApplicationContext.contentResolver.openInputStream(uri)?.use { input ->
                                FileOutputStream(target).use { input.copyTo(it, 64 * 1024) }
                            } ?: throw IllegalStateException("Could not open the file")
                            promise.resolve(Arguments.createMap().apply {
                                putString("kind", if (ext == "pdf") "pdf" else "text")
                                putString("path", target.absolutePath)
                                putString("name", name)
                                putDouble("bytes", target.length().toDouble())
                            })
                        }
                    }
                }
            } catch (e: Exception) {
                promise.reject("FILE_ERROR", e.message ?: "Something went wrong with the file", e)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {}

    private fun displayName(uri: Uri): String? {
        if (uri.scheme == "file") return uri.lastPathSegment
        return try {
            reactApplicationContext.contentResolver.query(uri, null, null, null, null)?.use { c ->
                val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (c.moveToFirst() && idx >= 0) c.getString(idx) else null
            }
        } catch (_: Exception) {
            null
        }
    }

    /** Copies a photo into app storage, upright and at most 2048 px, as JPEG. */
    private fun saveImage(uri: Uri, name: String): WritableMap {
        val resolver = reactApplicationContext.contentResolver
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        var sample = 1
        while (bounds.outWidth / (sample * 2) >= MAX_IMAGE_SIDE || bounds.outHeight / (sample * 2) >= MAX_IMAGE_SIDE) {
            sample *= 2
        }
        val decoded = resolver.openInputStream(uri)?.use {
            BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample })
        } ?: throw IllegalStateException("That photo couldn’t be opened")

        val rotation = try {
            resolver.openInputStream(uri)?.use {
                when (ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                    ExifInterface.ORIENTATION_ROTATE_90 -> 90f
                    ExifInterface.ORIENTATION_ROTATE_180 -> 180f
                    ExifInterface.ORIENTATION_ROTATE_270 -> 270f
                    else -> 0f
                }
            } ?: 0f
        } catch (_: Exception) {
            0f
        }
        var bmp = decoded
        val scale = MAX_IMAGE_SIDE.toFloat() / maxOf(bmp.width, bmp.height)
        if (rotation != 0f || scale < 1f) {
            val m = Matrix().apply {
                if (scale < 1f) postScale(scale, scale)
                if (rotation != 0f) postRotate(rotation)
            }
            bmp = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, m, true)
        }
        val target = File(attachmentsDir(), "img_${System.currentTimeMillis()}.jpg")
        FileOutputStream(target).use { bmp.compress(Bitmap.CompressFormat.JPEG, 88, it) }
        return Arguments.createMap().apply {
            putString("kind", "image")
            putString("path", target.absolutePath)
            putString("name", name)
            putInt("width", bmp.width)
            putInt("height", bmp.height)
            putDouble("bytes", target.length().toDouble())
        }
    }

    // ---- Reading text (on device) -----------------------------------------------

    @ReactMethod
    fun recognizeText(path: String, promise: Promise) {
        executor.execute {
            try {
                val image = InputImage.fromFilePath(reactApplicationContext, Uri.fromFile(File(path)))
                val result = Tasks.await(recognizer.process(image))
                promise.resolve(Arguments.createMap().apply { putString("text", result.text) })
            } catch (e: Exception) {
                promise.reject("OCR_ERROR", e.message ?: "Couldn’t read text in the photo", e)
            }
        }
    }

    /** The words of a photo or PDF, line by line as they stand on the paper: for bills and cards. */
    @ReactMethod
    fun readRows(path: String, promise: Promise) {
        executor.execute {
            try {
                val text = if (path.endsWith(".pdf", ignoreCase = true)) {
                    pages(path, 2) { _, bmp -> RowText.of(Tasks.await(recognizer.process(InputImage.fromBitmap(bmp, 0)))) }.first.joinToString("\n")
                } else {
                    RowText.of(Tasks.await(recognizer.process(InputImage.fromFilePath(reactApplicationContext, Uri.fromFile(File(path))))))
                }
                promise.resolve(text)
            } catch (e: Exception) {
                promise.reject("OCR_ERROR", e.message ?: "Couldn’t read that", e)
            }
        }
    }

    /** Each page as a picture, handed to `read`. Also tells how many pages there are in all. */
    private fun <T> pages(path: String, maxPages: Int, read: (Int, Bitmap) -> T): Pair<List<T>, Int> {
        val pfd = ParcelFileDescriptor.open(File(path), ParcelFileDescriptor.MODE_READ_ONLY)
        return PdfRenderer(pfd).use { renderer ->
            val total = renderer.pageCount
            (0 until minOf(total, maxOf(1, maxPages))).map { i ->
                renderer.openPage(i).use { page ->
                    val scale = 1600f / maxOf(page.width, 1)
                    val w = (page.width * scale).toInt().coerceAtLeast(1)
                    val h = (page.height * scale).toInt().coerceAtLeast(1)
                    val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
                    bmp.eraseColor(Color.WHITE)
                    page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                    try {
                        read(i, bmp)
                    } finally {
                        bmp.recycle()
                    }
                }
            } to total
        }
    }

    /** Renders PDF pages and reads them with ML Kit; works for scans too. */
    @ReactMethod
    fun pdfToText(path: String, maxPages: Int, promise: Promise) {
        executor.execute {
            try {
                val (texts, total) = pages(path, maxPages) { _, bmp -> Tasks.await(recognizer.process(InputImage.fromBitmap(bmp, 0))).text.trim() }
                val text = texts.withIndex().joinToString("\n\n") { (i, t) -> if (texts.size > 1) "— Page ${i + 1} —\n$t" else t }
                promise.resolve(Arguments.createMap().apply {
                    putString("text", text.trim())
                    putInt("pages", texts.size)
                    putInt("totalPages", total)
                })
            } catch (e: Exception) {
                promise.reject("PDF_ERROR", e.message ?: "Couldn’t read that PDF", e)
            }
        }
    }

    @ReactMethod
    fun readTextFile(path: String, maxChars: Int, promise: Promise) {
        executor.execute {
            try {
                val text = File(path).bufferedReader().use { r ->
                    val buf = CharArray(maxOf(1, maxChars))
                    val n = r.read(buf)
                    if (n <= 0) "" else String(buf, 0, n)
                }
                promise.resolve(text)
            } catch (e: Exception) {
                promise.reject("READ_ERROR", e.message ?: "Couldn’t read the file", e)
            }
        }
    }

    @ReactMethod
    fun deleteAttachment(path: String, promise: Promise) {
        try {
            val f = File(path)
            // Only files inside our own attachments folder.
            val ok = f.canonicalPath.startsWith(attachmentsDir().canonicalPath) && f.delete()
            promise.resolve(ok)
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }
}
