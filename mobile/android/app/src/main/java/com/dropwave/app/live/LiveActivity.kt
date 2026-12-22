package com.dropwave.app.live

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Outline
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.View
import android.view.ViewOutlineProvider
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream

/**
 * The Go live screen: the camera picture, with DropWave's own page (live.html) laid over it, and optionally the
 * platform's public chat page. Only our own page can call the phone; the chat page gets no bridge at all.
 */
class LiveActivity : Activity(), LiveHub.Screen, SurfaceHolder.Callback {
    private lateinit var engine: LiveEngine
    private lateinit var root: FrameLayout
    private lateinit var surface: SurfaceView
    private lateinit var page: WebView
    private var chat: WebView? = null
    private var chatUrl = ""
    private val main = Handler(Looper.getMainLooper())
    private var loaded = false
    private var size = 0 to 0
    private var insets = intArrayOf(0, 0, 0, 0)
    private var wantLive = true

    @SuppressLint("SetJavaScriptEnabled", "ClickableViewAccessibility")
    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        androidx.core.view.WindowCompat.setDecorFitsSystemWindows(window, false)
        engine = LiveHub.open(this, this)
        intent.getStringExtra("lang")?.let { getSharedPreferences("live", MODE_PRIVATE).edit().putString("lang", it).apply() }
        engine.hindi = lang() == "hi"
        turn()

        root = FrameLayout(this).apply { setBackgroundColor(Color.rgb(8, 9, 14)) }
        surface = SurfaceView(this).apply { holder.addCallback(this@LiveActivity) }
        page = WebView(this).apply {
            setBackgroundColor(Color.TRANSPARENT)
            settings.javaScriptEnabled = true
            settings.allowFileAccess = false; settings.allowContentAccess = false
            settings.textZoom = 100
            overScrollMode = View.OVER_SCROLL_NEVER
            isVerticalScrollBarEnabled = false
            webViewClient = OwnPage()
            addJavascriptInterface(Bridge(), "DWLive")
            loadUrl("$ORIGIN/live.html")
        }
        val full = { FrameLayout.LayoutParams(-1, -1) }
        root.addView(surface, full()); root.addView(page, full())
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, w ->
            val i = w.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val k = w.getInsets(WindowInsetsCompat.Type.ime())
            val d = resources.displayMetrics.density
            insets = intArrayOf((i.top / d).toInt(), (i.right / d).toInt(), (maxOf(i.bottom, k.bottom) / d).toInt(), (i.left / d).toInt())
            update(); w
        }
        WindowInsetsControllerCompat(window, root).isAppearanceLightStatusBars = false
        ask()
    }
    private fun lang() = getSharedPreferences("live", MODE_PRIVATE).getString("lang", "en")!!
    private fun turn() {
        val want = if (LiveHub.store.settings().getBoolean("portrait")) ActivityInfo.SCREEN_ORIENTATION_PORTRAIT else ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
        if (requestedOrientation != want) requestedOrientation = want
        // Sideways there is little height: the bars stay away until the user swipes for them.
        WindowInsetsControllerCompat(window, window.decorView).apply {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            if (want == ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE) hide(WindowInsetsCompat.Type.systemBars()) else show(WindowInsetsCompat.Type.systemBars())
        }
    }

    // ---------- permissions ----------

    private fun has(p: String) = checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED
    private fun allowed() = has(Manifest.permission.CAMERA) && has(Manifest.permission.RECORD_AUDIO)
    private fun ask() {
        val need = mutableListOf(Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= 33) need += Manifest.permission.POST_NOTIFICATIONS
        val l = need.filter { !has(it) }
        if (l.isEmpty()) engine.prepare() else requestPermissions(l.toTypedArray(), 1)
    }
    override fun onRequestPermissionsResult(code: Int, permissions: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(code, permissions, results)
        reopen()
    }
    private fun reopen() { if (allowed()) { engine.prepare(); picture() }; update() }
    private var asked = false
    override fun onStart() {
        super.onStart(); LiveHub.front = true
        // Back from Android's "Display over other apps" page
        if (asked) { asked = false; if (android.provider.Settings.canDrawOverlays(this)) LiveHub.store.change(JSONObject().put("bubble", true)); update() }
    }
    override fun onStop() { super.onStop(); LiveHub.front = false }
    override fun onRestart() { super.onRestart(); if (allowed() && !engine.state().getBoolean("ready")) reopen() }

    // ---------- picture ----------

    private fun picture() { if (allowed() && size.first > 0) engine.show(surface.holder.surface, size.first, size.second) }
    override fun surfaceCreated(h: SurfaceHolder) {}
    override fun surfaceChanged(h: SurfaceHolder, f: Int, w: Int, hh: Int) { size = w to hh; picture() }
    override fun surfaceDestroyed(h: SurfaceHolder) { size = 0 to 0; if (LiveHub.engine === engine) engine.hide() }

    override fun onDestroy() {
        main.removeCallbacksAndMessages(null)
        LiveHub.closed(this)
        chat?.destroy(); page.destroy()
        super.onDestroy()
    }
    @Deprecated("The page closes its own sheets first")
    override fun onBackPressed() { if (loaded) page.evaluateJavascript("window.LiveUI ? LiveUI.back() : false") { if (it != "true") leave() } else leave() }
    private fun leave() {
        if (engine.busy) android.widget.Toast.makeText(this, if (engine.hindi) "लाइव चल रहा है। बंद करने के लिए नोटिफ़िकेशन देखें।" else "Still running. Use the notification to come back or end it.", android.widget.Toast.LENGTH_LONG).show()
        finish()
    }

    // ---------- screen sharing ----------

    /** Android's own question comes first, every time. */
    private fun askScreen() { @Suppress("DEPRECATION") startActivityForResult(getSystemService(MediaProjectionManager::class.java).createScreenCaptureIntent(), if (engine.busy) 3 else 2) }

    @Deprecated("Fine for these one-shot questions")
    override fun onActivityResult(request: Int, result: Int, data: Intent?) {
        @Suppress("DEPRECATION") super.onActivityResult(request, result, data)
        if (result != RESULT_OK || data == null) { if (request == 2 || request == 3) say("Screen sharing wasn’t allowed"); return }
        when (request) {
            2 -> LiveService.send(this, LiveService.GO, wantLive, data)
            3 -> LiveService.send(this, LiveService.SCREEN, data = data)
            4 -> data.data?.let { logo(it) }
        }
    }
    private fun logo(uri: Uri) {
        runCatching {
            val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            contentResolver.openInputStream(uri).use { BitmapFactory.decodeStream(it, null, o) }
            o.inSampleSize = maxOf(1, maxOf(o.outWidth, o.outHeight) / 512); o.inJustDecodeBounds = false
            val b = contentResolver.openInputStream(uri).use { BitmapFactory.decodeStream(it, null, o) }!!
            val k = minOf(1f, 512f / maxOf(b.width, b.height))
            LiveHub.store.setLogo(Bitmap.createScaledBitmap(b, maxOf(1, (b.width * k).toInt()), maxOf(1, (b.height * k).toInt()), true))
        }.onFailure { say("Couldn’t open that picture") }
        engine.repaint()
    }

    // ---------- chat ----------

    @SuppressLint("SetJavaScriptEnabled")
    private fun placeChat(o: JSONObject) {
        val url = if (o.optBoolean("on")) LiveLogic.chatPage(LiveHub.store.settings().getString("link")) else null
        if (url == null) { chat?.let { root.removeView(it); it.destroy() }; chat = null; chatUrl = ""; return }
        val v = chat ?: WebView(this).apply {
            settings.javaScriptEnabled = true; settings.domStorageEnabled = true
            settings.allowFileAccess = false; settings.allowContentAccess = false
            setBackgroundColor(Color.rgb(18, 19, 26))
            clipToOutline = true
            val r = 18 * resources.displayMetrics.density
            outlineProvider = object : ViewOutlineProvider() { override fun getOutline(v: View, l: Outline) { l.setRoundRect(0, 0, v.width, v.height, r) } }
            webViewClient = object : WebViewClient() {
                // The chat stays the chat: links in it don't take over the screen.
                override fun shouldOverrideUrlLoading(w: WebView, q: WebResourceRequest) = q.isForMainFrame && q.hasGesture()
            }
            chat = this
            root.addView(this)
        }
        val d = resources.displayMetrics.density
        v.layoutParams = FrameLayout.LayoutParams((o.getDouble("w") * d).toInt(), (o.getDouble("h") * d).toInt(), Gravity.TOP or Gravity.START).apply { leftMargin = (o.getDouble("x") * d).toInt(); topMargin = (o.getDouble("y") * d).toInt() }
        if (chatUrl != url) { chatUrl = url; v.loadUrl(url) }
    }

    // ---------- to the page ----------

    private var queued = false
    override fun update() {
        if (!loaded || queued) return
        queued = true
        main.postDelayed({ queued = false; if (loaded) js("state", all()) }, 60)
    }
    override fun ended(report: JSONObject) { LiveHub.report = null; js("ended", report) }
    override fun say(text: String) { if (loaded) js("say", JSONObject().put("text", text)) }
    private fun js(f: String, o: JSONObject) { page.evaluateJavascript("window.LiveUI && LiveUI.$f($o)", null) }

    private fun all(): JSONObject {
        val st = LiveHub.store
        val targets = JSONArray(st.targets().map { JSONObject().put("id", it.id).put("kind", it.kind).put("name", it.name).put("url", it.url).put("key", if (it.key.isEmpty()) "" else LiveLogic.masked(it.key)).put("on", it.on) })
        return JSONObject().put("allowed", allowed()).put("lang", lang()).put("settings", st.settings()).put("targets", targets).put("engine", engine.state()).put("phone", LiveHub.phone(this))
            .put("bubble", st.settings().getBoolean("bubble") && android.provider.Settings.canDrawOverlays(this)).put("canChat", LiveLogic.chatPage(st.settings().getString("link")) != null).put("insets", JSONArray(insets.toList()))
    }

    private inner class Bridge {
        @JavascriptInterface fun call(id: Int, name: String, args: String) {
            main.post {
                if (isDestroyed) return@post
                val r = JSONObject().put("id", id)
                try { r.put("ok", true).put("data", run(name, JSONObject(args)) ?: JSONObject.NULL) }
                catch (e: Exception) { r.put("ok", false).put("error", if (e is IllegalArgumentException || e is IllegalStateException) e.message else "That didn’t work") }
                js("reply", r); update()
            }
        }
    }

    private fun run(name: String, a: JSONObject): Any? {
        val st = LiveHub.store
        when (name) {
            "ready" -> { loaded = true; LiveHub.report?.let { r -> LiveHub.report = null; main.postDelayed({ js("ended", r) }, 300) }; return all() }
            "set" -> {
                if (engine.busy && listOf("portrait", "height", "fps", "kbps").any { a.has(it) }) throw IllegalStateException("End the stream to change the quality")
                st.change(a)
                if (a.has("portrait")) turn()
                if (listOf("portrait", "height", "fps", "kbps").any { a.has(it) } && allowed()) { engine.prepare(); picture() }
                else { if (a.has("look")) engine.filters(); if (a.has("micGain") || a.has("gameGain")) engine.audio(); engine.repaint() }
            }
            "target" -> st.put(a)
            "remove" -> st.remove(a.getString("id"))
            "turn" -> st.turn(a.getString("id"), a.getBoolean("on"))
            "allow" -> if (shouldShowRequestPermissionRationale(Manifest.permission.CAMERA) || shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO)) ask()
                else startActivity(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
            "go" -> {
                wantLive = a.optBoolean("live", true)
                if (wantLive && st.targets().none { it.on }) throw IllegalStateException("Choose where to go live first")
                if (wantLive && LiveHub.phone(this).getString("net") == "none") throw IllegalStateException("You’re offline. Going live needs the internet.")
                if (a.optString("source") == "screen") askScreen() else LiveService.send(this, LiveService.GO, wantLive)
            }
            "stop" -> LiveService.send(this, LiveService.STOP)
            "record" -> LiveService.send(this, LiveService.RECORD)
            "source" -> if (a.getString("source") == "screen") askScreen() else engine.toCamera(asked = true)
            "again" -> engine.again(a.getString("id"))
            "flip" -> engine.flip()
            "torch" -> engine.torch(a.getBoolean("on"))
            "zoom" -> engine.zoom(a.getDouble("z").toFloat())
            "focus" -> engine.focus(surface, (a.getDouble("x") * surface.width).toFloat(), (a.getDouble("y") * surface.height).toFloat())
            "light" -> engine.light(a.getInt("level"))
            "mic" -> engine.mic(a.getBoolean("on"))
            "useMic" -> engine.useMic(a.getInt("id"))
            "scene" -> engine.scene(a.getString("name"))
            "mark" -> return engine.mark()
            "logo" -> if (a.optBoolean("clear")) { st.setLogo(null); engine.repaint() }
                else @Suppress("DEPRECATION") startActivityForResult(Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*"), 4)
            "bubble" -> if (!a.getBoolean("on")) st.change(JSONObject().put("bubble", false))
                else if (android.provider.Settings.canDrawOverlays(this)) st.change(JSONObject().put("bubble", true))
                else { asked = true; startActivity(Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))) }
            "chat" -> placeChat(a)
            "copy" -> getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("DropWave", a.getString("text")))
            "share" -> startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, a.getString("text")), null))
            "video" -> Uri.parse(a.getString("uri")).takeIf { it.scheme == "content" }?.let { startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(it, "video/mp4").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)) }
            "web" -> Uri.parse(a.getString("url")).takeIf { it.scheme == "https" }?.let { startActivity(Intent(Intent.ACTION_VIEW, it)) }
            "close" -> leave()
            else -> throw IllegalArgumentException("Unknown")
        }
        return null
    }

    /** Serves live.html and its files out of the app itself; nothing else ever loads in this view. */
    private inner class OwnPage : WebViewClient() {
        override fun shouldInterceptRequest(v: WebView, q: WebResourceRequest): WebResourceResponse {
            val path = q.url.path.orEmpty().trimStart('/')
            val type = when (path.substringAfterLast('.')) { "html" -> "text/html"; "js" -> "text/javascript"; "woff2" -> "font/woff2"; "png" -> "image/png"; else -> null }
            val s = if (q.url.toString().startsWith("$ORIGIN/") && type != null && ".." !in path) runCatching { assets.open("public/$path") }.getOrNull() else null
            return if (s != null) WebResourceResponse(type, if (type!!.startsWith("text")) "utf-8" else null, s) else WebResourceResponse("text/plain", "utf-8", 404, "Not found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }
        override fun shouldOverrideUrlLoading(v: WebView, q: WebResourceRequest) = true
    }

    companion object { private const val ORIGIN = "https://live.dropwave.invalid" }
}
