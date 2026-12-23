package com.mobileagent.agent

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class PhoneFilesTest {
    @get:Rule
    val tmp = TemporaryFolder()

    private fun zip(vararg parts: Pair<String, String>) = ByteArrayOutputStream().also { out ->
        ZipOutputStream(out).use { z -> parts.forEach { (name, text) -> z.putNextEntry(ZipEntry(name)); z.write(text.toByteArray()); z.closeEntry() } }
    }.toByteArray().inputStream()

    @Test
    fun namesAreFoundHoweverTheyAreSplit() {
        val wish = FileWish(listOf("pancard", "resu"), setOf("pdf", "docx"))
        assertTrue(wish.fits("Pan-Card (1).PDF", 1))
        assertTrue(wish.fits("My_Résumé.docx", 1))
        assertFalse(wish.fits("resume.apk", 1))
        assertFalse(wish.fits(".resume.pdf", 1))
        assertFalse(wish.fits("invoice.pdf", 1))
        assertTrue(FileWish(emptyList(), setOf("pdf"), since = 10, until = 20).fits("a.pdf", 10))
        assertFalse(FileWish(emptyList(), setOf("pdf"), since = 10, until = 20).fits("a.pdf", 20))
    }

    @Test
    fun walksFoldersButNotHiddenOnes() {
        File(tmp.root, "a/b").mkdirs()
        File(tmp.root, ".trash").mkdirs()
        File(tmp.root, "a/b/Resume.pdf").writeText("x")
        File(tmp.root, "a/Resume.jpg").writeText("x")
        File(tmp.root, ".trash/Resume old.pdf").writeText("x")
        val found = linkedMapOf<String, PhoneFile>()
        PhoneFiles.walk(tmp.root, FileWish(listOf("resume"), setOf("pdf")), System.currentTimeMillis() + 5000, found)
        assertEquals(listOf("Resume.pdf"), found.values.map { it.name })
        val late = linkedMapOf<String, PhoneFile>()
        PhoneFiles.walk(tmp.root, FileWish(emptyList(), emptySet()), System.currentTimeMillis() - 1, late)
        assertEquals(0, late.size)
    }

    @Test
    fun photosByDateAndFolder() {
        val dcim = "/storage/emulated/0/DCIM/Camera/IMG_1.jpg"
        val shot = "/storage/emulated/0/Pictures/Screenshots/Screenshot_1.png"
        val chat = "/storage/emulated/0/Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Images/IMG-WA1.jpg"
        assertTrue(PhotoWish("").fits(dcim, "Camera", 5))
        assertTrue(PhotoWish("").fits(chat, "WhatsApp Images", 5))
        assertFalse(PhotoWish("").fits(shot, "Screenshots", 5))
        assertTrue(PhotoWish("screenshots").fits(shot, "Screenshots", 5))
        assertTrue(PhotoWish("screenshots").fits("/storage/emulated/0/DCIM/Screenshots/a.jpg", "Screenshots", 5))
        assertTrue(PhotoWish("camera").fits(dcim, "Camera", 5))
        assertFalse(PhotoWish("camera").fits(chat, "WhatsApp Images", 5))
        assertTrue(PhotoWish("whatsapp").fits(chat, "WhatsApp Images", 5))
        assertTrue(PhotoWish("goa trip").fits("/storage/emulated/0/Pictures/Goa Trip/1.jpg", "Goa Trip", 5))
        assertFalse(PhotoWish("goa").fits(dcim, "Camera", 5))
        assertTrue(PhotoWish("trip").fits("/storage/emulated/0/Pictures/MyGoaTrip2025/1.jpg", "MyGoaTrip2025", 5))
        assertTrue(PhotoWish("2025").fits("/storage/emulated/0/Pictures/MyGoaTrip2025/1.jpg", "MyGoaTrip2025", 5))
        assertFalse(PhotoWish("cat").fits("/storage/emulated/0/Pictures/Education/1.jpg", "Education", 5))
        assertTrue(PhotoWish("", since = 5, until = 6).fits(dcim, "Camera", 5))
        assertFalse(PhotoWish("", since = 5, until = 6).fits(dcim, "Camera", 6))
        // Hidden ones, such as other people's statuses, stay hidden.
        assertFalse(PhotoWish("whatsapp").fits("/storage/emulated/0/Android/media/com.whatsapp/WhatsApp/Media/.Statuses/a.jpg", ".Statuses", 5))
        assertFalse(PhotoWish("").fits("/data/data/com.mobileagent/files/attachments/img.jpg", "", 5))
    }

    @Test
    fun onlySharedStorage() {
        assertTrue(PhoneFiles.isShared("/storage/emulated/0/Download/a.pdf"))
        assertTrue(PhoneFiles.isShared("/storage/1A2B-3C4D/Docs/a.pdf"))
        assertTrue(PhoneFiles.isShared("/storage/emulated/0/Android/media/com.whatsapp/WhatsApp/Media/WhatsApp Documents/a.pdf"))
        assertFalse(PhoneFiles.isShared("/storage/emulated/0/Android/data/com.other/files/a.pdf"))
        assertFalse(PhoneFiles.isShared("/data/data/com.mobileagent/files/chats.json"))
        assertFalse(PhoneFiles.isShared("/data/user/0/com.mobileagent/databases/a.db"))
        assertFalse(PhoneFiles.isShared("/storage/emulated/0/"))
    }

    @Test
    fun wordFilesAsText() {
        val xml = "<?xml version=\"1.0\"?><w:document><w:body><w:p><w:r><w:t>Asha &amp; Co</w:t></w:r></w:p>" +
            "<w:p><w:r><w:t xml:space=\"preserve\">Skills:</w:t><w:tab/><w:t>Kotlin</w:t></w:r></w:p></w:body></w:document>"
        assertEquals("Asha & Co\nSkills:\tKotlin", PhoneFiles.docxText(zip("[Content_Types].xml" to "<a/>", "word/document.xml" to xml)))
        assertNull(PhoneFiles.docxText(zip("other.xml" to "<a/>")))
        assertNull(PhoneFiles.docxText("not a zip".byteInputStream()))
    }
}
