package com.mobileagent.agent

import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.OutputStream
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Decodes a voice note (WhatsApp Opus, M4A, MP3, AMR…) with the phone's own
 * codecs into the 16 kHz mono 16-bit WAV that Whisper needs. Streams to disk,
 * so a long note doesn't fill memory. Nothing leaves the phone.
 */
object VoiceNoteDecoder {
    private const val OUT_RATE = 16000
    private const val TIMEOUT_US = 10_000L

    /** Give up if the codec stops producing anything for this long. */
    private const val STALL_MS = 8_000L

    class Result(val durationMs: Long, val cut: Boolean)

    fun toWav(source: File, target: File, maxMs: Long): Result {
        val extractor = MediaExtractor()
        var codec: MediaCodec? = null
        try {
            extractor.setDataSource(source.absolutePath)
            val track = (0 until extractor.trackCount).firstOrNull {
                extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
            } ?: throw IllegalStateException("No audio in the file")
            extractor.selectTrack(track)
            val format = extractor.getTrackFormat(track)
            val decoder = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!)
            codec = decoder
            decoder.configure(format, null, null, 0)
            decoder.start()

            val maxSamples = maxMs * OUT_RATE / 1000
            var written = 0L
            var cut = false
            BufferedOutputStream(FileOutputStream(target), 64 * 1024).use { out ->
                out.write(ByteArray(44)) // the header goes in at the end
                var resampler = Resampler(
                    format.getInteger(MediaFormat.KEY_SAMPLE_RATE),
                    format.getInteger(MediaFormat.KEY_CHANNEL_COUNT),
                    false,
                    out,
                )
                val info = MediaCodec.BufferInfo()
                var inputDone = false
                var lastProgress = System.currentTimeMillis()
                while (true) {
                    if (!inputDone) {
                        val i = decoder.dequeueInputBuffer(TIMEOUT_US)
                        if (i >= 0) {
                            val n = extractor.readSampleData(decoder.getInputBuffer(i)!!, 0)
                            if (n < 0) {
                                decoder.queueInputBuffer(i, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                                inputDone = true
                            } else {
                                decoder.queueInputBuffer(i, 0, n, extractor.sampleTime, 0)
                                extractor.advance()
                            }
                        }
                    }
                    val o = decoder.dequeueOutputBuffer(info, TIMEOUT_US)
                    if (o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                        val f = decoder.outputFormat
                        val isFloat = f.containsKey(MediaFormat.KEY_PCM_ENCODING) &&
                            f.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT
                        written += resampler.written
                        resampler = Resampler(
                            f.getInteger(MediaFormat.KEY_SAMPLE_RATE),
                            f.getInteger(MediaFormat.KEY_CHANNEL_COUNT),
                            isFloat,
                            out,
                        )
                        lastProgress = System.currentTimeMillis()
                    } else if (o >= 0) {
                        if (info.size > 0) {
                            val buf = decoder.getOutputBuffer(o)!!
                            buf.position(info.offset)
                            buf.limit(info.offset + info.size)
                            resampler.feed(buf.slice().order(ByteOrder.nativeOrder()))
                        }
                        decoder.releaseOutputBuffer(o, false)
                        lastProgress = System.currentTimeMillis()
                        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
                        if (written + resampler.written >= maxSamples) {
                            cut = true
                            break
                        }
                    } else if (System.currentTimeMillis() - lastProgress > STALL_MS) {
                        throw IllegalStateException("The audio decoder stopped responding")
                    }
                }
                written += resampler.written
            }
            if (written == 0L) throw IllegalStateException("The audio is empty")
            writeHeader(target, written * 2)
            return Result(written * 1000 / OUT_RATE, cut)
        } finally {
            try {
                codec?.stop()
            } catch (_: Exception) {
            }
            codec?.release()
            extractor.release()
        }
    }

    /** Mixes to mono and averages down to 16 kHz (or repeats up to it). */
    private class Resampler(
        inRate: Int,
        private val channels: Int,
        private val isFloat: Boolean,
        private val out: OutputStream,
    ) {
        private val step = OUT_RATE.toDouble() / inRate
        private var phase = 0.0
        private var sum = 0.0
        private var count = 0
        var written = 0L
            private set

        fun feed(buf: ByteBuffer) {
            val frameBytes = channels * (if (isFloat) 4 else 2)
            while (buf.remaining() >= frameBytes) {
                var v = 0.0
                for (c in 0 until channels) {
                    v += if (isFloat) buf.float * 32767.0 else buf.short.toDouble()
                }
                sum += v / channels
                count++
                phase += step
                if (phase >= 1.0) {
                    val s = (sum / count).toInt().coerceIn(-32768, 32767)
                    while (phase >= 1.0) {
                        out.write(s and 0xFF)
                        out.write((s shr 8) and 0xFF)
                        written++
                        phase -= 1.0
                    }
                    sum = 0.0
                    count = 0
                }
            }
        }
    }

    private fun writeHeader(file: File, dataBytes: Long) {
        val h = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
        h.put("RIFF".toByteArray())
        h.putInt((36 + dataBytes).toInt())
        h.put("WAVE".toByteArray())
        h.put("fmt ".toByteArray())
        h.putInt(16)
        h.putShort(1)
        h.putShort(1)
        h.putInt(OUT_RATE)
        h.putInt(OUT_RATE * 2)
        h.putShort(2)
        h.putShort(16)
        h.put("data".toByteArray())
        h.putInt(dataBytes.toInt())
        RandomAccessFile(file, "rw").use { it.write(h.array()) }
    }
}
