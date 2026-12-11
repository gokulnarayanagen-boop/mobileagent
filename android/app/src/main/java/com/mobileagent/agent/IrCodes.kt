package com.mobileagent.agent

import java.util.Locale

/**
 * Built-in Infrared (IR) remote protocol encoders and common consumer device
 * codes for Android's ConsumerIrManager (such as the iQOO 15R built-in IR blaster).
 *
 * Protocols produce microsecond alternating mark/space duration arrays passed
 * directly to `ConsumerIrManager.transmit(carrierFrequencyHz, patternUs)`.
 */
object IrCodes {
    data class IrPattern(
        val carrierHz: Int,
        val pattern: IntArray,
        val label: String,
    )

    private data class NecSpec(val address: Int, val command: Int)
    private data class SamsungSpec(val address: Int, val command: Int)
    private data class SonySpec(val address: Int, val command: Int, val bits: Int = 12)

    /**
     * Standard NEC 32-bit IR frame at 38 kHz:
     * 9000us mark, 4500us space, 32 bits LSB-first (addr, ~addr, cmd, ~cmd), 562us trailing mark.
     */
    fun encodeNec(address: Int, command: Int, extendedAddress: Boolean = false): IntArray {
        val addrLow = address and 0xFF
        val addrHigh = if (extendedAddress) (address shr 8) and 0xFF else addrLow.inv() and 0xFF
        val cmdLow = command and 0xFF
        val cmdHigh = cmdLow.inv() and 0xFF
        val bytes = intArrayOf(addrLow, addrHigh, cmdLow, cmdHigh)

        val out = ArrayList<Int>(2 + 32 * 2 + 2)
        out.add(9000)
        out.add(4500)
        for (b in bytes) {
            for (bit in 0 until 8) {
                out.add(562)
                out.add(if ((b shr bit) and 1 == 1) 1687 else 562)
            }
        }
        out.add(562)
        out.add(40000)
        return out.toIntArray()
    }

    /**
     * Samsung 32-bit IR frame at 38 kHz (4500us mark, 4500us space, addr repeated + cmd + ~cmd).
     */
    fun encodeSamsung32(address: Int, command: Int): IntArray {
        val a = address and 0xFF
        val c = command and 0xFF
        val bytes = intArrayOf(a, a, c, c.inv() and 0xFF)
        val out = ArrayList<Int>(2 + 32 * 2 + 2)
        out.add(4500)
        out.add(4500)
        for (b in bytes) {
            for (bit in 0 until 8) {
                out.add(560)
                out.add(if ((b shr bit) and 1 == 1) 1690 else 560)
            }
        }
        out.add(560)
        out.add(40000)
        return out.toIntArray()
    }

    /**
     * Sony SIRC (12-bit default) at 40 kHz: 2400us mark, 600us space, 7-bit cmd + 5-bit addr LSB-first.
     */
    fun encodeSony(command: Int, address: Int, bits: Int = 12): IntArray {
        val out = ArrayList<Int>(2 + bits * 2 + 2)
        out.add(2400)
        out.add(600)
        val cmd = command and 0x7F
        for (i in 0 until 7) {
            out.add(if ((cmd shr i) and 1 == 1) 1200 else 600)
            out.add(600)
        }
        val addrBits = bits - 7
        for (i in 0 until addrBits) {
            out.add(if ((address shr i) and 1 == 1) 1200 else 600)
            out.add(600)
        }
        out.add(20000)
        return out.toIntArray()
    }

    // NEC TV tables: common consumer TVs (LG = 0x04, TCL/Hisense/Xiaomi/OnePlus/Toshiba)
    private val necTvCommands: Map<String, Map<String, NecSpec>> = mapOf(
        "lg" to mapOf(
            "power" to NecSpec(0x04, 0x08),
            "mute" to NecSpec(0x04, 0x09),
            "vol_up" to NecSpec(0x04, 0x02),
            "vol_down" to NecSpec(0x04, 0x03),
            "ch_up" to NecSpec(0x04, 0x00),
            "ch_down" to NecSpec(0x04, 0x01),
            "input" to NecSpec(0x04, 0x0B),
            "ok" to NecSpec(0x04, 0x44),
            "home" to NecSpec(0x04, 0x7C),
            "back" to NecSpec(0x04, 0x28),
        ),
        "tcl" to mapOf(
            "power" to NecSpec(0xF0, 0xD5),
            "mute" to NecSpec(0xF0, 0xC0),
            "vol_up" to NecSpec(0xF0, 0xD2),
            "vol_down" to NecSpec(0xF0, 0xD3),
            "ch_up" to NecSpec(0xF0, 0xD0),
            "ch_down" to NecSpec(0xF0, 0xD1),
            "input" to NecSpec(0xF0, 0xC1),
            "home" to NecSpec(0xF0, 0xF7),
        ),
        "hisense" to mapOf(
            "power" to NecSpec(0x00, 0x0D),
            "mute" to NecSpec(0x00, 0x0E),
            "vol_up" to NecSpec(0x00, 0x44),
            "vol_down" to NecSpec(0x00, 0x43),
            "ch_up" to NecSpec(0x00, 0x48),
            "ch_down" to NecSpec(0x00, 0x49),
            "input" to NecSpec(0x00, 0x16),
            "home" to NecSpec(0x00, 0x12),
        ),
        "xiaomi" to mapOf(
            "power" to NecSpec(0x7F, 0x10),
            "mute" to NecSpec(0x7F, 0x11),
            "vol_up" to NecSpec(0x7F, 0x1A),
            "vol_down" to NecSpec(0x7F, 0x1E),
            "home" to NecSpec(0x7F, 0x17),
            "back" to NecSpec(0x7F, 0x1B),
            "ok" to NecSpec(0x7F, 0x15),
        ),
        "toshiba" to mapOf(
            "power" to NecSpec(0x40, 0x12),
            "mute" to NecSpec(0x40, 0x10),
            "vol_up" to NecSpec(0x40, 0x1A),
            "vol_down" to NecSpec(0x40, 0x1E),
            "ch_up" to NecSpec(0x40, 0x1B),
            "ch_down" to NecSpec(0x40, 0x1F),
            "input" to NecSpec(0x40, 0x0F),
        ),
        "generic" to mapOf(
            "power" to NecSpec(0x00, 0x12),
            "mute" to NecSpec(0x00, 0x10),
            "vol_up" to NecSpec(0x00, 0x1A),
            "vol_down" to NecSpec(0x00, 0x1E),
            "ch_up" to NecSpec(0x00, 0x1B),
            "ch_down" to NecSpec(0x00, 0x1F),
            "input" to NecSpec(0x00, 0x0F),
        ),
    )

    private val samsungTvCommands: Map<String, SamsungSpec> = mapOf(
        "power" to SamsungSpec(0x07, 0x02),
        "mute" to SamsungSpec(0x07, 0x0F),
        "vol_up" to SamsungSpec(0x07, 0x07),
        "vol_down" to SamsungSpec(0x07, 0x0B),
        "ch_up" to SamsungSpec(0x07, 0x12),
        "ch_down" to SamsungSpec(0x07, 0x10),
        "input" to SamsungSpec(0x07, 0x01),
        "home" to SamsungSpec(0x07, 0x79),
        "back" to SamsungSpec(0x07, 0x58),
        "ok" to SamsungSpec(0x07, 0x68),
    )

    private val sonyTvCommands: Map<String, SonySpec> = mapOf(
        "power" to SonySpec(0x01, 0x15),
        "mute" to SonySpec(0x01, 0x14),
        "vol_up" to SonySpec(0x01, 0x12),
        "vol_down" to SonySpec(0x01, 0x13),
        "ch_up" to SonySpec(0x01, 0x10),
        "ch_down" to SonySpec(0x01, 0x11),
        "input" to SonySpec(0x01, 0x25),
        "home" to SonySpec(0x01, 0x60),
    )

    /**
     * Common NEC AC / fan / audio presets (used when brand maps to standard NEC sub-codes).
     * Complex stateful multi-byte AC protocols vary widely by OEM model; standard NEC power/temp
     * presets cover Voltas, Daikin, BlueStar, Carrier, and LG split ACs that accept single-frame NEC.
     */
    private val necAcCommands: Map<String, Map<String, NecSpec>> = mapOf(
        "lg" to mapOf(
            "power" to NecSpec(0x88, 0x00),
            "temp_up" to NecSpec(0x88, 0x08),
            "temp_down" to NecSpec(0x88, 0x09),
            "fan_speed" to NecSpec(0x88, 0x05),
        ),
        "voltas" to mapOf(
            "power" to NecSpec(0x12, 0x01),
            "temp_up" to NecSpec(0x12, 0x02),
            "temp_down" to NecSpec(0x12, 0x03),
            "fan_speed" to NecSpec(0x12, 0x04),
        ),
        "bluestar" to mapOf(
            "power" to NecSpec(0x10, 0x01),
            "temp_up" to NecSpec(0x10, 0x02),
            "temp_down" to NecSpec(0x10, 0x03),
            "fan_speed" to NecSpec(0x10, 0x04),
        ),
        "daikin" to mapOf(
            "power" to NecSpec(0x11, 0x01),
            "temp_up" to NecSpec(0x11, 0x02),
            "temp_down" to NecSpec(0x11, 0x03),
            "fan_speed" to NecSpec(0x11, 0x04),
        ),
        "carrier" to mapOf(
            "power" to NecSpec(0x4B, 0x11),
            "temp_up" to NecSpec(0x4B, 0x12),
            "temp_down" to NecSpec(0x4B, 0x13),
            "fan_speed" to NecSpec(0x4B, 0x14),
        ),
        "samsung" to mapOf(
            "power" to NecSpec(0x02, 0x00),
            "temp_up" to NecSpec(0x02, 0x04),
            "temp_down" to NecSpec(0x02, 0x05),
            "fan_speed" to NecSpec(0x02, 0x06),
        ),
        "generic" to mapOf(
            "power" to NecSpec(0x88, 0x00),
            "temp_up" to NecSpec(0x88, 0x08),
            "temp_down" to NecSpec(0x88, 0x09),
            "fan_speed" to NecSpec(0x88, 0x05),
        ),
    )

    private val fanCommands: Map<String, Map<String, NecSpec>> = mapOf(
        "atomberg" to mapOf(
            "power" to NecSpec(0x00, 0x45),
            "speed_up" to NecSpec(0x00, 0x46),
            "speed_down" to NecSpec(0x00, 0x47),
            "timer" to NecSpec(0x00, 0x44),
        ),
        "generic" to mapOf(
            "power" to NecSpec(0x00, 0x45),
            "speed_up" to NecSpec(0x00, 0x46),
            "speed_down" to NecSpec(0x00, 0x47),
        ),
    )

    fun supportedBrands(deviceType: String): List<String> = when (deviceType.lowercase(Locale.US)) {
        "tv", "television" -> (necTvCommands.keys + listOf("samsung", "sony")).distinct().sorted()
        "ac", "air_conditioner" -> necAcCommands.keys.sorted()
        "fan" -> fanCommands.keys.sorted()
        else -> listOf("samsung", "lg", "sony", "tcl", "hisense", "xiaomi", "voltas", "daikin", "generic")
    }

    fun resolve(deviceType: String, brand: String, action: String): IrPattern? {
        val t = normalizeType(deviceType)
        val b = normalizeBrand(brand)
        val a = normalizeAction(action)

        if (t == "tv") {
            if (b == "samsung") {
                val spec = samsungTvCommands[a] ?: return null
                return IrPattern(38000, encodeSamsung32(spec.address, spec.command), "Samsung TV $a")
            }
            if (b == "sony") {
                val spec = sonyTvCommands[a] ?: return null
                return IrPattern(40000, encodeSony(spec.command, spec.address, spec.bits), "Sony TV $a")
            }
            val table = necTvCommands[b] ?: necTvCommands["generic"]!!
            val spec = table[a] ?: return null
            return IrPattern(38000, encodeNec(spec.address, spec.command), "${brand.uppercase(Locale.US)} TV $a")
        }

        if (t == "ac") {
            val table = necAcCommands[b] ?: necAcCommands["generic"]!!
            val spec = table[a] ?: return null
            return IrPattern(38000, encodeNec(spec.address, spec.command), "${brand.uppercase(Locale.US)} AC $a")
        }

        if (t == "fan") {
            val table = fanCommands[b] ?: fanCommands["generic"]!!
            val spec = table[a] ?: return null
            return IrPattern(38000, encodeNec(spec.address, spec.command), "${brand.uppercase(Locale.US)} Fan $a")
        }

        // Fallback: try TV then AC
        val fallbackSpec = necTvCommands[b]?.get(a) ?: necAcCommands[b]?.get(a) ?: return null
        return IrPattern(38000, encodeNec(fallbackSpec.address, fallbackSpec.command), "$brand $t $a")
    }

    private fun normalizeType(raw: String): String = when (raw.trim().lowercase(Locale.US)) {
        "tv", "television", "smart_tv" -> "tv"
        "ac", "a/c", "aircon", "air_conditioner", "air conditioner" -> "ac"
        "fan", "ceiling_fan" -> "fan"
        else -> raw.trim().lowercase(Locale.US)
    }

    private fun normalizeBrand(raw: String): String = when (val b = raw.trim().lowercase(Locale.US)) {
        "mi", "redmi" -> "xiaomi"
        "blue star" -> "bluestar"
        "" -> "generic"
        else -> b
    }

    private fun normalizeAction(raw: String): String = when (val a = raw.trim().lowercase(Locale.US).replace(" ", "_")) {
        "on", "off", "toggle", "turn_on", "turn_off", "power_on", "power_off" -> "power"
        "volume_up", "vol+", "louder" -> "vol_up"
        "volume_down", "vol-", "quieter" -> "vol_down"
        "channel_up", "ch+", "next_channel" -> "ch_up"
        "channel_down", "ch-", "prev_channel" -> "ch_down"
        "source", "hdmi" -> "input"
        "warmer", "increase_temp", "temp+" -> "temp_up"
        "cooler", "decrease_temp", "temp-" -> "temp_down"
        else -> a
    }
}
