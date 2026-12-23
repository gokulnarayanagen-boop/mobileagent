package com.mobileagent.agent

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.BufferedInputStream
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.URI
import kotlin.concurrent.thread

class MeshWireTest {
    /** Another device that answers once, and what it was told. */
    private fun other(answer: MeshWire.Answer, use: (URI) -> Unit): Pair<MeshWire.Head?, ByteArray> {
        var head: MeshWire.Head? = null
        val body = ByteArrayOutputStream()
        ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { server ->
            val t = thread {
                server.accept().use { s ->
                    val input = BufferedInputStream(s.getInputStream())
                    head = MeshWire.readHead(input)
                    MeshWire.copyExactly(input, body, head!!.length)
                    MeshWire.write(s.getOutputStream(), answer)
                }
            }
            use(URI("http://127.0.0.1:${server.localPort}/file"))
            t.join(5_000)
        }
        return head to body.toByteArray()
    }

    @Test
    fun `a file goes over whole, with its name in any language`() {
        val file = ByteArray(300_000) { (it * 7).toByte() }
        val (head, got) = other(MeshWire.Answer(200, """{"ok":true}""")) { uri ->
            val said = MeshWire.call(uri, "POST", "tok", mapOf("X-Name" to MeshWire.pack("నా రెజ్యూమె (1).pdf")), file.size.toLong(), body = { it.write(file) }) { status, _, input ->
                status to String(MeshWire.readAll(input, 1000))
            }
            assertEquals(200 to """{"ok":true}""", said)
        }
        assertEquals("Bearer tok", head!!.headers["authorization"])
        assertEquals("నా రెజ్యూమె (1).pdf", MeshWire.unpack(head.headers["x-name"]))
        assertArrayEquals(file, got)
    }

    @Test
    fun `a picture comes back as it was, with what is said about it`() {
        val picture = ByteArray(90_000) { (it % 251).toByte() }
        other(MeshWire.Answer(200, bytes = picture, headers = mapOf("X-W" to "2000"))) { uri ->
            MeshWire.call(uri, "GET", null) { status, headers, input ->
                assertEquals(200, status)
                assertEquals("2000", headers["x-w"])
                assertArrayEquals(picture, MeshWire.readAll(input, 100_000))
            }
        }
    }

    @Test
    fun `nothing in a header can start a new one`() {
        val (head, _) = other(MeshWire.Answer(204)) { uri ->
            MeshWire.call(uri, "GET", "a\r\nX-Evil: 1", mapOf("X-Last" to "b\r\nX-Bad: 1")) { status, _, _ -> assertEquals(204, status) }
        }
        assertNull(head!!.headers["x-evil"])
        assertNull(head.headers["x-bad"])
    }

    @Test
    fun `only devices on the own network are called`() {
        assertThrows(SecurityException::class.java) { MeshWire.call(URI("http://8.8.8.8:43127/screen"), "GET", "t") { _, _, _ -> } }
    }

    @Test
    fun `a file that breaks off is noticed`() {
        assertFalse(MeshWire.copyExactly(ByteArrayInputStream(ByteArray(10)), ByteArrayOutputStream(), 11))
        assertTrue(MeshWire.copyExactly(ByteArrayInputStream(ByteArray(12)), ByteArrayOutputStream(), 11))
        assertNull(MeshWire.readHead(ByteArrayInputStream("GET /scr".toByteArray())))
    }

    @Test
    fun `file names from another device are made safe`() {
        assertEquals("resume.pdf", MeshWire.cleanName("../../data/resume.pdf"))
        assertEquals("resume.pdf", MeshWire.cleanName("C:\\Users\\me\\resume.pdf"))
        assertEquals("env", MeshWire.cleanName(".env"))
        assertEquals("a b.txt", MeshWire.cleanName("a\n b?.txt\u202E"))
        assertEquals("file", MeshWire.cleanName("/.."))
        val long = MeshWire.cleanName("x".repeat(300) + ".jpeg")
        assertEquals(120, long.length)
        assertTrue(long.endsWith(".jpeg"))
    }

    @Test
    fun `touches are places on the screen`() {
        assertEquals(listOf(0.5f to 0.25f), MeshWire.pointsOf(listOf(0.5, 0.25)))
        assertEquals(2, MeshWire.pointsOf(listOf(0.5, 0.8, 0.5, 0.2))!!.size)
        assertNull(MeshWire.pointsOf(listOf(0.5)))
        assertNull(MeshWire.pointsOf(listOf(0.5, 1.2)))
        assertNull(MeshWire.pointsOf(listOf(Double.NaN, 0.2)))
    }
}
