package com.mobileagent.agent

import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URI
import java.net.URLDecoder
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.Locale

/** What two of the user's own devices say to each other over the Wi-Fi: small HTTP, one answer a call. */
object MeshWire {
    private const val MOST_HEAD = 16_384

    class Head(val method: String, val path: String, val headers: Map<String, String>) {
        val length: Long get() = headers["content-length"]?.toLongOrNull()?.coerceAtLeast(0) ?: 0L
    }

    class Answer(
        val status: Int,
        val json: String? = null,
        val bytes: ByteArray? = null,
        val file: File? = null,
        val headers: Map<String, String> = emptyMap(),
    )

    private fun word(status: Int) = when (status) {
        200 -> "OK"
        204 -> "No Content"
        401 -> "Unauthorized"
        403 -> "Forbidden"
        404 -> "Not Found"
        429 -> "Too Many Requests"
        else -> if (status < 300) "OK" else "Error"
    }

    /** Names can hold any letter and spaces; a header line can't. */
    fun pack(s: String): String = URLEncoder.encode(s, "UTF-8")
    fun unpack(s: String?): String = try { URLDecoder.decode(s.orEmpty(), "UTF-8") } catch (_: IllegalArgumentException) { "" }

    /** The lines up to the first empty one. Null when the other side went away or says too much. */
    private fun lines(input: InputStream): List<String>? {
        val buf = ByteArrayOutputStream()
        var last = 0
        while (buf.size() < MOST_HEAD) {
            val b = input.read()
            if (b < 0) return null
            buf.write(b)
            last = (last shl 8) or b
            if (last == 0x0d0a0d0a) return buf.toString("ISO-8859-1").trimEnd().split("\r\n")
        }
        return null
    }

    private fun headersOf(lines: List<String>): Map<String, String> = lines.drop(1).mapNotNull { line ->
        val at = line.indexOf(':')
        if (at > 0) line.substring(0, at).trim().lowercase(Locale.US) to line.substring(at + 1).trim() else null
    }.toMap()

    fun readHead(input: InputStream): Head? {
        val lines = lines(input) ?: return null
        val parts = lines[0].split(" ")
        if (parts.size < 2) return null
        return Head(parts[0].uppercase(Locale.US), parts[1].substringBefore("?"), headersOf(lines))
    }

    fun readText(input: InputStream, length: Long, most: Int): String {
        val buf = ByteArray(length.coerceIn(0, most.toLong()).toInt())
        var got = 0
        while (got < buf.size) {
            val n = input.read(buf, got, buf.size - got)
            if (n <= 0) break
            got += n
        }
        return String(buf, 0, got, StandardCharsets.UTF_8)
    }

    fun write(out: OutputStream, answer: Answer) {
        val body = answer.bytes ?: answer.json?.toByteArray(StandardCharsets.UTF_8) ?: ByteArray(0)
        val head = buildString {
            append("HTTP/1.1 ${answer.status} ${word(answer.status)}\r\n")
            append("Content-Type: ${if (answer.json != null) "application/json; charset=utf-8" else "application/octet-stream"}\r\n")
            append("Content-Length: ${answer.file?.length() ?: body.size}\r\n")
            for ((k, v) in answer.headers) append("$k: ${plain(v)}\r\n")
            append("Connection: close\r\n\r\n")
        }
        out.write(head.toByteArray(StandardCharsets.US_ASCII))
        if (answer.file != null) answer.file.inputStream().use { it.copyTo(out, 64 * 1024) } else out.write(body)
        out.flush()
    }

    /** Nothing that could start a new header line. */
    private fun plain(v: String) = v.filter { it.code in 33..126 }

    /**
     * One call to a paired device. Release builds allow only encrypted web requests, and that
     * stays so: this talks straight to the device, and only to an address on the home network.
     */
    fun <T> call(
        uri: URI,
        method: String,
        token: String?,
        headers: Map<String, String> = emptyMap(),
        length: Long = 0,
        waitMs: Int = 20_000,
        body: ((OutputStream) -> Unit)? = null,
        onAnswer: (status: Int, headers: Map<String, String>, input: InputStream) -> T,
    ): T {
        val host = uri.host ?: throw IllegalArgumentException("Bad address")
        val address = InetAddress.getByName(host.trim('[', ']'))
        if (!address.isSiteLocalAddress && !address.isLinkLocalAddress && !address.isLoopbackAddress) {
            throw SecurityException("Only devices on your own network are allowed.")
        }
        val port = if (uri.port > 0) uri.port else 80
        Socket().use { sock ->
            sock.connect(InetSocketAddress(address, port), 5_000)
            sock.soTimeout = waitMs
            sock.tcpNoDelay = true
            val path = (uri.rawPath?.ifEmpty { "/" } ?: "/") + (uri.rawQuery?.let { "?$it" } ?: "")
            val head = buildString {
                append("$method $path HTTP/1.1\r\n")
                append("Host: $host:$port\r\n")
                if (token != null) append("Authorization: Bearer ${plain(token)}\r\n")
                for ((k, v) in headers) append("$k: ${plain(v)}\r\n")
                if (body != null) append("Content-Length: $length\r\n")
                append("Connection: close\r\n\r\n")
            }
            val out = sock.getOutputStream()
            out.write(head.toByteArray(StandardCharsets.US_ASCII))
            body?.invoke(out)
            out.flush()
            val input = BufferedInputStream(sock.getInputStream(), 64 * 1024)
            val lines = lines(input)
            val status = lines?.firstOrNull()?.split(" ")?.getOrNull(1)?.toIntOrNull()
                ?: throw IOException("The other device did not answer properly.")
            return onAnswer(status, headersOf(lines), input)
        }
    }

    /** All that is left, up to a limit. */
    fun readAll(input: InputStream, most: Int): ByteArray {
        val got = ByteArrayOutputStream()
        val buf = ByteArray(16 * 1024)
        while (true) {
            val n = input.read(buf)
            if (n < 0) return got.toByteArray()
            got.write(buf, 0, n)
            if (got.size() > most) throw IOException("Answer too large")
        }
    }

    /** Exactly this many bytes; false when the connection broke off before the end. */
    fun copyExactly(input: InputStream, out: OutputStream, length: Long): Boolean {
        val buf = ByteArray(64 * 1024)
        var left = length
        while (left > 0) {
            val n = input.read(buf, 0, minOf(buf.size.toLong(), left).toInt())
            if (n < 0) return false
            out.write(buf, 0, n)
            left -= n
        }
        return true
    }

    /** A file name from another device, made safe: no folders, no hidden files, not too long. */
    fun cleanName(raw: String): String {
        val name = raw.substringAfterLast('/').substringAfterLast('\\')
            .filter { it.code >= 32 && it !in ":*?\"<>|" && !Character.isISOControl(it) && Character.getType(it) != Character.FORMAT.toInt() }
            .trim().trimStart('.').trim()
        if (name.isEmpty()) return "file"
        if (name.length <= 120) return name
        val ext = name.substringAfterLast('.', "").take(10)
        return if (ext.isEmpty()) name.take(120) else "${name.substringBeforeLast('.').take(119 - ext.length)}.$ext"
    }

    /** Where on the screen, from 0 to 1, as x1, y1, x2, y2… Null when it isn't a touch. */
    fun pointsOf(raw: List<Double>): List<Pair<Float, Float>>? {
        if (raw.size < 2 || raw.size % 2 != 0 || raw.size > 128 || raw.any { it.isNaN() || it < 0 || it > 1 }) return null
        return raw.chunked(2).map { (x, y) -> x.toFloat() to y.toFloat() }
    }
}
