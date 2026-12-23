package com.mobileagent.agent

import com.google.mlkit.vision.text.Text
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

/**
 * A bill has names on the left and amounts on the right. ML Kit reads it block by
 * block, so "Total" and "262.50" end up far apart. This puts what stands side by
 * side back on one line.
 */
object RowText {
    /** Words, where they start, the middle of their height, and how tall they are. */
    data class Piece(val text: String, val x: Float, val y: Float, val height: Float)

    fun of(found: Text): String {
        val lines = found.textBlocks.flatMap { it.lines }.filter { it.cornerPoints != null }
        if (lines.isEmpty()) return found.text
        // Held a little askew: turned straight first, by the tilt most lines have.
        val tilts = lines.map {
            val c = it.cornerPoints!!
            atan2((c[1].y - c[0].y).toDouble(), (c[1].x - c[0].x).toDouble())
        }.sorted()
        val tilt = tilts[tilts.size / 2]
        val (s, k) = sin(-tilt).toFloat() to cos(-tilt).toFloat()
        return join(lines.map { line ->
            val c = line.cornerPoints!!
            val left = c[0].x * k - c[0].y * s
            val top = c[0].x * s + c[0].y * k
            val bottom = c[3].x * s + c[3].y * k
            Piece(line.text, left, (top + bottom) / 2, abs(bottom - top))
        })
    }

    fun join(pieces: List<Piece>): String {
        val rows = mutableListOf<MutableList<Piece>>()
        for (p in pieces.sortedBy { it.y }) {
            val row = rows.takeLast(3).lastOrNull { r ->
                val y = r.sumOf { it.y.toDouble() }.toFloat() / r.size
                abs(y - p.y) < 0.5f * min(p.height, r.minOf { it.height })
            }
            if (row != null) row.add(p) else rows.add(mutableListOf(p))
        }
        return rows.joinToString("\n") { r -> r.sortedBy { it.x }.joinToString("  ") { it.text.trim() } }
    }
}
