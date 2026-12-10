package com.mobileagent.agent

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Locale
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Everything audio for voice mode, fully on-device:
 *  - a 16 kHz mono PCM recorder that writes WAV files for Whisper, with a
 *    simple energy-based "you stopped talking" detector,
 *  - the phone's own speech recognizer (prefers the on-device engine),
 *  - text-to-speech with speed, voice choice and word-progress events.
 * All events go out on "VoiceIOEvent".
 */
class VoiceIOModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val SAMPLE_RATE = 16000
        private const val FRAME_MS = 50
    }

    override fun getName(): String = "VoiceIO"

    // ---------------------------------------------------------------- events

    private fun emit(map: WritableMap) {
        try {
            reactApplicationContext
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("VoiceIOEvent", map)
        } catch (_: Exception) {
        }
    }

    private fun emitType(type: String, fill: (WritableMap.() -> Unit)? = null) {
        val map = Arguments.createMap()
        map.putString("type", type)
        fill?.invoke(map)
        emit(map)
    }

    @ReactMethod
    fun addListener(eventName: String) {
    }

    @ReactMethod
    fun removeListeners(count: Int) {
    }

    private fun hasMic(): Boolean =
        ContextCompat.checkSelfPermission(
            reactApplicationContext,
            Manifest.permission.RECORD_AUDIO,
        ) == PackageManager.PERMISSION_GRANTED

    // -------------------------------------------------------------- recorder

    private val pcm = ByteArrayOutputStream()
    private val pcmLock = Any()
    @Volatile private var recording = false
    private var recorder: AudioRecord? = null
    private var recordThread: Thread? = null
    private var startedAt = 0L

    @ReactMethod
    fun startRecording(options: ReadableMap?, promise: Promise) {
        if (!hasMic()) {
            promise.reject("AUDIO_PERMISSION", "Microphone permission is not granted")
            return
        }
        if (recording) {
            stopInternal()
        }
        val silenceMs = if (options?.hasKey("silenceMs") == true) options.getInt("silenceMs") else 1300
        val maxMs = if (options?.hasKey("maxMs") == true) options.getInt("maxMs") else 30000
        val autoStop = if (options?.hasKey("autoStop") == true) options.getBoolean("autoStop") else true

        try {
            val minBuf = AudioRecord.getMinBufferSize(
                SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
            )
            val frameSamples = SAMPLE_RATE * FRAME_MS / 1000
            val rec = AudioRecord(
                MediaRecorder.AudioSource.VOICE_RECOGNITION,
                SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                max(minBuf, frameSamples * 2 * 4),
            )
            if (rec.state != AudioRecord.STATE_INITIALIZED) {
                rec.release()
                promise.reject("RECORDER_INIT", "Could not open the microphone")
                return
            }
            synchronized(pcmLock) { pcm.reset() }
            recorder = rec
            recording = true
            startedAt = System.currentTimeMillis()
            rec.startRecording()

            recordThread = Thread {
                val frame = ShortArray(frameSamples)
                val bytes = ByteArray(frameSamples * 2)
                var noiseFloor = 0.0
                var calibrated = 0
                var speechStarted = false
                var silentMs = 0
                var lastLevelEmit = 0L
                while (recording) {
                    val n = rec.read(frame, 0, frame.size)
                    if (n <= 0) continue
                    var sum = 0.0
                    for (i in 0 until n) {
                        val v = frame[i].toInt()
                        sum += (v * v).toDouble()
                        bytes[i * 2] = (v and 0xFF).toByte()
                        bytes[i * 2 + 1] = ((v shr 8) and 0xFF).toByte()
                    }
                    synchronized(pcmLock) { pcm.write(bytes, 0, n * 2) }
                    val rms = sqrt(sum / n)
                    // Learn the room's noise floor from the first ~300 ms.
                    if (calibrated < 6) {
                        noiseFloor = if (calibrated == 0) rms else (noiseFloor * calibrated + rms) / (calibrated + 1)
                        calibrated++
                    } else if (!speechStarted) {
                        noiseFloor = noiseFloor * 0.95 + rms * 0.05
                    }
                    val threshold = max(350.0, noiseFloor * 2.6)
                    val loud = rms > threshold
                    if (loud) {
                        if (!speechStarted) {
                            speechStarted = true
                            emitType("speech_start")
                        }
                        silentMs = 0
                    } else if (speechStarted) {
                        silentMs += FRAME_MS
                    }
                    val now = System.currentTimeMillis()
                    if (now - lastLevelEmit >= 90) {
                        lastLevelEmit = now
                        val level = min(1.0, rms / 6000.0)
                        emitType("level") {
                            putDouble("level", level)
                            putBoolean("speaking", loud)
                            putDouble("elapsedMs", (now - startedAt).toDouble())
                        }
                    }
                    val elapsed = now - startedAt
                    if (autoStop && speechStarted && silentMs >= silenceMs) {
                        emitType("autostop") { putString("reason", "pause") }
                        break
                    }
                    if (elapsed >= maxMs) {
                        emitType("autostop") { putString("reason", "max") }
                        break
                    }
                    if (autoStop && !speechStarted && elapsed >= 8000) {
                        emitType("autostop") { putString("reason", "no_speech") }
                        break
                    }
                }
            }.apply { start() }
            promise.resolve(true)
        } catch (e: Exception) {
            recording = false
            promise.reject("RECORDER_ERROR", e.message, e)
        }
    }

    private fun stopInternal() {
        recording = false
        try {
            recordThread?.join(400)
        } catch (_: Exception) {
        }
        recordThread = null
        try {
            recorder?.stop()
        } catch (_: Exception) {
        }
        try {
            recorder?.release()
        } catch (_: Exception) {
        }
        recorder = null
    }

    private fun writeWav(target: File): Long {
        val data: ByteArray
        synchronized(pcmLock) { data = pcm.toByteArray() }
        target.parentFile?.mkdirs()
        FileOutputStream(target).use { out ->
            val header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
            header.put("RIFF".toByteArray())
            header.putInt(36 + data.size)
            header.put("WAVE".toByteArray())
            header.put("fmt ".toByteArray())
            header.putInt(16)
            header.putShort(1)
            header.putShort(1)
            header.putInt(SAMPLE_RATE)
            header.putInt(SAMPLE_RATE * 2)
            header.putShort(2)
            header.putShort(16)
            header.put("data".toByteArray())
            header.putInt(data.size)
            out.write(header.array())
            out.write(data)
        }
        return data.size.toLong() * 1000L / (SAMPLE_RATE * 2)
    }

    private fun voiceDir(): File = File(reactApplicationContext.cacheDir, "voice")

    @ReactMethod
    fun stopRecording(promise: Promise) {
        try {
            stopInternal()
            val f = File(voiceDir(), "take.wav")
            val ms = writeWav(f)
            promise.resolve(Arguments.createMap().apply {
                putString("path", f.absolutePath)
                putDouble("durationMs", ms.toDouble())
            })
        } catch (e: Exception) {
            promise.reject("RECORDER_STOP_ERROR", e.message, e)
        }
    }

    /** Writes what has been heard so far, for live captions. */
    @ReactMethod
    fun snapshotRecording(promise: Promise) {
        try {
            val f = File(voiceDir(), "snapshot.wav")
            val ms = writeWav(f)
            promise.resolve(Arguments.createMap().apply {
                putString("path", f.absolutePath)
                putDouble("durationMs", ms.toDouble())
            })
        } catch (e: Exception) {
            promise.reject("RECORDER_SNAPSHOT_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun cancelRecording(promise: Promise) {
        stopInternal()
        synchronized(pcmLock) { pcm.reset() }
        promise.resolve(true)
    }

    // ------------------------------------------------- phone's recognizer

    private var recognizer: SpeechRecognizer? = null

    @ReactMethod
    fun isOnDeviceRecognitionAvailable(promise: Promise) {
        try {
            val ok = if (Build.VERSION.SDK_INT >= 31) {
                SpeechRecognizer.isOnDeviceRecognitionAvailable(reactApplicationContext)
            } else {
                false
            }
            promise.resolve(Arguments.createMap().apply {
                putBoolean("onDevice", ok)
                putBoolean("any", SpeechRecognizer.isRecognitionAvailable(reactApplicationContext))
            })
        } catch (e: Exception) {
            promise.resolve(Arguments.createMap().apply {
                putBoolean("onDevice", false)
                putBoolean("any", false)
            })
        }
    }

    @ReactMethod
    fun startSystemRecognition(language: String?, preferOffline: Boolean, promise: Promise) {
        if (!hasMic()) {
            promise.reject("AUDIO_PERMISSION", "Microphone permission is not granted")
            return
        }
        UiThreadUtil.runOnUiThread {
            try {
                recognizer?.destroy()
                val ctx = reactApplicationContext
                val useOnDevice = Build.VERSION.SDK_INT >= 31 &&
                    SpeechRecognizer.isOnDeviceRecognitionAvailable(ctx)
                // Private by design: never the online recognizer, which can send
                // the voice to a server. No on-device one: use Whisper instead.
                if (!useOnDevice) {
                    promise.reject(
                        "STT_PRIVATE_ONLY",
                        "This phone can't recognise speech offline. Download Whisper in Voice settings: your voice stays on the phone."
                    )
                    return@runOnUiThread
                }
                val r = if (useOnDevice) {
                    SpeechRecognizer.createOnDeviceSpeechRecognizer(ctx)
                } else {
                    SpeechRecognizer.createSpeechRecognizer(ctx)
                }
                r.setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {
                        emitType("ready")
                    }
                    override fun onBeginningOfSpeech() {
                        emitType("speech_start")
                    }
                    override fun onRmsChanged(rmsdB: Float) {
                        emitType("level") {
                            putDouble("level", max(0.0, min(1.0, (rmsdB + 2.0) / 12.0)))
                            putBoolean("speaking", rmsdB > 3f)
                        }
                    }
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {
                        emitType("speech_end")
                    }
                    override fun onError(error: Int) {
                        emitType("stt_error") {
                            putInt("code", error)
                            putString("error", "Speech error code $error")
                        }
                    }
                    override fun onResults(results: Bundle?) {
                        val list = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        emitType("stt_final") { putString("text", list?.firstOrNull().orEmpty()) }
                    }
                    override fun onPartialResults(partialResults: Bundle?) {
                        val list = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        emitType("stt_partial") { putString("text", list?.firstOrNull().orEmpty()) }
                    }
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })
                recognizer = r
                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                    val tag = if (language.isNullOrBlank() || language == "auto") {
                        Locale.getDefault().toLanguageTag()
                    } else {
                        language
                    }
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, tag)
                }
                r.startListening(intent)
                promise.resolve(Arguments.createMap().apply { putBoolean("onDevice", useOnDevice) })
            } catch (e: Exception) {
                promise.reject("STT_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun stopSystemRecognition(promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                recognizer?.stopListening()
            } catch (_: Exception) {
            }
            promise.resolve(true)
        }
    }

    @ReactMethod
    fun cancelSystemRecognition(promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                recognizer?.cancel()
                recognizer?.destroy()
            } catch (_: Exception) {
            }
            recognizer = null
            promise.resolve(true)
        }
    }

    // ------------------------------------------------------ text to speech

    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private val pendingSpeech = mutableListOf<() -> Unit>()

    private fun withTts(block: (TextToSpeech) -> Unit) {
        val existing = tts
        if (existing != null && ttsReady) {
            block(existing)
            return
        }
        pendingSpeech.add { tts?.let(block) }
        if (existing != null) return
        tts = TextToSpeech(reactApplicationContext) { status ->
            ttsReady = status == TextToSpeech.SUCCESS
            if (ttsReady) {
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) {
                        emitType("tts_start") { putString("utteranceId", utteranceId ?: "") }
                    }
                    override fun onDone(utteranceId: String?) {
                        emitType("tts_done") { putString("utteranceId", utteranceId ?: "") }
                    }
                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String?) {
                        emitType("tts_error") { putString("utteranceId", utteranceId ?: "") }
                    }
                    override fun onStop(utteranceId: String?, interrupted: Boolean) {
                        emitType("tts_done") {
                            putString("utteranceId", utteranceId ?: "")
                            putBoolean("interrupted", true)
                        }
                    }
                    override fun onRangeStart(utteranceId: String?, start: Int, end: Int, frame: Int) {
                        emitType("tts_range") {
                            putString("utteranceId", utteranceId ?: "")
                            putInt("start", start)
                            putInt("end", end)
                        }
                    }
                })
                val queued = pendingSpeech.toList()
                pendingSpeech.clear()
                queued.forEach { it() }
            } else {
                pendingSpeech.clear()
                emitType("tts_error") { putString("utteranceId", "") }
            }
        }
    }

    @ReactMethod
    fun speak(text: String, options: ReadableMap?, promise: Promise) {
        val rate = if (options?.hasKey("rate") == true) options.getDouble("rate").toFloat() else 1f
        val pitch = if (options?.hasKey("pitch") == true) options.getDouble("pitch").toFloat() else 1f
        val voiceName = if (options?.hasKey("voiceName") == true) options.getString("voiceName") else null
        val utteranceId = if (options?.hasKey("utteranceId") == true) {
            options.getString("utteranceId") ?: "mobileagent_tts"
        } else {
            "mobileagent_tts"
        }
        UiThreadUtil.runOnUiThread {
            try {
                withTts { engine ->
                    var voiceSet = false
                    if (!voiceName.isNullOrBlank()) {
                        val match = engine.voices?.firstOrNull { it.name == voiceName }
                        if (match != null) {
                            engine.voice = match
                            voiceSet = true
                        }
                    }
                    if (!voiceSet) {
                        engine.language = Locale.getDefault()
                    }
                    engine.setSpeechRate(max(0.3f, min(2.5f, rate)))
                    engine.setPitch(max(0.5f, min(2f, pitch)))
                    val params = Bundle()
                    engine.speak(text, TextToSpeech.QUEUE_FLUSH, params, utteranceId)
                }
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("TTS_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun stopSpeaking(promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                tts?.stop()
            } catch (_: Exception) {
            }
            promise.resolve(true)
        }
    }

    @ReactMethod
    fun listVoices(promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                withTts { engine ->
                    val arr = Arguments.createArray()
                    val voices: Set<Voice> = engine.voices ?: emptySet()
                    voices
                        .filter { !it.features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) }
                        .sortedWith(compareBy({ it.locale.toLanguageTag() }, { it.name }))
                        .forEach { v ->
                            arr.pushMap(Arguments.createMap().apply {
                                putString("name", v.name)
                                putString("locale", v.locale.toLanguageTag())
                                putString("language", v.locale.getDisplayName(Locale.getDefault()))
                                putInt("quality", v.quality)
                                putBoolean("offline", !v.isNetworkConnectionRequired)
                            })
                        }
                    promise.resolve(arr)
                }
            } catch (e: Exception) {
                promise.reject("TTS_VOICES_ERROR", e.message, e)
            }
        }
    }

    override fun invalidate() {
        stopInternal()
        try {
            tts?.shutdown()
        } catch (_: Exception) {
        }
        tts = null
        try {
            recognizer?.destroy()
        } catch (_: Exception) {
        }
        recognizer = null
        super.invalidate()
    }
}
