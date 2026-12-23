package com.mobileagent

import com.mobileagent.agent.RowText
import com.mobileagent.agent.RowText.Piece
import org.junit.Assert.assertEquals
import org.junit.Test

class RowTextTest {
    @Test
    fun amountsStandBesideTheirNames() {
        val text = RowText.join(
            listOf(
                Piece("Masala dosa", 10f, 100f, 20f), Piece("Coffee", 10f, 130f, 20f), Piece("Total", 10f, 175f, 24f),
                Piece("120.00", 300f, 103f, 20f), Piece("40.00", 310f, 128f, 20f), Piece("160.00", 300f, 178f, 26f),
                Piece("2", 220f, 99f, 18f),
            ),
        )
        assertEquals("Masala dosa  2  120.00\nCoffee  40.00\nTotal  160.00", text)
    }

    @Test
    fun linesCloseTogetherStayApart() {
        assertEquals("a\nb", RowText.join(listOf(Piece("a", 0f, 10f, 14f), Piece("b", 0f, 22f, 14f))))
    }
}
