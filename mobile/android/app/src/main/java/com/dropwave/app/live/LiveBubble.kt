package com.dropwave.app.live

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.hypot

/**
 * The optional button over games: a small faint clock at the edge of the screen. A tap opens mic, hide, moment,
 * chat, DropWave and end, so the player never leaves the game. Needs Android's "Display over other apps".
 * What is drawn here is on the screen, so viewers see it too: it stays small, and faint when not in use.
 */
@SuppressLint("ClickableViewAccessibility", "ViewConstructor")
class LiveBubble(private val ctx: Context, private val engine: LiveEngine, private val end: () -> Unit, private val open: () -> Unit) {
    private val wm = ctx.getSystemService(WindowManager::class.java)
    private val prefs = ctx.getSharedPreferences("live", Context.MODE_PRIVATE)
    private val main = Handler(Looper.getMainLooper())
    private val d = ctx.resources.displayMetrics.density
    private fun dp(v: Float) = (v * d).toInt()
    private fun t(en: String, hi: String) = if (engine.hindi) hi else en

    private var pill: TextView? = null
    private lateinit var pillAt: WindowManager.LayoutParams
    private var panel: View? = null
    private var chat: View? = null
    private var chatWeb: WebView? = null
    private var gone = false // the user put it away for this stream
    private var leftAt = 0L // a tap on the button itself also counts as a tap outside the panel
    private var sure = false
    private val fade = Runnable { pill?.animate()?.alpha(0.42f)?.setDuration(400)?.start() }

    private fun window(w: Int, h: Int) = WindowManager.LayoutParams(w, h, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED, PixelFormat.TRANSLUCENT).apply {
        gravity = Gravity.TOP or Gravity.START
        title = "DropWave live"
        // Positions count from the real edge of the screen; edges() keeps clear of the camera hole.
        layoutInDisplayCutoutMode = if (android.os.Build.VERSION.SDK_INT >= 30) WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS else WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
    }
    private fun edges(): Pair<Int, Int> = if (android.os.Build.VERSION.SDK_INT >= 30) wm.currentWindowMetrics.windowInsets.getInsets(android.view.WindowInsets.Type.displayCutout()).let { it.left to it.right } else 0 to 0
    private fun screen(): Pair<Int, Int> = if (android.os.Build.VERSION.SDK_INT >= 30) wm.currentWindowMetrics.bounds.let { it.width() to it.height() }
        else android.util.DisplayMetrics().let { @Suppress("DEPRECATION") wm.defaultDisplay.getRealMetrics(it); it.widthPixels to it.heightPixels }
    private fun box(color: Int, r: Float, line: Int = Color.argb(48, 255, 255, 255)) = GradientDrawable().apply { setColor(color); cornerRadius = r * d; setStroke(dp(1f), line) }

    /** Called whenever anything changes; shows, updates or removes the button. */
    fun sync(want: Boolean) {
        if (!want || gone || !Settings.canDrawOverlays(ctx)) return hide()
        if (pill == null) runCatching { showPill() }.onFailure { pill = null; return }
        val s = engine.state()
        val links = s.getJSONObject("links"); val states = links.keys().asSequence().map { links.getJSONObject(it).getString("state") }.toList()
        val trouble = engine.on && states.any { it != "live" }
        val dot = when { engine.scene != "live" -> "❚❚"; !s.getBoolean("mic") -> "✕"; else -> "●" }
        pill?.text = "$dot  ${LiveLogic.clock(s.getLong("seconds"))}"
        (pill?.background as? GradientDrawable)?.setColor(if (trouble) Color.rgb(176, 104, 0) else if (engine.scene != "live") Color.rgb(62, 64, 82) else Color.rgb(214, 38, 68))
        (panel?.tag as? () -> Unit)?.invoke()
    }
    fun hide() { closePanel(); closeChat(); pill?.let { runCatching { wm.removeView(it) } }; pill = null; main.removeCallbacks(fade) }
    /** The game turned the screen: come back inside it. */
    fun turned() { if (pill == null) return; closePanel(); val open = chat != null; closeChat(); main.postDelayed({ if (pill != null) { snap(); if (open) showChat() } }, 250) }

    // ---------- the button ----------

    private fun showPill() {
        val v = TextView(ctx).apply {
            setTextColor(Color.WHITE); textSize = 12.5f; typeface = Typeface.create("sans-serif-medium", Typeface.BOLD); fontFeatureSettings = "tnum"
            gravity = Gravity.CENTER; minWidth = dp(74f); setPadding(dp(11f), 0, dp(12f), 0)
            background = box(Color.rgb(214, 38, 68), 17f)
            contentDescription = t("Live controls", "लाइव कंट्रोल")
        }
        pillAt = window(WindowManager.LayoutParams.WRAP_CONTENT, dp(34f))
        val (w, h) = screen()
        pillAt.x = if (prefs.getBoolean("bubbleRight", true)) w - dp(80f) else 0
        pillAt.y = (h * prefs.getFloat("bubbleY", 0.3f)).toInt()
        drag(v, pillAt, { snap() }) { if (panel == null && android.os.SystemClock.uptimeMillis() - leftAt > 400) showPanel() else closePanel() }
        wm.addView(v, pillAt); pill = v
        v.post { snap() }
    }
    private fun wakeUp() { main.removeCallbacks(fade); pill?.animate()?.alpha(1f)?.setDuration(120)?.start(); if (panel == null) main.postDelayed(fade, 3500) }
    private fun snap() {
        val v = pill ?: return
        val (w, h) = screen(); val right = pillAt.x + v.width / 2 > w / 2
        val (l, r) = edges()
        pillAt.x = if (right) w - r - v.width - dp(4f) else l + dp(4f)
        pillAt.y = pillAt.y.coerceIn(dp(8f), maxOf(dp(8f), h - v.height - dp(24f)))
        prefs.edit().putBoolean("bubbleRight", right).putFloat("bubbleY", pillAt.y / h.toFloat()).apply()
        runCatching { wm.updateViewLayout(v, pillAt) }; wakeUp()
    }

    private fun drag(handle: View, at: WindowManager.LayoutParams, dropped: () -> Unit, moved: View = handle, tap: () -> Unit) {
        val slop = ViewConfiguration.get(ctx).scaledTouchSlop
        var x0 = 0f; var y0 = 0f; var ax = 0; var ay = 0; var far = false
        handle.setOnTouchListener { _, e ->
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> { x0 = e.rawX; y0 = e.rawY; ax = at.x; ay = at.y; far = false; wakeUp() }
                MotionEvent.ACTION_MOVE -> { val dx = e.rawX - x0; val dy = e.rawY - y0; if (hypot(dx, dy) > slop) { if (!far) { far = true; if (moved === pill) closePanel() } }; if (far) { at.x = ax + dx.toInt(); at.y = ay + dy.toInt(); runCatching { wm.updateViewLayout(moved, at) } } }
                MotionEvent.ACTION_UP -> if (far) dropped() else tap()
                MotionEvent.ACTION_CANCEL -> if (far) dropped()
            }
            true
        }
    }

    // ---------- the controls ----------

    private fun showPanel() {
        val p = pill ?: return
        sure = false
        val col = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL; background = box(Color.argb(242, 18, 19, 28), 22f); setPadding(dp(10f), dp(10f), dp(10f), dp(10f)) }
        val head = TextView(ctx).apply { setTextColor(Color.argb(200, 255, 255, 255)); textSize = 12.5f; setPadding(dp(8f), dp(2f), dp(8f), dp(8f)); fontFeatureSettings = "tnum" }
        col.addView(head)
        val refresh = ArrayList<() -> Unit>()
        var row: LinearLayout? = null
        fun button(icon: () -> String, label: () -> String, tint: () -> Int = { Color.argb(26, 255, 255, 255) }, click: () -> Unit) {
            val r = row?.takeIf { it.childCount < 3 } ?: LinearLayout(ctx).also { row = it; col.addView(it) }
            val g = Glyph(ctx); val l = TextView(ctx).apply { setTextColor(Color.WHITE); textSize = 11.5f; gravity = Gravity.CENTER; maxLines = 2 }
            val b = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; addView(g, LinearLayout.LayoutParams(dp(22f), dp(22f)).apply { bottomMargin = dp(4f) }); addView(l); setOnClickListener { click(); wakeUp(); (panel?.tag as? () -> Unit)?.invoke() } }
            r.addView(b, LinearLayout.LayoutParams(dp(78f), dp(68f)).apply { setMargins(dp(3f), dp(3f), dp(3f), dp(3f)) })
            refresh += { g.kind = icon(); g.invalidate(); l.text = label(); b.contentDescription = label(); b.background = box(tint(), 16f, Color.TRANSPARENT) }
        }
        val red = Color.rgb(214, 38, 68); val plain = Color.argb(26, 255, 255, 255)
        fun mic() = engine.state().getBoolean("mic")
        button({ if (mic()) "mic" else "micoff" }, { if (mic()) t("Mute mic", "माइक बंद") else t("Mic is off", "माइक बंद है") }, { if (mic()) plain else red }) { engine.mic(!mic()) }
        button({ if (engine.scene == "live") "hide" else "show" }, { if (engine.scene == "live") t("Hide screen", "स्क्रीन छिपाएँ") else t("Show again", "फिर दिखाएँ") }, { if (engine.scene == "live") plain else Color.rgb(176, 104, 0) }) { engine.scene(if (engine.scene == "live") "break" else "live") }
        button({ "mark" }, { t("Mark moment", "पल निशान") }) { if (engine.mark()) flash(t("Marked", "निशान लगा")) }
        button({ "chat" }, { t("Chat", "चैट") }, { if (chat != null) Color.argb(70, 255, 255, 255) else plain }) { if (chat != null) closeChat() else if (LiveLogic.chatPage(LiveHub.store.settings().getString("link")) == null) flash(t("Add your live link in DropWave first", "पहले DropWave में लाइव लिंक डालें")) else { closePanel(); showChat() } }
        button({ "open" }, { "DropWave" }) { closePanel(); open() }
        button({ "end" }, { if (sure) t("Tap again to end", "फिर दबाएँ") else if (engine.on) t("End", "बंद करें") else t("Stop", "रोकें") }, { if (sure) red else Color.argb(90, 214, 38, 68) }) {
            if (sure) { closePanel(); end() } else { sure = true; main.postDelayed({ sure = false; (panel?.tag as? () -> Unit)?.invoke() }, 3000) }
        }
        col.addView(TextView(ctx).apply { text = t("Put this button away", "यह बटन हटाएँ"); setTextColor(Color.argb(170, 255, 255, 255)); textSize = 12.5f; gravity = Gravity.CENTER; setPadding(0, dp(11f), 0, dp(9f)); setOnClickListener { gone = true; hide(); android.widget.Toast.makeText(ctx, t("Controls are still in the notification", "कंट्रोल अब भी नोटिफ़िकेशन में हैं"), android.widget.Toast.LENGTH_SHORT).show() } })
        col.tag = {
            val s = engine.state()
            if (!said) head.text = if (engine.on) "${LiveLogic.clock(s.getLong("seconds"))}   ${"%.1f".format(s.getInt("bitrate") / 1e6)} Mbps   ${s.getInt("fps")} fps" else t("Recording", "रिकॉर्ड हो रहा है")
            refresh.forEach { it() }
        }
        note = head; said = false
        @Suppress("UNCHECKED_CAST") (col.tag as () -> Unit)()
        col.setOnTouchListener { _, e -> if (e.actionMasked == MotionEvent.ACTION_OUTSIDE) { leftAt = android.os.SystemClock.uptimeMillis(); closePanel() }; false }
        col.measure(View.MeasureSpec.UNSPECIFIED, View.MeasureSpec.UNSPECIFIED)
        val at = window(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT).apply { flags = flags or WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH }
        val (w, h) = screen()
        at.x = if (pillAt.x > w / 2) pillAt.x - col.measuredWidth - dp(8f) else pillAt.x + p.width + dp(8f)
        at.y = (pillAt.y - dp(20f)).coerceIn(dp(8f), maxOf(dp(8f), h - col.measuredHeight - dp(16f)))
        runCatching { wm.addView(col, at); panel = col }
        main.removeCallbacks(fade); p.animate().alpha(1f).setDuration(120).start()
        col.alpha = 0f; col.animate().alpha(1f).setDuration(130).start()
    }
    private var note: TextView? = null
    private var said = false
    private fun flash(s: String) { said = true; note?.text = s; main.postDelayed({ said = false }, 1800) }
    private fun closePanel() { panel?.let { runCatching { wm.removeView(it) } }; panel = null; note = null; if (pill != null) { main.removeCallbacks(fade); main.postDelayed(fade, 3500) } }

    // ---------- chat over the game ----------

    @SuppressLint("SetJavaScriptEnabled")
    private fun showChat() {
        val url = LiveLogic.chatPage(LiveHub.store.settings().getString("link")) ?: return
        val (w, h) = screen()
        val at = window(minOf(dp(250f), (w * 0.7f).toInt()), minOf(dp(230f), (h * 0.55f).toInt())).apply { alpha = 0.86f; x = prefs.getInt("chatX", dp(10f)).coerceIn(0, w - dp(120f)); y = prefs.getInt("chatY", dp(60f)).coerceIn(0, h - dp(120f)) }
        val all = LinearLayout(ctx).apply { orientation = LinearLayout.VERTICAL; background = box(Color.rgb(18, 19, 28), 14f); clipToOutline = true }
        val bar = FrameLayout(ctx)
        val name = TextView(ctx).apply { text = t("Chat, drag to move", "चैट, खींचकर हटाएँ"); setTextColor(Color.argb(190, 255, 255, 255)); textSize = 12f; gravity = Gravity.CENTER_VERTICAL; setPadding(dp(12f), 0, 0, 0) }
        bar.addView(name, FrameLayout.LayoutParams(-1, -1))
        bar.addView(TextView(ctx).apply { text = "✕"; setTextColor(Color.WHITE); textSize = 14f; gravity = Gravity.CENTER; contentDescription = t("Close chat", "चैट बंद करें"); setOnClickListener { closeChat() } }, FrameLayout.LayoutParams(dp(44f), -1, Gravity.END))
        all.addView(bar, LinearLayout.LayoutParams(-1, dp(34f)))
        val web = WebView(ctx).apply {
            settings.javaScriptEnabled = true; settings.domStorageEnabled = true; settings.allowFileAccess = false; settings.allowContentAccess = false; settings.textZoom = 85
            setBackgroundColor(Color.rgb(18, 19, 28))
            webViewClient = object : WebViewClient() { override fun shouldOverrideUrlLoading(v: WebView, q: WebResourceRequest) = q.isForMainFrame && q.hasGesture() }
            loadUrl(url)
        }
        all.addView(web, LinearLayout.LayoutParams(-1, 0, 1f))
        drag(name, at, { prefs.edit().putInt("chatX", at.x).putInt("chatY", at.y).apply() }, all) {}
        runCatching { wm.addView(all, at); chat = all; chatWeb = web }.onFailure { web.destroy() }
    }
    private fun closeChat() { chat?.let { runCatching { wm.removeView(it) } }; chat = null; chatWeb?.destroy(); chatWeb = null }

    /** Small line icons, drawn on a 24 x 24 grid. */
    private class Glyph(c: Context) : View(c) {
        var kind = "mic"
        private val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; color = Color.WHITE; strokeWidth = 1.9f; strokeCap = Paint.Cap.ROUND; strokeJoin = Paint.Join.ROUND }
        override fun onDraw(c: Canvas) {
            c.scale(width / 24f, height / 24f)
            fun line(vararg a: Float) = c.drawPath(Path().apply { moveTo(a[0], a[1]); for (i in 2 until a.size step 2) lineTo(a[i], a[i + 1]) }, p)
            when (kind) {
                "mic", "micoff" -> { c.drawRoundRect(9f, 3f, 15f, 14f, 3f, 3f, p); c.drawArc(5.5f, 5f, 18.5f, 18f, 0f, 180f, false, p); line(12f, 18f, 12f, 21f); if (kind == "micoff") line(4f, 4f, 20f, 20f) }
                "hide", "show" -> { c.drawPath(Path().apply { moveTo(2.5f, 12f); quadTo(12f, 0.5f, 21.5f, 12f); quadTo(12f, 23.5f, 2.5f, 12f) }, p); c.drawCircle(12f, 12f, 2.8f, p); if (kind == "hide") line(4f, 4f, 20f, 20f) }
                "mark" -> c.drawPath(Path().apply { moveTo(6f, 3f); lineTo(18f, 3f); lineTo(18f, 21f); lineTo(12f, 16.5f); lineTo(6f, 21f); close() }, p)
                "chat" -> c.drawPath(Path().apply { moveTo(4f, 5f); lineTo(20f, 5f); lineTo(20f, 16f); lineTo(11f, 16f); lineTo(6.5f, 20f); lineTo(6.5f, 16f); lineTo(4f, 16f); close() }, p)
                "open" -> { line(13f, 4f, 20f, 4f, 20f, 11f); line(20f, 4f, 11f, 13f); line(9f, 5f, 4f, 5f, 4f, 20f, 19f, 20f, 19f, 15f) }
                "end" -> c.drawRoundRect(6f, 6f, 18f, 18f, 2.5f, 2.5f, p)
            }
        }
    }
}
