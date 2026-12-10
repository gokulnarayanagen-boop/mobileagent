package com.mobileagent.agent

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import android.os.StatFs
import android.provider.OpenableColumns
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class ModelManagerModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), ActivityEventListener {

    companion object {
        private const val REQUEST_IMPORT_MODEL = 4102
    }

    private val executor = Executors.newCachedThreadPool()
    private val cancelFlags = ConcurrentHashMap<String, AtomicBoolean>()
    private var pendingImportPromise: Promise? = null

    init {
        reactContext.addActivityEventListener(this)
    }

    override fun getName(): String = "ModelManager"

    private fun modelsDir(): File {
        val dir = File(reactApplicationContext.filesDir, "models")
        if (!dir.exists()) {
            dir.mkdirs()
        }
        return dir
    }

    private fun emitProgress(
        fileName: String,
        bytesDownloaded: Long,
        totalBytes: Long,
        progress: Double,
        status: String,
        error: String? = null
    ) {
        try {
            val map = Arguments.createMap().apply {
                putString("fileName", fileName)
                putDouble("bytesDownloaded", bytesDownloaded.toDouble())
                putDouble("totalBytes", totalBytes.toDouble())
                putDouble("progress", progress)
                putString("status", status)
                if (error != null) putString("error", error)
            }
            reactApplicationContext
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("ModelDownloadProgress", map)
        } catch (_: Exception) {
            // Ignore when catalyst instance is not ready
        }
    }

    @ReactMethod
    fun addListener(eventName: String) {
        // Required by RN NativeEventEmitter
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required by RN NativeEventEmitter
    }

    @ReactMethod
    fun getDeviceMemoryInfo(promise: Promise) {
        try {
            val am = reactApplicationContext.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            val memInfo = ActivityManager.MemoryInfo()
            am.getMemoryInfo(memInfo)

            val stat = StatFs(modelsDir().absolutePath)
            val freeDisk = stat.availableBlocksLong * stat.blockSizeLong
            val totalDisk = stat.blockCountLong * stat.blockSizeLong

            // "Extended RAM" (vivo, Samsung RAM Plus, …) is swap; the phone's own
            // RAM page counts it, so report it too.
            var swapTotal = 0L
            var swapFree = 0L
            try {
                java.io.File("/proc/meminfo").forEachLine { line ->
                    val parts = line.split(Regex("\\s+"))
                    if (parts.size >= 2) {
                        val kb = parts[1].toLongOrNull() ?: return@forEachLine
                        when (parts[0]) {
                            "SwapTotal:" -> swapTotal = kb * 1024
                            "SwapFree:" -> swapFree = kb * 1024
                        }
                    }
                }
            } catch (_: Exception) {
            }

            val map = Arguments.createMap().apply {
                putDouble("totalRamBytes", memInfo.totalMem.toDouble())
                putDouble("availRamBytes", memInfo.availMem.toDouble())
                putBoolean("lowMemory", memInfo.lowMemory)
                putDouble("swapTotalBytes", swapTotal.toDouble())
                putDouble("swapFreeBytes", swapFree.toDouble())
                putDouble("freeDiskBytes", freeDisk.toDouble())
                putDouble("totalDiskBytes", totalDisk.toDouble())
            }
            promise.resolve(map)
        } catch (e: Exception) {
            promise.reject("MEMORY_INFO_ERROR", e.message, e)
        }
    }

    /** What the phone is made of: cores and their top speeds, chip, Android build. */
    @ReactMethod
    fun getDeviceSpecs(promise: Promise) {
        try {
            val cpuDirs = File("/sys/devices/system/cpu")
                .listFiles { f -> f.name.matches(Regex("cpu\\d+")) }
                ?.sortedBy { it.name.removePrefix("cpu").toIntOrNull() ?: 0 }
                .orEmpty()
            val freqs = Arguments.createArray()
            for (dir in cpuDirs) {
                val khz = try {
                    File(dir, "cpufreq/cpuinfo_max_freq").readText().trim().toDouble()
                } catch (_: Exception) {
                    0.0
                }
                freqs.pushDouble(khz)
            }
            val cores = if (cpuDirs.isNotEmpty()) cpuDirs.size else Runtime.getRuntime().availableProcessors()

            val chip = if (Build.VERSION.SDK_INT >= 31) {
                listOf(Build.SOC_MANUFACTURER, Build.SOC_MODEL)
                    .filter { it.isNotBlank() && it != Build.UNKNOWN }
                    .joinToString(" ")
            } else {
                Build.HARDWARE ?: ""
            }

            val ctx = reactApplicationContext
            val appVersion = try {
                val info = ctx.packageManager.getPackageInfo(ctx.packageName, 0)
                val code = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else {
                    @Suppress("DEPRECATION")
                    info.versionCode.toLong()
                }
                "${info.versionName} ($code)"
            } catch (_: Exception) {
                ""
            }

            val map = Arguments.createMap().apply {
                putInt("cores", cores)
                putArray("maxFreqsKhz", freqs)
                putString("chip", chip)
                putString("fingerprint", Build.FINGERPRINT ?: "")
                putString("appVersion", appVersion)
                putInt("sdk", Build.VERSION.SDK_INT)
            }
            promise.resolve(map)
        } catch (e: Exception) {
            promise.reject("DEVICE_SPECS_ERROR", e.message, e)
        }
    }

    private fun cpuSpeedCap(): Double {
        var allowed = 0.0
        var top = 0.0
        File("/sys/devices/system/cpu").listFiles { f -> f.name.matches(Regex("cpu\\d+")) }
            ?.forEach { dir ->
                try {
                    val max = File(dir, "cpufreq/cpuinfo_max_freq").readText().trim().toDouble()
                    val cap = File(dir, "cpufreq/scaling_max_freq").readText().trim().toDouble()
                    if (max > 0 && cap > 0) {
                        top += max
                        allowed += minOf(cap, max)
                    }
                } catch (_: Exception) {
                }
            }
        return if (top > 0) allowed / top else 1.0
    }

    /** Battery saver, battery level and heat: lighter settings when it matters. */
    @ReactMethod
    fun getPhoneState(promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val power = ctx.getSystemService(Context.POWER_SERVICE) as PowerManager
            val battery = ctx.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
            val pct = battery.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
            val map = Arguments.createMap().apply {
                putBoolean("batterySaver", power.isPowerSaveMode)
                if (pct in 0..100) putInt("batteryPct", pct) else putNull("batteryPct")
                putBoolean("charging", battery.isCharging)
                putInt("thermal", if (Build.VERSION.SDK_INT >= 29) power.currentThermalStatus else 0)
                // Some phones never report heat above; they just cap the CPU.
                // Allowed top speed vs the chip's real top speed, 0..1.
                putDouble("cpuCap", cpuSpeedCap())
            }
            promise.resolve(map)
        } catch (e: Exception) {
            promise.reject("PHONE_STATE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun listModels(promise: Promise) {
        try {
            val list = Arguments.createArray()
            val files = modelsDir().listFiles() ?: emptyArray()
            files
                .filter { it.isFile && it.name.endsWith(".gguf", ignoreCase = true) }
                .sortedByDescending { it.lastModified() }
                .forEach { f ->
                    val item = Arguments.createMap().apply {
                        putString("name", f.name)
                        putString("path", f.absolutePath)
                        putDouble("sizeBytes", f.length().toDouble())
                        putDouble("modifiedAt", f.lastModified().toDouble())
                    }
                    list.pushMap(item)
                }
            promise.resolve(list)
        } catch (e: Exception) {
            promise.reject("LIST_MODELS_ERROR", e.message, e)
        }
    }

    /** Any file in the models folder (e.g. Whisper .bin files). */
    @ReactMethod
    fun getModelFile(fileName: String, promise: Promise) {
        try {
            val f = File(modelsDir(), File(fileName).name)
            val map = Arguments.createMap().apply {
                putBoolean("exists", f.isFile && f.length() > 0)
                putString("path", f.absolutePath)
                putDouble("sizeBytes", if (f.isFile) f.length().toDouble() else 0.0)
            }
            promise.resolve(map)
        } catch (e: Exception) {
            promise.reject("MODEL_FILE_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun downloadModel(url: String, fileName: String, promise: Promise) {
        val safeName = File(fileName).name
        if (safeName.isBlank()) {
            promise.reject("INVALID_FILENAME", "Invalid model filename")
            return
        }

        val cancelFlag = AtomicBoolean(false)
        cancelFlags[safeName] = cancelFlag

        executor.execute {
            val targetFile = File(modelsDir(), safeName)
            val partFile = File(modelsDir(), "$safeName.part")
            var conn: HttpURLConnection? = null
            try {
                var existingBytes = if (partFile.exists()) partFile.length() else 0L
                conn = openFollowingRedirects(url, existingBytes)
                val code = conn.responseCode

                if (code == 416) {
                    partFile.delete()
                    existingBytes = 0L
                    conn.disconnect()
                    conn = openFollowingRedirects(url, 0L)
                }

                val responseCode = conn.responseCode
                if (responseCode !in 200..299) {
                    throw IllegalStateException("HTTP $responseCode while downloading $safeName")
                }

                val isResume = responseCode == HttpURLConnection.HTTP_PARTIAL && existingBytes > 0L
                val contentLen = conn.contentLengthLong
                val totalBytes = when {
                    contentLen > 0L && isResume -> existingBytes + contentLen
                    contentLen > 0L -> contentLen
                    else -> -1L
                }

                var downloaded = if (isResume) existingBytes else 0L
                var lastEmit = 0L
                emitProgress(
                    safeName,
                    downloaded,
                    totalBytes,
                    if (totalBytes > 0L) downloaded.toDouble() / totalBytes else 0.0,
                    "downloading"
                )

                conn.inputStream.use { input ->
                    FileOutputStream(partFile, isResume).use { output ->
                        val buffer = ByteArray(64 * 1024)
                        while (true) {
                            if (cancelFlag.get()) {
                                throw InterruptedException("Download cancelled")
                            }
                            val read = input.read(buffer)
                            if (read <= 0) break
                            output.write(buffer, 0, read)
                            downloaded += read

                            val now = System.currentTimeMillis()
                            if (now - lastEmit >= 250L) {
                                lastEmit = now
                                val prog = if (totalBytes > 0L) {
                                    (downloaded.toDouble() / totalBytes).coerceIn(0.0, 1.0)
                                } else {
                                    0.0
                                }
                                emitProgress(safeName, downloaded, totalBytes, prog, "downloading")
                            }
                        }
                        output.flush()
                    }
                }

                if (targetFile.exists()) targetFile.delete()
                if (!partFile.renameTo(targetFile)) {
                    throw IllegalStateException("Failed to finalize model file")
                }

                emitProgress(safeName, targetFile.length(), targetFile.length(), 1.0, "completed")
                val res = Arguments.createMap().apply {
                    putString("name", targetFile.name)
                    putString("path", targetFile.absolutePath)
                    putDouble("sizeBytes", targetFile.length().toDouble())
                }
                promise.resolve(res)
            } catch (_: InterruptedException) {
                partFile.delete()
                emitProgress(safeName, 0L, -1L, 0.0, "cancelled")
                promise.reject("DOWNLOAD_CANCELLED", "Download cancelled")
            } catch (e: Exception) {
                emitProgress(safeName, 0L, -1L, 0.0, "error", e.message)
                promise.reject("DOWNLOAD_ERROR", e.message ?: "Download failed", e)
            } finally {
                cancelFlags.remove(safeName)
                conn?.disconnect()
            }
        }
    }

    private fun openFollowingRedirects(startUrl: String, rangeOffset: Long): HttpURLConnection {
        var currentUrl = startUrl
        for (hop in 0 until 8) {
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = 20_000
                readTimeout = 30_000
                setRequestProperty("User-Agent", "MobileAgent/1.0 (Android)")
                if (rangeOffset > 0L) {
                    setRequestProperty("Range", "bytes=$rangeOffset-")
                }
            }
            val code = conn.responseCode
            if (code in setOf(301, 302, 303, 307, 308)) {
                val loc = conn.getHeaderField("Location")
                    ?: throw IllegalStateException("Redirect without Location header")
                currentUrl = URL(URL(currentUrl), loc).toString()
                conn.disconnect()
                continue
            }
            return conn
        }
        throw IllegalStateException("Too many redirects while downloading model")
    }

    @ReactMethod
    fun cancelDownload(fileName: String, promise: Promise) {
        val safeName = File(fileName).name
        cancelFlags[safeName]?.set(true)
        File(modelsDir(), "$safeName.part").delete()
        promise.resolve(true)
    }

    @ReactMethod
    fun deleteModel(fileName: String, promise: Promise) {
        try {
            val safeName = File(fileName).name
            val f = File(modelsDir(), safeName)
            val part = File(modelsDir(), "$safeName.part")
            val deleted = (if (f.exists()) f.delete() else true) &&
                (if (part.exists()) part.delete() else true)
            promise.resolve(deleted)
        } catch (e: Exception) {
            promise.reject("DELETE_MODEL_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun importLocalModel(promise: Promise) {
        val activity = reactApplicationContext.currentActivity
        if (activity == null) {
            promise.reject("NO_ACTIVITY", "No active screen to open file picker")
            return
        }
        if (pendingImportPromise != null) {
            promise.reject("PICKER_BUSY", "A file import is already in progress")
            return
        }
        pendingImportPromise = promise
        try {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = "*/*"
            }
            activity.startActivityForResult(intent, REQUEST_IMPORT_MODEL)
        } catch (e: Exception) {
            pendingImportPromise = null
            promise.reject("PICKER_ERROR", e.message, e)
        }
    }

    override fun onActivityResult(
        activity: Activity,
        requestCode: Int,
        resultCode: Int,
        data: Intent?
    ) {
        if (requestCode != REQUEST_IMPORT_MODEL) return
        val promise = pendingImportPromise ?: return
        pendingImportPromise = null

        if (resultCode != Activity.RESULT_OK || data?.data == null) {
            promise.reject("IMPORT_CANCELLED", "Model selection cancelled")
            return
        }

        val uri = data.data!!
        executor.execute {
            try {
                var displayName = "imported-model.gguf"
                reactApplicationContext.contentResolver.query(uri, null, null, null, null)?.use { cursor ->
                    val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (cursor.moveToFirst() && nameIdx >= 0) {
                        displayName = cursor.getString(nameIdx) ?: displayName
                    }
                }
                if (!displayName.endsWith(".gguf", ignoreCase = true)) {
                    displayName = "$displayName.gguf"
                }

                val targetFile = File(modelsDir(), File(displayName).name)
                reactApplicationContext.contentResolver.openInputStream(uri)?.use { input ->
                    FileOutputStream(targetFile).use { output ->
                        input.copyTo(output, bufferSize = 64 * 1024)
                    }
                } ?: throw IllegalStateException("Could not open selected file")

                val res = Arguments.createMap().apply {
                    putString("name", targetFile.name)
                    putString("path", targetFile.absolutePath)
                    putDouble("sizeBytes", targetFile.length().toDouble())
                }
                promise.resolve(res)
            } catch (e: Exception) {
                promise.reject("IMPORT_ERROR", e.message ?: "Failed to import GGUF file", e)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        // No-op
    }
}
