package com.dropwave.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.media.MediaCodec
import android.media.MediaFormat
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.Gravity
import android.view.KeyEvent
import android.view.Surface
import android.view.TextureView
import android.graphics.SurfaceTexture
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.TextView
import java.io.DataInputStream
import java.io.InputStream
import java.nio.ByteBuffer

/**
 * DropWave TV: a phone's screen, full screen, decoded by the TV's own hardware video decoder
 * (smooth and nearly instant). The phone sends the same stream it sends to a PC:
 * [u32 length][u8 type][u64 time µs][payload]; 0 frame, 1 codec config, 2 key frame,
 * 3 size (u32 w, u32 h), 4 sound (16-bit stereo 48 kHz PCM).
 */
class TvMirrorActivity : Activity(), TextureView.SurfaceTextureListener {
    private lateinit var view: TextureView
    private lateinit var label: TextView
    private val main = Handler(Looper.getMainLooper())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or WindowManager.LayoutParams.FLAG_FULLSCREEN)
        if (android.os.Build.VERSION.SDK_INT >= 27) setTurnScreenOn(true) // a screen arrives while the screensaver is on
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        val root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        // TextureView: works with every TV decoder (some, like Amlogic, refuse a SurfaceView's surface).
        view = TextureView(this)
        root.addView(view, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT, Gravity.CENTER))
        label = TextView(this).apply {
            setTextColor(Color.WHITE); textSize = 22f; setPadding(36, 18, 36, 18)
            setBackgroundColor(0xCC0A0C14.toInt()); text = "Showing ${intent.getStringExtra("from") ?: "a phone"}"
        }
        root.addView(label, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP or Gravity.CENTER_HORIZONTAL).apply { topMargin = 40 })
        main.postDelayed({ label.animate().alpha(0f).setDuration(600).start() }, 3500)
        setContentView(root)
        view.surfaceTextureListener = this
        current = this
    }

    /** Fit the phone's picture inside the TV screen, keeping its shape (portrait phones get bars). */
    fun fit(w: Int, h: Int) = main.post {
        val pw = (view.parent as View).width.toFloat(); val ph = (view.parent as View).height.toFloat()
        if (pw <= 0 || ph <= 0 || w <= 0 || h <= 0) return@post
        val k = minOf(pw / w, ph / h)
        view.layoutParams = FrameLayout.LayoutParams((w * k).toInt(), (h * k).toInt(), Gravity.CENTER)
    }

    override fun onSurfaceTextureAvailable(st: SurfaceTexture, width: Int, height: Int) { surface = Surface(st) }
    override fun onSurfaceTextureSizeChanged(st: SurfaceTexture, width: Int, height: Int) {}
    override fun onSurfaceTextureDestroyed(st: SurfaceTexture): Boolean { surface?.release(); surface = null; stopRequested = true; return true }
    override fun onSurfaceTextureUpdated(st: SurfaceTexture) {}

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_BACK) { stopRequested = true; finish(); return true }
        return super.onKeyDown(keyCode, event)
    }

    override fun onDestroy() { if (current === this) { current = null; surface = null }; super.onDestroy() }

    companion object {
        private const val TAG = "DropWave"
        @Volatile var current: TvMirrorActivity? = null
        @Volatile var surface: Surface? = null
        @Volatile var stopRequested = false

        /** Plays a phone's stream until it ends (runs on TvHost's connection thread). */
        fun play(ctx: Context, input: InputStream, from: String) {
            stopRequested = false
            surface = null // wait for this screen's own, fresh surface (never a closed one)
            ctx.startActivity(Intent(ctx, TvMirrorActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP).putExtra("from", from))
            val until = System.currentTimeMillis() + 8000
            while (surface == null && System.currentTimeMillis() < until) Thread.sleep(50)
            val out = surface ?: return
            val data = DataInputStream(input)
            var codec: MediaCodec? = null
            var audio: AudioTrack? = null
            var csd: ByteArray? = null
            var w = 0; var h = 0
            val info = MediaCodec.BufferInfo()
            fun drain(c: MediaCodec) {
                while (true) {
                    val o = c.dequeueOutputBuffer(info, 0)
                    if (o < 0) break
                    c.releaseOutputBuffer(o, true) // show at once: lowest delay
                }
            }
            var startedFor = ""
            fun start() {
                // Only when the picture really changed (size or settings): one decoder per surface.
                val key = "$w x $h ${csd?.contentHashCode()}"
                if (key == startedFor && codec != null) return
                startedFor = key
                codec?.let { runCatching { it.stop() }; runCatching { it.release() } }
                codec = null
                val f = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, w, h)
                if (android.os.Build.VERSION.SDK_INT >= 30) f.setInteger(MediaFormat.KEY_LOW_LATENCY, 1)
                val s = surface?.takeIf { it.isValid } ?: out
                val c = MediaCodec.createDecoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
                Log.i(TAG, "tv mirror: ${w}x$h on ${c.name}, size ok=${runCatching { c.codecInfo.getCapabilitiesForType(MediaFormat.MIMETYPE_VIDEO_AVC).videoCapabilities.isSizeSupported(w, h) }.getOrNull()}")
                c.configure(f, s, null, 0); c.start()
                codec = c
                // The stream's settings (SPS/PPS) go in first, as a codec-config buffer: every decoder takes that.
                csd?.let { cfg ->
                    val i = c.dequeueInputBuffer(500_000)
                    if (i >= 0) { c.getInputBuffer(i)!!.apply { clear(); put(cfg) }; c.queueInputBuffer(i, 0, cfg.size, 0, MediaCodec.BUFFER_FLAG_CODEC_CONFIG) }
                }
                current?.fit(w, h)
            }
            try {
                while (!stopRequested) {
                    val len = data.readInt()
                    val type = data.readUnsignedByte()
                    val pts = data.readLong()
                    if (len < 0 || len > 8_000_000) break
                    val buf = ByteArray(len); data.readFully(buf)
                    when (type) {
                        3 -> { val b = ByteBuffer.wrap(buf); w = b.int; h = b.int }
                        1 -> { csd = buf; if (w > 0) start() }
                        0, 2 -> {
                            val c = codec ?: continue
                            val i = c.dequeueInputBuffer(20_000)
                            if (i >= 0) {
                                c.getInputBuffer(i)!!.apply { clear(); put(buf) }
                                c.queueInputBuffer(i, 0, len, pts, if (type == 2) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0)
                            }
                            drain(c)
                        }
                        4 -> {
                            val a = audio ?: AudioTrack.Builder()
                                .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build())
                                .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(48000).setChannelMask(AudioFormat.CHANNEL_OUT_STEREO).build())
                                .setBufferSizeInBytes(48000 * 4 / 5).setTransferMode(AudioTrack.MODE_STREAM).build().also { it.play(); audio = it }
                            a.write(buf, 0, len, AudioTrack.WRITE_NON_BLOCKING)
                        }
                    }
                }
            } catch (e: Throwable) {
                if (!stopRequested) Log.w(TAG, "tv mirror ended", e)
            } finally {
                codec?.let { runCatching { it.stop() }; runCatching { it.release() } }
                audio?.let { runCatching { it.stop() }; it.release() }
                current?.let { a -> a.runOnUiThread { a.finish() } }
            }
        }
    }
}
