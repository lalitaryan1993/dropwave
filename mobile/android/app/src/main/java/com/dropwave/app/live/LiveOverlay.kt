package com.dropwave.app.live

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import org.json.JSONObject

/** Draws everything that lies over the picture as one frame-sized image: title, logo, or a full cover scene. */
object LiveOverlay {
    /** "live" shows the picture; the others cover it completely (and the sound is off, see LiveEngine). */
    val SCENES = setOf("live", "soon", "break", "end")

    fun draw(w: Int, h: Int, s: JSONObject, logo: Bitmap?, scene: String, secondsLeft: Long, hindi: Boolean): Bitmap {
        val b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val c = Canvas(b)
        val u = minOf(w, h) / 100f // 1% of the short side
        if (scene == "live") lowerThird(c, w, h, u, s, logo) else cover(c, w, h, u, s, logo, scene, secondsLeft, hindi)
        return b
    }

    private fun text(size: Float, bold: Boolean, color: Int = Color.WHITE) = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        textSize = size; this.color = color; typeface = Typeface.create("sans-serif", if (bold) Typeface.BOLD else Typeface.NORMAL)
    }

    private fun lowerThird(c: Canvas, w: Int, h: Int, u: Float, s: JSONObject, logo: Bitmap?) {
        val m = 5 * u
        val top = s.optString("corner") == "top"
        val title = s.optString("title").trim(); val sub = s.optString("sub").trim()
        if (title.isNotEmpty() || sub.isNotEmpty()) {
            val tp = text(4.8f * u, true); val sp = text(3.4f * u, false, Color.argb(225, 255, 255, 255))
            val max = w * 0.72f
            val t = TextUtils.ellipsize(title, tp, max, TextUtils.TruncateAt.END).toString()
            val d = TextUtils.ellipsize(sub, sp, max, TextUtils.TruncateAt.END).toString()
            val bw = maxOf(tp.measureText(t), sp.measureText(d)) + 6 * u
            val lines = (if (t.isEmpty()) 0f else 6.2f * u) + (if (d.isEmpty()) 0f else 4.8f * u)
            val bh = lines + 4 * u
            // Platforms put their own buttons over the lowest part of a vertical video.
            val y = if (top) h * 0.09f else h - bh - (if (h > w) h * 0.20f else m)
            c.drawRoundRect(RectF(m, y, m + bw, y + bh), 2.4f * u, 2.4f * u, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(178, 10, 12, 20) })
            var base = y + 2 * u
            if (t.isNotEmpty()) { c.drawText(t, m + 3 * u, base + 4.9f * u, tp); base += 6.2f * u }
            if (d.isNotEmpty()) c.drawText(d, m + 3 * u, base + 3.6f * u, sp)
        }
        logo?.let { val side = 14 * u; fit(c, it, RectF(w - m - side, h * (if (h > w) 0.09f else 0.05f), w - m, h * (if (h > w) 0.09f else 0.05f) + side), true) }
    }

    private fun fit(c: Canvas, b: Bitmap, box: RectF, right: Boolean) {
        val k = minOf(box.width() / b.width, box.height() / b.height)
        val bw = b.width * k; val bh = b.height * k
        val x = if (right) box.right - bw else box.centerX() - bw / 2
        c.drawBitmap(b, null, RectF(x, box.top, x + bw, box.top + bh), Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG))
    }

    private fun cover(c: Canvas, w: Int, h: Int, u: Float, s: JSONObject, logo: Bitmap?, scene: String, left: Long, hi: Boolean) {
        c.drawPaint(Paint().apply { shader = LinearGradient(0f, 0f, w.toFloat(), h.toFloat(), Color.rgb(36, 22, 64), Color.rgb(10, 12, 22), Shader.TileMode.CLAMP) })
        val head = when (scene) {
            "soon" -> if (hi) "जल्द शुरू हो रहा है" else "Starting soon"
            "break" -> if (hi) "थोड़ी देर में वापस" else "Back in a moment"
            else -> if (hi) "देखने के लिए धन्यवाद" else "Thanks for watching"
        }
        var y = h * (if (h > w) 0.34f else 0.24f)
        logo?.let { fit(c, it, RectF(w / 2f - 12 * u, y - 28 * u, w / 2f + 12 * u, y - 4 * u), false) }
        y = para(c, head, text(8.6f * u, true), w, y) + 2 * u
        if (scene == "soon" && left > 0) y = para(c, LiveLogic.clock(left), text(17 * u, true, Color.rgb(255, 92, 108)), w, y) + 2 * u
        s.optString("title").trim().takeIf { it.isNotEmpty() }?.let { y = para(c, it, text(4.6f * u, false, Color.argb(215, 255, 255, 255)), w, y) }
        s.optString("sub").trim().takeIf { it.isNotEmpty() }?.let { para(c, it, text(3.8f * u, false, Color.argb(165, 255, 255, 255)), w, y + u) }
    }

    private fun para(c: Canvas, t: String, p: TextPaint, w: Int, y: Float): Float {
        val l = StaticLayout.Builder.obtain(t, 0, t.length, p, (w * 0.86f).toInt()).setAlignment(Layout.Alignment.ALIGN_CENTER).setMaxLines(3).setEllipsize(TextUtils.TruncateAt.END).build()
        c.save(); c.translate(w * 0.07f, y); l.draw(c); c.restore()
        return y + l.height
    }
}
