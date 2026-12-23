package com.mobileagent.agent

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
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
import android.telephony.TelephonyManager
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
import java.util.TimeZone
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Everything audio for voice mode, fully on-device:
 *  - a 16 kHz mono PCM recorder that writes WAV files for Whisper, with a
 *    calibrated energy-based "you stopped talking" detector,
 *  - the phone's own speech recognizer (strictly on-device, never cloud),
 *  - text-to-speech with speed, voice choice, chunking, and word-progress events.
 * All events go out on "VoiceIOEvent".
 */
class VoiceIOModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val SAMPLE_RATE = 16000

        /** Words people say to Dex that a recognizer easily mistakes for others. */
        private val COMMAND_WORDS = listOf(
            "Dex", "to-do list", "add to my list", "remind me", "reminder", "WhatsApp",
            "torch", "hotspot", "brightness", "expenses", "unread messages", "OTP",
            "on my tablet", "my tab", "ring my tablet",
        )
        private const val FRAME_MS = 50
        private const val EARLY_PAUSE_MS = 450
        private val INDIAN_LANGS = setOf("hi", "ta", "te", "kn", "ml", "mr", "bn", "gu")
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

    // ----------------------------------------------------------- audio focus

    private val audioFocusLock = Any()
    private var focusRequest: AudioFocusRequest? = null
    private var legacyFocusHeld = false
    private val focusChangeListener = AudioManager.OnAudioFocusChangeListener { }

    private fun audioManager(): AudioManager? =
        reactApplicationContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager

    private fun requestAudioFocus(forRecording: Boolean) {
        synchronized(audioFocusLock) {
            val am = audioManager() ?: return
            abandonAudioFocusLocked(am)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    val usage = if (forRecording) {
                        AudioAttributes.USAGE_ASSISTANCE_ACCESSIBILITY
                    } else {
                        AudioAttributes.USAGE_ASSISTANT
                    }
                    val attrs = AudioAttributes.Builder()
                        .setUsage(usage)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                    val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                        .setAudioAttributes(attrs)
                        .setOnAudioFocusChangeListener(focusChangeListener)
                        .build()
                    am.requestAudioFocus(req)
                    focusRequest = req
                } else {
                    @Suppress("DEPRECATION")
                    am.requestAudioFocus(
                        focusChangeListener,
                        AudioManager.STREAM_MUSIC,
                        AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK,
                    )
                    legacyFocusHeld = true
                }
            } catch (_: Exception) {
            }
        }
    }

    private fun abandonAudioFocus() {
        synchronized(audioFocusLock) {
            val am = audioManager() ?: return
            abandonAudioFocusLocked(am)
        }
    }

    private fun abandonAudioFocusLocked(am: AudioManager) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                focusRequest?.let { am.abandonAudioFocusRequest(it) }
                focusRequest = null
            }
            if (legacyFocusHeld) {
                @Suppress("DEPRECATION")
                am.abandonAudioFocus(focusChangeListener)
                legacyFocusHeld = false
            }
        } catch (_: Exception) {
        }
    }

    // --------------------------------------------------- session sequencing

    private val listenSeq = AtomicInteger(0)
    @Volatile private var activeListenId = 0

    // -------------------------------------------------------------- recorder

    private val pcm = ByteArrayOutputStream()
    private val pcmLock = Any()
    private val recorderLock = Any()
    @Volatile private var recording = false
    private var recorder: AudioRecord? = null
    private var recordThread: Thread? = null
    private var startedAt = 0L

    /** How long a silence ends the recording; can be stretched while it runs. */
    @Volatile private var silenceLimitMs = 1300

    private fun cancelRecognizerSyncIfNeeded() {
        activeListenId = listenSeq.incrementAndGet()
        if (recognizer == null) return
        val destroyAction = {
            try {
                recognizer?.cancel()
                recognizer?.destroy()
            } catch (_: Exception) {
            }
            recognizer = null
        }
        if (UiThreadUtil.isOnUiThread()) {
            destroyAction()
            return
        }
        val latch = CountDownLatch(1)
        UiThreadUtil.runOnUiThread {
            destroyAction()
            latch.countDown()
        }
        try {
            latch.await(300, TimeUnit.MILLISECONDS)
        } catch (_: Exception) {
        }
    }

    @ReactMethod
    fun startRecording(options: ReadableMap?, promise: Promise) {
        if (!hasMic()) {
            promise.reject("AUDIO_PERMISSION", "Microphone permission is not granted")
            return
        }
        stopTtsInternal()
        cancelRecognizerSyncIfNeeded()
        stopInternal()

        silenceLimitMs = if (options?.hasKey("silenceMs") == true) options.getInt("silenceMs") else 1300
        val maxMs = if (options?.hasKey("maxMs") == true) options.getInt("maxMs") else 30000
        val autoStop = if (options?.hasKey("autoStop") == true) options.getBoolean("autoStop") else true

        val myId = listenSeq.incrementAndGet()
        activeListenId = myId

        try {
            val minBuf = AudioRecord.getMinBufferSize(
                SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
            )
            val frameSamples = SAMPLE_RATE * FRAME_MS / 1000
            val bufSize = max(max(minBuf, frameSamples * 2 * 4), frameSamples * 2 * 4)
            val rec = AudioRecord(
                MediaRecorder.AudioSource.VOICE_RECOGNITION,
                SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                bufSize,
            )
            if (rec.state != AudioRecord.STATE_INITIALIZED) {
                rec.release()
                promise.reject("RECORDER_INIT", "Could not open the microphone")
                return
            }

            requestAudioFocus(forRecording = true)
            synchronized(pcmLock) { pcm.reset() }
            rec.startRecording()
            if (rec.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
                try {
                    rec.stop()
                } catch (_: Exception) {
                }
                rec.release()
                abandonAudioFocus()
                promise.reject("RECORDER_START", "Microphone is busy or unavailable.")
                return
            }

            startedAt = System.currentTimeMillis()
            val thread = Thread {
                val frame = ShortArray(frameSamples)
                val bytes = ByteArray(frameSamples * 2)
                var noiseFloor = 120.0
                var calibrated = 0
                var speechStarted = false
                var loudRunMs = 0
                var silentMs = 0
                var pauseTold = false
                var lastLevelEmit = 0L

                try {
                    while (recording && activeListenId == myId) {
                        val n = rec.read(frame, 0, frame.size)
                        if (!recording || activeListenId != myId) break
                        if (n < 0) {
                            if (activeListenId == myId) {
                                emitType("stt_error") {
                                    putInt("code", 3)
                                    putString("error", "Microphone read error $n")
                                }
                            }
                            break
                        }
                        if (n == 0) continue

                        val frameMs = max(1, n * 1000 / SAMPLE_RATE)
                        var sum = 0.0
                        for (i in 0 until n) {
                            val v = frame[i].toInt()
                            sum += (v * v).toDouble()
                            bytes[i * 2] = (v and 0xFF).toByte()
                            bytes[i * 2 + 1] = ((v shr 8) and 0xFF).toByte()
                        }
                        synchronized(pcmLock) { pcm.write(bytes, 0, n * 2) }

                        val rms = sqrt(sum / n)
                        val startThreshold = min(2500.0, max(220.0, noiseFloor * 2.2))
                        val holdThreshold = startThreshold * 0.72

                        // Learn room noise floor from quiet initial frames without letting
                        // immediate speech poison calibration.
                        if (calibrated < 6) {
                            if (rms < 1200.0) {
                                noiseFloor = if (calibrated == 0) {
                                    rms
                                } else {
                                    (noiseFloor * calibrated + rms) / (calibrated + 1)
                                }
                                calibrated++
                            }
                        } else if (!speechStarted && rms < startThreshold) {
                            noiseFloor = noiseFloor * 0.92 + rms * 0.08
                        }

                        val isLoud = if (speechStarted) {
                            rms > holdThreshold
                        } else {
                            rms > startThreshold || (calibrated < 6 && rms > 900.0)
                        }

                        if (isLoud) {
                            if (!speechStarted) {
                                loudRunMs += frameMs
                                if (loudRunMs >= 150) {
                                    speechStarted = true
                                    if (activeListenId == myId) emitType("speech_start")
                                }
                            }
                            silentMs = 0
                            if (pauseTold) {
                                pauseTold = false
                                if (activeListenId == myId) emitType("resumed")
                            }
                        } else if (speechStarted) {
                            silentMs += frameMs
                            // Perhaps the end: reading can start while we wait to be sure.
                            if (!pauseTold && silentMs >= EARLY_PAUSE_MS) {
                                pauseTold = true
                                if (activeListenId == myId) emitType("pause")
                            }
                        } else {
                            loudRunMs = 0
                        }

                        val now = System.currentTimeMillis()
                        if (now - lastLevelEmit >= 90 && activeListenId == myId) {
                            lastLevelEmit = now
                            val level = min(1.0, rms / 6000.0)
                            emitType("level") {
                                putDouble("level", level)
                                putBoolean("speaking", isLoud)
                                putDouble("elapsedMs", (now - startedAt).toDouble())
                            }
                        }

                        val elapsed = now - startedAt
                        if (autoStop && speechStarted && silentMs >= silenceLimitMs) {
                            if (activeListenId == myId) {
                                emitType("autostop") { putString("reason", "pause") }
                            }
                            break
                        }
                        if (elapsed >= maxMs) {
                            if (activeListenId == myId) {
                                emitType("autostop") { putString("reason", "max") }
                            }
                            break
                        }
                        if (autoStop && !speechStarted && elapsed >= 8000) {
                            if (activeListenId == myId) {
                                emitType("autostop") { putString("reason", "no_speech") }
                            }
                            break
                        }
                    }
                } finally {
                    val shouldReleaseHere = synchronized(recorderLock) {
                        if (recorder === rec) {
                            recorder = null
                            recordThread = null
                            recording = false
                            true
                        } else {
                            false
                        }
                    }
                    if (shouldReleaseHere) {
                        try {
                            rec.stop()
                        } catch (_: Exception) {
                        }
                        try {
                            rec.release()
                        } catch (_: Exception) {
                        }
                        abandonAudioFocus()
                    }
                }
            }

            synchronized(recorderLock) {
                recorder = rec
                recordThread = thread
                recording = true
            }
            thread.start()
            promise.resolve(true)
        } catch (e: Exception) {
            recording = false
            abandonAudioFocus()
            promise.reject("RECORDER_ERROR", e.message, e)
        }
    }

    private fun stopInternal() {
        activeListenId = listenSeq.incrementAndGet()
        val rec: AudioRecord?
        val thread: Thread?
        synchronized(recorderLock) {
            recording = false
            rec = recorder
            thread = recordThread
            recorder = null
            recordThread = null
        }
        // Stop BEFORE joining so a blocking rec.read() returns immediately;
        // release AFTER joining so native audio buffers are never freed mid-read.
        try {
            rec?.stop()
        } catch (_: Exception) {
        }
        if (thread != null && thread !== Thread.currentThread()) {
            try {
                thread.join(800)
            } catch (_: Exception) {
            }
        }
        try {
            rec?.release()
        } catch (_: Exception) {
        }
        abandonAudioFocus()
    }

    private fun writeWav(target: File): Long {
        val data: ByteArray
        synchronized(pcmLock) { data = pcm.toByteArray() }
        target.parentFile?.mkdirs()
        val tmp = File(target.parentFile, "${target.name}.tmp")
        val writeTo = { file: File ->
            FileOutputStream(file).use { out ->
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
        }
        writeTo(tmp)
        if (!tmp.renameTo(target)) {
            writeTo(target)
            tmp.delete()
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

    /** "Remind me to…" and a breath: wait longer before taking it as finished. */
    @ReactMethod
    fun setSilence(ms: Double, promise: Promise) {
        silenceLimitMs = ms.toInt().coerceIn(500, 6000)
        promise.resolve(true)
    }

    /** The languages set on this phone, first one first: "en", "te". */
    @ReactMethod
    fun phoneLanguages(promise: Promise) {
        val out = Arguments.createArray()
        try {
            val list = android.os.LocaleList.getDefault()
            (0 until list.size()).map { list[it].language }.distinct().forEach { out.pushString(it) }
        } catch (_: Exception) {
            out.pushString(Locale.getDefault().language)
        }
        promise.resolve(out)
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

    // ------------------------------------------------------- shared voice notes

    private val decodeExecutor by lazy { java.util.concurrent.Executors.newSingleThreadExecutor() }

    /** A voice note from another app becomes the 16 kHz mono WAV Whisper reads. */
    @ReactMethod
    fun decodeVoiceNote(path: String, maxMs: Double, promise: Promise) {
        decodeExecutor.execute {
            val target = File(voiceDir(), "note.wav")
            try {
                voiceDir().mkdirs()
                val res = VoiceNoteDecoder.toWav(File(path), target, maxMs.toLong())
                promise.resolve(Arguments.createMap().apply {
                    putString("path", target.absolutePath)
                    putDouble("durationMs", res.durationMs.toDouble())
                    putBoolean("cut", res.cut)
                })
            } catch (e: Exception) {
                target.delete()
                promise.reject("DECODE_ERROR", "That audio file couldn’t be opened.", e)
            }
        }
    }

    /** Removes the recordings once they've been turned into text. */
    @ReactMethod
    fun clearRecordings(promise: Promise) {
        if (!recording) {
            synchronized(pcmLock) { pcm.reset() }
            voiceDir().listFiles()?.forEach { it.delete() }
        }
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
        } catch (_: Exception) {
            promise.resolve(Arguments.createMap().apply {
                putBoolean("onDevice", false)
                putBoolean("any", false)
            })
        }
    }

    /** Names of apps and contacts, from JS. Only ever given to the on-device recognizer. */
    @Volatile
    private var listenWords: List<String> = emptyList()

    @ReactMethod
    fun setListenWords(words: com.facebook.react.bridge.ReadableArray, promise: Promise) {
        listenWords = (0 until words.size()).mapNotNull { words.getString(it)?.trim() }
            .filter { it.length in 2..40 }
        promise.resolve(true)
    }

    private fun startOnDeviceRecognizerInternal(
        tag: String,
        myId: Int,
        allowEnUsFallback: Boolean,
        promise: Promise?,
    ) {
        val ctx = reactApplicationContext
        if (Build.VERSION.SDK_INT < 31 || !SpeechRecognizer.isOnDeviceRecognitionAvailable(ctx)) {
            abandonAudioFocus()
            promise?.reject(
                "STT_PRIVATE_ONLY",
                "This phone can't recognise speech offline. Download Whisper in Voice settings: your voice stays on the phone.",
            ) ?: emitType("stt_error") {
                putInt("code", SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE)
                putString("error", "On-device speech recognizer unavailable")
            }
            return
        }

        try {
            recognizer?.destroy()
        } catch (_: Exception) {
        }
        recognizer = null

        val r = SpeechRecognizer.createOnDeviceSpeechRecognizer(ctx)
        r.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {
                if (recognizer !== r || activeListenId != myId) return
                emitType("ready")
            }

            override fun onBeginningOfSpeech() {
                if (recognizer !== r || activeListenId != myId) return
                emitType("speech_start")
            }

            override fun onRmsChanged(rmsdB: Float) {
                if (recognizer !== r || activeListenId != myId) return
                emitType("level") {
                    putDouble("level", max(0.0, min(1.0, (rmsdB + 2.0) / 12.0)))
                    putBoolean("speaking", rmsdB > 3f)
                }
            }

            override fun onBufferReceived(buffer: ByteArray?) {}

            override fun onEndOfSpeech() {
                if (recognizer !== r || activeListenId != myId) return
                emitType("speech_end")
            }

            override fun onError(error: Int) {
                if (recognizer !== r || activeListenId != myId) return
                if (
                    (error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED ||
                        error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE) &&
                    allowEnUsFallback
                ) {
                    try {
                        r.destroy()
                    } catch (_: Exception) {
                    }
                    recognizer = null
                    // Said out loud in the app: Indian English is misheard by the US one.
                    emitType("stt_fallback") {
                        putString("wanted", tag)
                        putString("using", "en-US")
                    }
                    startOnDeviceRecognizerInternal(
                        tag = "en-US",
                        myId = myId,
                        allowEnUsFallback = false,
                        promise = null,
                    )
                    return
                }
                try {
                    r.destroy()
                } catch (_: Exception) {
                }
                recognizer = null
                abandonAudioFocus()
                emitType("stt_error") {
                    putInt("code", error)
                    putString("error", "Speech error code $error")
                }
            }

            override fun onResults(results: Bundle?) {
                if (recognizer !== r || activeListenId != myId) return
                val list = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                val text = list?.firstOrNull().orEmpty()
                try {
                    r.destroy()
                } catch (_: Exception) {
                }
                recognizer = null
                abandonAudioFocus()
                emitType("stt_final") {
                    putString("text", text)
                    putArray("guesses", Arguments.createArray().apply {
                        list?.take(5)?.forEach { pushString(it) }
                    })
                }
            }

            override fun onPartialResults(partialResults: Bundle?) {
                if (recognizer !== r || activeListenId != myId) return
                val list = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                emitType("stt_partial") { putString("text", list?.firstOrNull().orEmpty()) }
            }

            override fun onEvent(eventType: Int, params: Bundle?) {}
        })

        recognizer = r
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
            putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
            putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, ctx.packageName)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, tag)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1800L)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L)
            if (Build.VERSION.SDK_INT >= 33) {
                putStringArrayListExtra(RecognizerIntent.EXTRA_BIASING_STRINGS, ArrayList(COMMAND_WORDS + listenWords))
            }
        }
        r.startListening(intent)
        promise?.resolve(Arguments.createMap().apply { putBoolean("onDevice", true) })
    }

    /**
     * The language to listen for when none is chosen. Many phones in India are
     * set to English (US), which mishears Indian accents: use English (India).
     */
    private fun autoSpeechTag(): String {
        val locale = Locale.getDefault()
        if (locale.language != "en" || locale.country == "IN") return locale.toLanguageTag()
        val sim = try {
            (reactApplicationContext.getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager)
                ?.simCountryIso.orEmpty()
        } catch (_: Exception) {
            ""
        }
        val zone = TimeZone.getDefault().id
        val inIndia = sim.equals("in", ignoreCase = true) ||
            (sim.isEmpty() && (zone == "Asia/Kolkata" || zone == "Asia/Calcutta"))
        return if (inIndia) "en-IN" else locale.toLanguageTag()
    }

    /** Whether the phone's own recogniser has this language ready: ready, missing or unknown. */
    @ReactMethod
    fun speechLanguageState(language: String?, promise: Promise) {
        val tag = if (language.isNullOrBlank() || language == "auto") autoSpeechTag() else language
        val answer = { state: String ->
            promise.resolve(Arguments.createMap().apply {
                putString("tag", tag)
                putString("state", state)
            })
        }
        val ctx = reactApplicationContext
        if (Build.VERSION.SDK_INT < 33 || !SpeechRecognizer.isOnDeviceRecognitionAvailable(ctx)) {
            answer("unknown")
            return
        }
        UiThreadUtil.runOnUiThread {
            try {
                val r = SpeechRecognizer.createOnDeviceSpeechRecognizer(ctx)
                val done = AtomicInteger(0)
                val finish = { state: String ->
                    if (done.getAndIncrement() == 0) {
                        try {
                            r.destroy()
                        } catch (_: Exception) {
                        }
                        answer(state)
                    }
                }
                r.checkRecognitionSupport(
                    speechIntent(tag),
                    ContextCompat.getMainExecutor(ctx),
                    object : android.speech.RecognitionSupportCallback {
                        override fun onSupportResult(support: android.speech.RecognitionSupport) {
                            val same = { list: List<String> ->
                                list.any { it.replace('_', '-').equals(tag, ignoreCase = true) }
                            }
                            finish(
                                when {
                                    same(support.installedOnDeviceLanguages) -> "ready"
                                    same(support.pendingOnDeviceLanguages) -> "downloading"
                                    same(support.supportedOnDeviceLanguages) -> "missing"
                                    else -> "unknown"
                                },
                            )
                        }

                        override fun onError(error: Int) = finish("unknown")
                    },
                )
            } catch (_: Exception) {
                answer("unknown")
            }
        }
    }

    /** Asks Android to fetch the language for its own recogniser. Only ever from a tap. */
    @ReactMethod
    fun downloadSpeechLanguage(tag: String, promise: Promise) {
        val ctx = reactApplicationContext
        if (Build.VERSION.SDK_INT < 33 || !SpeechRecognizer.isOnDeviceRecognitionAvailable(ctx)) {
            promise.resolve(false)
            return
        }
        UiThreadUtil.runOnUiThread {
            try {
                val r = SpeechRecognizer.createOnDeviceSpeechRecognizer(ctx)
                r.triggerModelDownload(speechIntent(tag))
                android.os.Handler(android.os.Looper.getMainLooper()).postDelayed({
                    try {
                        r.destroy()
                    } catch (_: Exception) {
                    }
                }, 5000)
                promise.resolve(true)
            } catch (_: Exception) {
                promise.resolve(false)
            }
        }
    }

    private fun speechIntent(tag: String) = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        putExtra(RecognizerIntent.EXTRA_LANGUAGE, tag)
    }

    @ReactMethod
    fun startSystemRecognition(language: String?, preferOffline: Boolean, promise: Promise) {
        if (!hasMic()) {
            promise.reject("AUDIO_PERMISSION", "Microphone permission is not granted")
            return
        }
        stopTtsInternal()
        stopInternal()

        val tag = if (language.isNullOrBlank() || language == "auto") {
            autoSpeechTag()
        } else {
            language
        }
        val allowEnUsFallback =
            (language.isNullOrBlank() || language == "auto" || tag.lowercase(Locale.ROOT).startsWith("en-")) &&
                !tag.equals("en-US", ignoreCase = true)

        val myId = listenSeq.incrementAndGet()
        activeListenId = myId

        UiThreadUtil.runOnUiThread {
            try {
                if (activeListenId != myId) {
                    promise.reject("STT_CANCELLED", "Recognition superseded")
                    return@runOnUiThread
                }
                val ctx = reactApplicationContext
                val useOnDevice = Build.VERSION.SDK_INT >= 31 &&
                    SpeechRecognizer.isOnDeviceRecognitionAvailable(ctx)
                // Private by design: never the online recognizer, which can send
                // the voice to a server. No on-device one: use Whisper instead.
                if (!useOnDevice) {
                    promise.reject(
                        "STT_PRIVATE_ONLY",
                        "This phone can't recognise speech offline. Download Whisper in Voice settings: your voice stays on the phone.",
                    )
                    return@runOnUiThread
                }
                requestAudioFocus(forRecording = true)
                startOnDeviceRecognizerInternal(
                    tag = tag,
                    myId = myId,
                    allowEnUsFallback = allowEnUsFallback,
                    promise = promise,
                )
            } catch (e: Exception) {
                abandonAudioFocus()
                promise.reject("STT_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun stopSystemRecognition(promise: Promise) {
        UiThreadUtil.runOnUiThread {
            val r = recognizer
            if (r == null) {
                promise.resolve(false)
                return@runOnUiThread
            }
            try {
                r.stopListening()
                promise.resolve(true)
            } catch (_: Exception) {
                promise.resolve(false)
            }
        }
    }

    @ReactMethod
    fun cancelSystemRecognition(promise: Promise) {
        activeListenId = listenSeq.incrementAndGet()
        UiThreadUtil.runOnUiThread {
            try {
                recognizer?.cancel()
                recognizer?.destroy()
            } catch (_: Exception) {
            }
            recognizer = null
            abandonAudioFocus()
            promise.resolve(true)
        }
    }

    // ------------------------------------------------------ text to speech

    private data class PendingTtsAction(
        val utteranceId: String?,
        val onReady: (TextToSpeech) -> Unit,
        val onFail: () -> Unit,
    )

    private data class ChunkMeta(
        val rootId: String,
        val offset: Int,
        val isFirst: Boolean,
        val isLast: Boolean,
    )

    private val ttsLock = Any()
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var ttsInitializing = false
    private val pendingTtsActions = mutableListOf<PendingTtsAction>()
    private val chunkMeta = ConcurrentHashMap<String, ChunkMeta>()
    private val finishedUtterances = ConcurrentHashMap.newKeySet<String>()

    private fun handleTtsTerminal(rawId: String?, isError: Boolean, interrupted: Boolean) {
        val id = rawId ?: return
        val meta = chunkMeta.remove(id)
        val rootId = meta?.rootId ?: id
        if (isError) {
            cleanupChunksForRoot(rootId)
            if (finishedUtterances.add(rootId)) {
                if (chunkMeta.isEmpty()) abandonAudioFocus()
                emitType("tts_error") { putString("utteranceId", rootId) }
            }
            return
        }
        if (interrupted || meta == null || meta.isLast) {
            if (interrupted) cleanupChunksForRoot(rootId)
            if (finishedUtterances.add(rootId)) {
                if (interrupted || chunkMeta.isEmpty()) abandonAudioFocus()
                emitType("tts_done") {
                    putString("utteranceId", rootId)
                    if (interrupted) putBoolean("interrupted", true)
                }
            }
        }
    }

    private fun cleanupChunksForRoot(rootId: String) {
        val iter = chunkMeta.entries.iterator()
        while (iter.hasNext()) {
            if (iter.next().value.rootId == rootId) {
                iter.remove()
            }
        }
    }

    private fun withTts(
        utteranceId: String?,
        onFail: () -> Unit,
        block: (TextToSpeech) -> Unit,
    ) {
        var readyEngine: TextToSpeech? = null
        var shouldCreate = false
        synchronized(ttsLock) {
            val existing = tts
            if (existing != null && ttsReady) {
                readyEngine = existing
            } else {
                pendingTtsActions.add(PendingTtsAction(utteranceId, block, onFail))
                if (!ttsInitializing) {
                    ttsInitializing = true
                    shouldCreate = true
                }
            }
        }
        readyEngine?.let {
            block(it)
            return
        }
        if (!shouldCreate) return

        lateinit var created: TextToSpeech
        created = TextToSpeech(reactApplicationContext) { status ->
            UiThreadUtil.runOnUiThread {
                val queued: List<PendingTtsAction>
                val readyEngineRef: TextToSpeech?
                synchronized(ttsLock) {
                    ttsInitializing = false
                    if (status == TextToSpeech.SUCCESS && tts === created) {
                        ttsReady = true
                        readyEngineRef = created
                    } else {
                        ttsReady = false
                        readyEngineRef = null
                        if (tts === created) {
                            tts = null
                        }
                    }
                    queued = pendingTtsActions.toList()
                    pendingTtsActions.clear()
                }

                if (readyEngineRef != null) {
                    readyEngineRef.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(utteranceId: String?) {
                            val id = utteranceId ?: return
                            val meta = chunkMeta[id]
                            if (meta == null || meta.isFirst) {
                                emitType("tts_start") { putString("utteranceId", meta?.rootId ?: id) }
                            }
                        }

                        override fun onDone(utteranceId: String?) {
                            handleTtsTerminal(utteranceId, isError = false, interrupted = false)
                        }

                        @Deprecated("Deprecated in Java")
                        override fun onError(utteranceId: String?) {
                            handleTtsTerminal(utteranceId, isError = true, interrupted = false)
                        }

                        override fun onError(utteranceId: String?, errorCode: Int) {
                            handleTtsTerminal(utteranceId, isError = true, interrupted = false)
                        }

                        override fun onStop(utteranceId: String?, interrupted: Boolean) {
                            handleTtsTerminal(utteranceId, isError = false, interrupted = true)
                        }

                        override fun onRangeStart(utteranceId: String?, start: Int, end: Int, frame: Int) {
                            val id = utteranceId ?: return
                            val meta = chunkMeta[id]
                            val rootId = meta?.rootId ?: id
                            val offset = meta?.offset ?: 0
                            emitType("tts_range") {
                                putString("utteranceId", rootId)
                                putInt("start", start + offset)
                                putInt("end", end + offset)
                            }
                        }
                    })
                    queued.forEach { action ->
                        try {
                            action.onReady(readyEngineRef)
                        } catch (_: Exception) {
                            action.onFail()
                        }
                    }
                } else {
                    try {
                        created.shutdown()
                    } catch (_: Exception) {
                    }
                    queued.forEach { it.onFail() }
                }
            }
        }

        synchronized(ttsLock) {
            tts = created
        }
    }

    private fun splitForTts(text: String, maxLen: Int): List<Pair<Int, String>> {
        if (text.length <= maxLen) return listOf(0 to text)
        val chunks = mutableListOf<Pair<Int, String>>()
        var start = 0
        while (start < text.length) {
            val endLimit = min(text.length, start + maxLen)
            if (endLimit == text.length) {
                chunks.add(start to text.substring(start))
                break
            }
            var splitAt = -1
            for (i in endLimit downTo start + max(1, maxLen / 2)) {
                val ch = text[i - 1]
                if (ch == '.' || ch == '!' || ch == '?' || ch == '\n') {
                    splitAt = i
                    break
                }
            }
            if (splitAt == -1) {
                for (i in endLimit downTo start + max(1, maxLen / 2)) {
                    if (text[i - 1].isWhitespace()) {
                        splitAt = i
                        break
                    }
                }
            }
            if (splitAt <= start) splitAt = endLimit
            chunks.add(start to text.substring(start, splitAt))
            start = splitAt
            while (start < text.length && text[start].isWhitespace()) {
                start++
            }
        }
        return chunks
    }

    private fun stopTtsInternal() {
        val droppedIds = mutableListOf<String>()
        synchronized(ttsLock) {
            val iter = pendingTtsActions.iterator()
            while (iter.hasNext()) {
                val action = iter.next()
                val uid = action.utteranceId
                if (uid != null) {
                    droppedIds.add(uid)
                    iter.remove()
                }
            }
        }
        chunkMeta.clear()
        try {
            tts?.stop()
        } catch (_: Exception) {
        }
        abandonAudioFocus()
        droppedIds.forEach { rootId ->
            if (finishedUtterances.add(rootId)) {
                emitType("tts_done") {
                    putString("utteranceId", rootId)
                    putBoolean("interrupted", true)
                }
            }
        }
    }

    @ReactMethod
    fun speak(text: String, options: ReadableMap?, promise: Promise) {
        val rate = if (options?.hasKey("rate") == true) options.getDouble("rate").toFloat() else 1f
        val pitch = if (options?.hasKey("pitch") == true) options.getDouble("pitch").toFloat() else 1f
        val voiceName = if (options?.hasKey("voiceName") == true) options.getString("voiceName") else null
        val queue = options?.hasKey("queue") == true && options.getBoolean("queue")
        // The language of the words, when it isn't English: "te-IN".
        val language = if (options?.hasKey("language") == true) options.getString("language") else null
        val utteranceId = if (options?.hasKey("utteranceId") == true) {
            options.getString("utteranceId") ?: "mobileagent_tts"
        } else {
            "mobileagent_tts"
        }

        val emitFail = {
            if (finishedUtterances.add(utteranceId)) {
                if (chunkMeta.isEmpty()) abandonAudioFocus()
                emitType("tts_error") { putString("utteranceId", utteranceId) }
            }
        }

        UiThreadUtil.runOnUiThread {
            try {
                finishedUtterances.remove(utteranceId)
                withTts(
                    utteranceId = utteranceId,
                    onFail = emitFail,
                ) { engine ->
                    var voiceSet = false
                    if (!language.isNullOrBlank()) {
                        val wanted = Locale.forLanguageTag(language)
                        val best = engine.voices.orEmpty()
                            .filter { it.locale.language == wanted.language && !it.isNetworkConnectionRequired && !it.features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) }
                            .maxWithOrNull(compareBy<Voice>({ it.name == voiceName }, { it.locale == wanted }, { it.quality }))
                        if (best == null) {
                            // No voice for it on the phone: silence is better than an English voice spelling it out.
                            emitFail()
                            return@withTts
                        }
                        engine.voice = best
                        voiceSet = true
                    }
                    if (!voiceSet && !voiceName.isNullOrBlank()) {
                        val match = engine.voices?.firstOrNull { it.name == voiceName }
                        if (match != null) {
                            engine.voice = match
                            voiceSet = true
                        }
                    }
                    if (!voiceSet) {
                        val res = engine.setLanguage(Locale.getDefault())
                        if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                            engine.setLanguage(Locale.US)
                        }
                    }
                    // Private by design: a "server" voice would send the reply's
                    // text to the internet to be spoken. Always use one on the phone.
                    keepVoiceOnDevice(engine)
                    engine.setSpeechRate(max(0.3f, min(2.5f, rate)))
                    engine.setPitch(max(0.5f, min(2f, pitch)))

                    requestAudioFocus(forRecording = false)
                    val maxLen = max(400, min(TextToSpeech.getMaxSpeechInputLength(), 3500))
                    val chunks = splitForTts(text, maxLen)
                    cleanupChunksForRoot(utteranceId)
                    if (finishedUtterances.size > 64) {
                        finishedUtterances.clear()
                    }

                    val params = Bundle().apply {
                        @Suppress("DEPRECATION")
                        putString(TextToSpeech.Engine.KEY_FEATURE_EMBEDDED_SYNTHESIS, "true")
                    }

                    for ((idx, pair) in chunks.withIndex()) {
                        val (offset, chunkText) = pair
                        val chunkId = if (chunks.size == 1) utteranceId else "${utteranceId}_c$idx"
                        chunkMeta[chunkId] = ChunkMeta(
                            rootId = utteranceId,
                            offset = offset,
                            isFirst = idx == 0,
                            isLast = idx == chunks.lastIndex,
                        )
                        val mode = if (idx == 0 && !queue) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD
                        var speakRes = engine.speak(chunkText, mode, params, chunkId)
                        if (speakRes != TextToSpeech.SUCCESS && engine.voice?.isNetworkConnectionRequired == false) {
                            speakRes = engine.speak(chunkText, mode, Bundle(), chunkId)
                        }
                        if (speakRes != TextToSpeech.SUCCESS) {
                            cleanupChunksForRoot(utteranceId)
                            emitFail()
                            break
                        }
                    }
                }
                promise.resolve(true)
            } catch (e: Exception) {
                emitFail()
                promise.reject("TTS_ERROR", e.message, e)
            }
        }
    }

    /** Swap a network voice for the best on-phone voice of the same language (or offline English). */
    @Suppress("DEPRECATION")
    private fun keepVoiceOnDevice(engine: TextToSpeech) {
        try {
            val current = engine.voice
            if (current != null &&
                !current.isNetworkConnectionRequired &&
                !current.features.contains(TextToSpeech.Engine.KEY_FEATURE_NETWORK_SYNTHESIS)
            ) {
                return
            }
            val installedOffline = engine.voices.orEmpty().filter {
                !it.isNetworkConnectionRequired &&
                    !it.features.contains(TextToSpeech.Engine.KEY_FEATURE_NETWORK_SYNTHESIS) &&
                    !it.features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)
            }
            val lang = current?.locale?.language ?: Locale.getDefault().language
            val sameLang = installedOffline.filter { it.locale.language == lang }
            val best = sameLang.filter { it.locale == current?.locale }.maxByOrNull { it.quality }
                ?: sameLang.maxByOrNull { it.quality }
                ?: installedOffline.filter { it.locale.language == "en" }.maxByOrNull { it.quality }
                ?: installedOffline.maxByOrNull { it.quality }
            if (best != null) engine.voice = best
        } catch (_: Exception) {
        }
    }

    /** Android's page to add voices; its text-to-speech settings when there is none. */
    @ReactMethod
    fun addVoices(promise: Promise) {
        for (action in listOf(TextToSpeech.Engine.ACTION_INSTALL_TTS_DATA, "com.android.settings.TTS_SETTINGS")) {
            try {
                reactApplicationContext.startActivity(android.content.Intent(action).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
                promise.resolve(true)
                return
            } catch (_: Exception) {
            }
        }
        promise.resolve(false)
    }

    @ReactMethod
    fun stopSpeaking(promise: Promise) {
        UiThreadUtil.runOnUiThread {
            stopTtsInternal()
            promise.resolve(true)
        }
    }

    private fun voiceSortBucket(v: Voice, defaultTag: String, defaultLang: String): Int {
        val tag = v.locale.toLanguageTag()
        val lang = v.locale.language.lowercase(Locale.ROOT)
        return when {
            tag.equals(defaultTag, ignoreCase = true) -> 0
            lang == defaultLang.lowercase(Locale.ROOT) -> 1
            tag.equals("en-IN", ignoreCase = true) -> 2
            tag.equals("en-US", ignoreCase = true) -> 3
            tag.equals("en-GB", ignoreCase = true) -> 4
            lang == "en" -> 5
            lang in INDIAN_LANGS -> 6
            else -> 7
        }
    }

    @ReactMethod
    fun listVoices(promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                withTts(
                    utteranceId = null,
                    onFail = { promise.resolve(Arguments.createArray()) },
                ) { engine ->
                    val arr = Arguments.createArray()
                    val defaultLocale = Locale.getDefault()
                    val defaultTag = defaultLocale.toLanguageTag()
                    val defaultLang = defaultLocale.language
                    val voices: Set<Voice> = engine.voices ?: emptySet()
                    voices
                        .filter { !it.features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) }
                        .sortedWith(
                            compareBy<Voice> { voiceSortBucket(it, defaultTag, defaultLang) }
                                .thenBy { it.locale.toLanguageTag() }
                                .thenByDescending { it.quality }
                                .thenBy { it.name },
                        )
                        .forEach { v ->
                            arr.pushMap(Arguments.createMap().apply {
                                putString("name", v.name)
                                putString("locale", v.locale.toLanguageTag())
                                putString("language", v.locale.getDisplayName(defaultLocale))
                                putInt("quality", v.quality)
                                putBoolean("offline", !v.isNetworkConnectionRequired)
                            })
                        }
                    promise.resolve(arr)
                }
            } catch (_: Exception) {
                promise.resolve(Arguments.createArray())
            }
        }
    }

    override fun invalidate() {
        stopInternal()
        cancelRecognizerSyncIfNeeded()
        stopTtsInternal()
        val leftoverActions: List<PendingTtsAction>
        synchronized(ttsLock) {
            leftoverActions = pendingTtsActions.toList()
            pendingTtsActions.clear()
            try {
                tts?.shutdown()
            } catch (_: Exception) {
            }
            tts = null
            ttsReady = false
            ttsInitializing = false
        }
        leftoverActions.forEach { it.onFail() }
        abandonAudioFocus()
        super.invalidate()
    }
}
