package com.dropwave.app.music

import android.content.Context
import android.media.audiofx.BassBoost
import android.media.audiofx.Equalizer
import android.util.Log
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import org.json.JSONObject
import kotlin.math.ln

/**
 * Equalizer and bass boost on DropWave's own player only (Android has no system-wide EQ). Some
 * phones refuse audio effects, or refuse one of them: every call is guarded, and the page hides
 * what isn't [supported].
 *
 * Presets are defined on five reference frequencies and mapped onto whatever bands this phone's
 * equalizer has, so "Bass" sounds like bass on a 5-band and on a 10-band EQ alike.
 */
class EqualizerFx(private val ctx: Context) {
    private var eq: Equalizer? = null
    private var bass: BassBoost? = null

    var enabled = false; private set
    var preset = "flat"; private set
    private var levels = IntArray(0) // millibels, one per band
    private var bassStrength = 0 // 0..1000

    val supported get() = eq != null

    init { load() }

    fun attach(sessionId: Int) {
        release()
        eq = try { Equalizer(0, sessionId) } catch (e: Throwable) { Log.w(TAG, "equalizer refused: ${e.message}"); null }
        bass = try { BassBoost(0, sessionId).takeIf { it.strengthSupported } } catch (_: Throwable) { null }
        val e = eq ?: return
        val n = e.numberOfBands.toInt()
        if (levels.size != n) levels = if (preset == "custom") IntArray(n) else presetLevels(preset)
        apply()
    }

    fun release() {
        try { eq?.release() } catch (_: Throwable) {}
        try { bass?.release() } catch (_: Throwable) {}
        eq = null; bass = null
    }

    fun info(): JSObject {
        val o = JSObject().put("supported", supported).put("enabled", enabled).put("preset", preset)
            .put("bassSupported", bass != null).put("bass", bassStrength)
        val e = eq ?: return o
        try {
            val bands = JSArray()
            for (i in 0 until e.numberOfBands) bands.put(e.getCenterFreq(i.toShort()) / 1000) // mHz -> Hz
            val lv = JSArray(); levels.forEach { lv.put(it) }
            val range = e.bandLevelRange
            o.put("bands", bands).put("levels", lv).put("min", range[0].toInt()).put("max", range[1].toInt())
        } catch (t: Throwable) {
            o.put("supported", false)
        }
        return o
    }

    /** { enabled?, preset?, levels?[], bass? }: a preset sets the bands, moving a band makes it "custom". */
    fun set(o: JSONObject) {
        if (o.has("enabled")) enabled = o.optBoolean("enabled")
        if (o.has("preset")) {
            preset = o.optString("preset", "flat").takeIf { it in PRESETS || it == "custom" } ?: "flat"
            if (preset != "custom") levels = presetLevels(preset)
        }
        o.optJSONArray("levels")?.let { a ->
            val e = eq
            val range = e?.bandLevelRange
            levels = IntArray(a.length()) { i ->
                val v = a.optInt(i)
                if (range != null) v.coerceIn(range[0].toInt(), range[1].toInt()) else v
            }
            preset = "custom"
        }
        if (o.has("bass")) bassStrength = o.optInt("bass").coerceIn(0, 1000)
        apply()
        save()
    }

    private fun apply() {
        val e = eq ?: return
        try {
            val n = e.numberOfBands.toInt()
            if (levels.size != n) levels = presetLevels(preset)
            for (i in 0 until n) e.setBandLevel(i.toShort(), levels[i].toShort())
            e.enabled = enabled
        } catch (t: Throwable) { Log.w(TAG, "equalizer: ${t.message}") }
        try {
            bass?.let { b -> b.setStrength(bassStrength.toShort()); b.enabled = enabled && bassStrength > 0 }
        } catch (t: Throwable) { Log.w(TAG, "bass boost: ${t.message}") }
    }

    /** The preset's gain at each of this phone's bands (log-frequency interpolation). */
    private fun presetLevels(name: String): IntArray {
        val e = eq ?: return IntArray(0)
        val gains = PRESETS[name] ?: PRESETS.getValue("flat")
        val range = e.bandLevelRange
        return IntArray(e.numberOfBands.toInt()) { i ->
            val hz = e.getCenterFreq(i.toShort()) / 1000.0
            interpolate(hz, gains).coerceIn(range[0].toInt(), range[1].toInt())
        }
    }

    private fun interpolate(hz: Double, gains: IntArray): Int {
        val x = ln(hz.coerceAtLeast(1.0))
        val xs = REF_HZ.map { ln(it) }
        if (x <= xs.first()) return gains.first()
        if (x >= xs.last()) return gains.last()
        for (i in 0 until xs.size - 1) {
            if (x <= xs[i + 1]) {
                val f = (x - xs[i]) / (xs[i + 1] - xs[i])
                return (gains[i] + (gains[i + 1] - gains[i]) * f).toInt()
            }
        }
        return 0
    }

    private fun load() {
        val o = MusicStore.read(ctx, "eq")?.let { runCatching { JSONObject(it) }.getOrNull() } ?: return
        enabled = o.optBoolean("enabled")
        preset = o.optString("preset", "flat")
        bassStrength = o.optInt("bass")
        o.optJSONArray("levels")?.let { a -> levels = IntArray(a.length()) { a.optInt(it) } }
    }

    private fun save() {
        val lv = org.json.JSONArray(); levels.forEach { lv.put(it) }
        MusicStore.write(ctx, "eq", JSONObject().put("enabled", enabled).put("preset", preset).put("bass", bassStrength).put("levels", lv).toString())
    }

    companion object {
        private const val TAG = "DropWaveEq"
        private val REF_HZ = doubleArrayOf(60.0, 230.0, 910.0, 3600.0, 14000.0)
        /** Gains in millibels at 60 Hz, 230 Hz, 910 Hz, 3.6 kHz and 14 kHz. */
        val PRESETS = mapOf(
            "flat" to intArrayOf(0, 0, 0, 0, 0),
            "bass" to intArrayOf(600, 380, 0, -80, 0),
            "vocal" to intArrayOf(-200, -60, 300, 320, 80),
            "party" to intArrayOf(500, 220, -100, 220, 450),
            "treble" to intArrayOf(-80, 0, 0, 300, 600),
        )
    }
}
