package com.dropwave.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.TextView
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import org.json.JSONArray
import org.json.JSONObject

/**
 * "PC library on the TV": the PCs that shared their library with this TV, and what was watched.
 * Kept on the TV only (SharedPreferences). The PC sends { id, pc, url, key } to POST /lib/pc.
 */
object TvLib {
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("tvlib", Context.MODE_PRIVATE)

    fun pcs(ctx: Context): JSONObject = runCatching { JSONObject(prefs(ctx).getString("pcs", "{}")!!) }.getOrDefault(JSONObject())

    fun savePc(ctx: Context, req: JSONObject): Boolean {
        val id = req.optString("id").take(64); val url = req.optString("url"); val key = req.optString("key")
        if (id.isBlank() || key.length < 20 || !Regex("^http://(10|172|192|169)\\.[0-9.]+:\\d{2,5}$").matches(url)) return false
        val all = pcs(ctx)
        all.put(id, JSONObject().put("id", id).put("pc", req.optString("pc", "PC").take(60)).put("url", url).put("key", key).put("at", System.currentTimeMillis()))
        prefs(ctx).edit().putString("pcs", all.toString()).apply()
        return true
    }

    fun forgetPc(ctx: Context, id: String) {
        val all = pcs(ctx); all.remove(id)
        prefs(ctx).edit().putString("pcs", all.toString()).apply()
    }

    /** Continue watching: newest first, at most 20. */
    fun recent(ctx: Context): JSONArray = runCatching { JSONArray(prefs(ctx).getString("recent", "[]")!!) }.getOrDefault(JSONArray())

    fun position(ctx: Context, key: String): Long {
        val r = recent(ctx)
        for (i in 0 until r.length()) { val o = r.getJSONObject(i); if (o.optString("key") == key) return o.optLong("pos") }
        return 0
    }

    fun remember(ctx: Context, item: JSONObject, pos: Long, dur: Long) {
        val key = item.optString("key"); if (key.isBlank()) return
        val old = recent(ctx); val out = JSONArray()
        val done = dur > 0 && dur - pos < minOf(90_000L, dur / 20) // in the last 5% (at most 90 s): finished
        if (!done) out.put(JSONObject(item.toString()).put("pos", pos).put("dur", dur).put("at", System.currentTimeMillis()))
        for (i in 0 until old.length()) { val o = old.getJSONObject(i); if (o.optString("key") != key && out.length() < 20) out.put(o) }
        prefs(ctx).edit().putString("recent", out.toString()).apply()
    }

    fun forgetRecent(ctx: Context, key: String) {
        val old = recent(ctx); val out = JSONArray()
        for (i in 0 until old.length()) { val o = old.getJSONObject(i); if (o.optString("key") != key) out.put(o) }
        prefs(ctx).edit().putString("recent", out.toString()).apply()
    }
}

/**
 * The TV's own movie player (Media3 / ExoPlayer, the TV's hardware decoder): MKV, MP4, AVI, TS,
 * WebM, HEVC and H.264, subtitles (.srt / .vtt / .ass next to the file, or inside the MKV),
 * audio language, and it carries on where it was left. Files stream from the PC over the home Wi-Fi.
 */
@OptIn(UnstableApi::class)
class TvPlayerActivity : Activity() {
    companion object {
        /** item = { url, title, key, from, kind, subs:[{url,mime,lang}], thumb } */
        fun open(ctx: Context, item: JSONObject) {
            ctx.startActivity(Intent(ctx, TvPlayerActivity::class.java).putExtra("item", item.toString())
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
        }
    }

    private var player: ExoPlayer? = null
    private lateinit var view: PlayerView
    private lateinit var note: TextView
    private lateinit var title: TextView
    private lateinit var song: TextView // music: its name, drifting slowly (no picture burnt into the TV)
    private var resumeOnReturn = true   // it was playing when the screensaver or another app came up
    private val drift = object : Runnable {
        override fun run() {
            val x = (Math.random() * 2 - 1) * view.width * 0.2; val y = (Math.random() * 2 - 1) * view.height * 0.16
            song.animate().translationX(x.toFloat()).translationY(y.toFloat()).setDuration(9000).start()
            ui.postDelayed(this, 9000)
        }
    }

    /** The TV stays awake only while something plays: paused or stopped, its screensaver may come. */
    private fun awake() {
        val p = player
        val on = p != null && p.playWhenReady && (p.playbackState == Player.STATE_READY || p.playbackState == Player.STATE_BUFFERING)
        view.keepScreenOn = on
        ui.removeCallbacks(drift)
        if (on && song.visibility == View.VISIBLE) ui.post(drift)
    }

    private var item = JSONObject()
    private val ui = Handler(Looper.getMainLooper())
    private val save = object : Runnable { override fun run() { remember(); ui.postDelayed(this, 5000) } }
    private val hideNote = Runnable { note.animate().alpha(0f).setDuration(300).start() }
    private var noteBusy = 0L // a message on screen until this time: "Loading…" waits behind it
    private val showLoading = Runnable { if (System.currentTimeMillis() > noteBusy) { note.text = "Loading…"; note.animate().cancel(); note.alpha = 1f } }

    private fun dp(v: Float) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN)
        if (android.os.Build.VERSION.SDK_INT >= 27) setTurnScreenOn(true) // sent from the PC while the screensaver is on
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        val root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        view = PlayerView(this).apply {
            setShowSubtitleButton(true)
            setShowNextButton(false); setShowPreviousButton(false)
            setShowFastForwardButton(true); setShowRewindButton(true)
            controllerShowTimeoutMs = 3500
            controllerAutoShow = false
            resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
            setKeepContentOnPlayerReset(true)
        }
        root.addView(view, FrameLayout.LayoutParams(-1, -1))
        title = TextView(this).apply {
            setTextColor(Color.WHITE); setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f); typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            setShadowLayer(8f, 0f, 2f, Color.BLACK); maxLines = 1; ellipsize = android.text.TextUtils.TruncateAt.END
            setPadding(dp(40f), dp(28f), dp(40f), dp(8f))
        }
        root.addView(title, FrameLayout.LayoutParams(-1, -2, Gravity.TOP))
        note = TextView(this).apply {
            setTextColor(Color.WHITE); setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f); gravity = Gravity.CENTER
            setPadding(dp(22f), dp(12f), dp(22f), dp(12f)); alpha = 0f
            background = GradientDrawable().apply { cornerRadius = dp(14f).toFloat(); setColor(0xD90A0C14.toInt()) }
        }
        root.addView(note, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER_HORIZONTAL or Gravity.TOP).apply { topMargin = dp(72f); marginStart = dp(40f); marginEnd = dp(40f) })
        song = TextView(this).apply {
            setTextColor(Color.WHITE); setTextSize(TypedValue.COMPLEX_UNIT_SP, 26f); typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
            maxLines = 2; ellipsize = android.text.TextUtils.TruncateAt.END; maxWidth = dp(520f); gravity = Gravity.CENTER; visibility = View.GONE
        }
        root.addView(song, FrameLayout.LayoutParams(-2, -2, Gravity.CENTER))
        setContentView(root)
        view.setControllerVisibilityListener(PlayerView.ControllerVisibilityListener { v -> title.visibility = v })
        // Android closed the app in between: the same film, where it was, and still paused if it was paused.
        val kept = savedInstanceState?.getString("item")
        start(if (kept != null) Intent().putExtra("item", kept) else intent)
        if (kept != null) player?.let { p ->
            p.seekTo(savedInstanceState.getLong("pos")); ui.post(hideNote); noteBusy = 0
            if (!savedInstanceState.getBoolean("playing", true)) { resumeOnReturn = false; p.playWhenReady = false; view.showController() }
        }
    }

    override fun onSaveInstanceState(out: Bundle) {
        super.onSaveInstanceState(out)
        val p = player ?: return
        out.putString("item", item.toString()); out.putLong("pos", p.currentPosition); out.putBoolean("playing", resumeOnReturn)
    }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); remember(); start(intent) }

    private fun say(text: String, ms: Long = 2500) {
        note.text = text; note.animate().cancel(); note.alpha = 1f
        noteBusy = if (ms > 0) System.currentTimeMillis() + ms else Long.MAX_VALUE
        ui.removeCallbacks(hideNote); if (ms > 0) ui.postDelayed(hideNote, ms)
    }

    private fun time(ms: Long): String { val s = ms / 1000; val h = s / 3600; val m = (s % 3600) / 60; val sec = s % 60; return if (h > 0) "%d:%02d:%02d".format(h, m, sec) else "%d:%02d".format(m, sec) }

    private fun start(intent: Intent) {
        item = runCatching { JSONObject(intent.getStringExtra("item") ?: "{}") }.getOrDefault(JSONObject())
        val url = item.optString("url")
        if (!url.startsWith("http://") && !url.startsWith("file:///")) { finish(); return }
        if (item.optString("key").isBlank()) item.put("key", url.substringBefore("?k="))
        title.text = item.optString("title", "Video"); noteBusy = 0; resumeOnReturn = true
        song.text = title.text; song.visibility = if (item.optString("kind") == "audio") View.VISIBLE else View.GONE
        val subs = item.optJSONArray("subs") ?: JSONArray()
        val cfgs = (0 until subs.length()).mapNotNull { i ->
            val s = subs.optJSONObject(i) ?: return@mapNotNull null
            val mime = when (s.optString("mime")) { "text/vtt" -> MimeTypes.TEXT_VTT; "text/x-ssa" -> MimeTypes.TEXT_SSA; else -> MimeTypes.APPLICATION_SUBRIP }
            MediaItem.SubtitleConfiguration.Builder(Uri.parse(s.optString("url"))).setMimeType(mime)
                .setLanguage(s.optString("lang").ifBlank { null }).setLabel(s.optString("lang").ifBlank { "Subtitles" })
                .setSelectionFlags(if (i == 0) C.SELECTION_FLAG_DEFAULT else 0).build()
        }
        val p = player ?: ExoPlayer.Builder(this, DefaultRenderersFactory(this).setEnableDecoderFallback(true))
            .setSeekBackIncrementMs(10_000).setSeekForwardIncrementMs(10_000).build().also { pl ->
                player = pl; view.player = pl
                // Show subtitles when the file has them (English, then Hindi, then any).
                pl.trackSelectionParameters = pl.trackSelectionParameters.buildUpon()
                    .setPreferredTextLanguages("en", "hi").setSelectUndeterminedTextLanguage(true).build()
                pl.addListener(object : Player.Listener {
                    // A song from an older PC app comes without its kind: it has sound and no picture.
                    override fun onTracksChanged(tracks: androidx.media3.common.Tracks) {
                        if (tracks.isEmpty || tracks.containsType(C.TRACK_TYPE_VIDEO) || song.visibility == View.VISIBLE) return
                        song.visibility = View.VISIBLE; awake()
                    }
                    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) = awake()
                    override fun onPlaybackStateChanged(state: Int) {
                        awake()
                        if (state == Player.STATE_ENDED) { remember(); finish() }
                        // "Loading…" only when it takes a moment (not for every jump), and never over another message.
                        ui.removeCallbacks(showLoading)
                        if (state == Player.STATE_BUFFERING) ui.postDelayed(showLoading, 1200) else if (note.text == "Loading…") ui.post(hideNote)
                    }
                    override fun onPlayerError(error: PlaybackException) {
                        val why = when (error.errorCode) {
                            PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED, PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT ->
                                "Can’t reach the PC. Is DropWave open on it, on the same Wi-Fi?"
                            PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS -> "The PC stopped sharing this file. Open it again from the library."
                            PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED, PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED ->
                                "This TV can’t open this kind of file. MP4 and MKV work best."
                            PlaybackException.ERROR_CODE_DECODER_INIT_FAILED, PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED, PlaybackException.ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES ->
                                "This TV can’t play this video’s format. Try another copy (H.264 or HEVC)."
                            else -> "Couldn’t play this file (${error.errorCodeName.removePrefix("ERROR_CODE_").lowercase().replace('_', ' ')})."
                        }
                        ui.removeCallbacks(showLoading); say(why, 0); view.showController()
                    }
                })
            }
        p.setMediaItem(MediaItem.Builder().setUri(url).setSubtitleConfigurations(cfgs).build())
        val at = TvLib.position(this, item.optString("key"))
        if (at > 20_000) { p.seekTo(at); say("Carrying on from ${time(at)}  ·  ◀ to go back", 4000) }
        p.prepare(); p.playWhenReady = true
        ui.removeCallbacks(save); ui.postDelayed(save, 5000)
    }

    private fun remember() {
        val p = player ?: return
        if (p.duration <= 0 || p.currentPosition < 5_000) return
        TvLib.remember(this, item, p.currentPosition, p.duration)
    }

    override fun dispatchKeyEvent(e: KeyEvent): Boolean {
        val p = player
        // The remote's own play / pause keys, whatever has focus.
        if (p != null && e.action == KeyEvent.ACTION_DOWN && e.repeatCount == 0) {
            val play = when (e.keyCode) {
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_HEADSETHOOK -> !p.playWhenReady
                KeyEvent.KEYCODE_MEDIA_PLAY -> true
                KeyEvent.KEYCODE_MEDIA_PAUSE -> false
                else -> null
            }
            if (play != null) { if (play) { p.play(); say("▶", 800) } else { p.pause(); view.showController() }; return true }
        }
        // Left / right always jump 10 s (hold to keep going), unless the bottom buttons (subtitles, settings) have focus.
        val onBottom = currentFocus?.id.let { it == androidx.media3.ui.R.id.exo_subtitle || it == androidx.media3.ui.R.id.exo_settings }
        if (p != null && e.action == KeyEvent.ACTION_DOWN && !onBottom) {
            when (e.keyCode) {
                KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> { p.seekBack(); say("◀◀  ${time(p.currentPosition)}", 1200); return true }
                KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> { p.seekForward(); say("${time(p.currentPosition)}  ▶▶", 1200); return true }
            }
        }
        if (p != null && e.action == KeyEvent.ACTION_DOWN && !view.isControllerFullyVisible) {
            when (e.keyCode) {
                // With the bar hidden, OK pauses (and shows the bar); down shows the bar.
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> {
                    if (p.isPlaying) { p.pause(); view.showController() } else { p.play(); say("▶", 800) }
                    return true
                }
            }
        }
        return super.dispatchKeyEvent(e)
    }

    override fun onPause() { super.onPause(); remember(); resumeOnReturn = player?.playWhenReady == true; player?.pause() }
    override fun onResume() { super.onResume(); if (resumeOnReturn && player?.playbackState.let { it == Player.STATE_READY || it == Player.STATE_BUFFERING }) player?.play() }
    override fun onDestroy() {
        ui.removeCallbacksAndMessages(null); remember()
        player?.release(); player = null
        DropWavePlugin.emitOnly("tvhost", com.getcapacitor.JSObject().put("type", "recent"))
        super.onDestroy()
    }
}
