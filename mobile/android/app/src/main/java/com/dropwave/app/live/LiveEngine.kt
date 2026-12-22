package com.dropwave.app.live

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.MediaRecorder
import android.media.projection.MediaProjection
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.MotionEvent
import android.view.Surface
import android.view.View
import com.pedro.common.ConnectChecker
import com.pedro.encoder.input.gl.render.filters.BaseFilterRender
import com.pedro.encoder.input.gl.render.filters.BeautyFilterRender
import com.pedro.encoder.input.gl.render.filters.ContrastFilterRender
import com.pedro.encoder.input.gl.render.filters.GreyScaleFilterRender
import com.pedro.encoder.input.gl.render.filters.NoFilterRender
import com.pedro.encoder.input.gl.render.filters.SaturationFilterRender
import com.pedro.encoder.input.gl.render.filters.TemperatureFilterRender
import com.pedro.encoder.input.gl.render.filters.`object`.ImageObjectFilterRender
import com.pedro.encoder.input.sources.audio.MicrophoneSource
import com.pedro.encoder.input.sources.audio.MixAudioSource
import com.pedro.encoder.input.sources.video.Camera2Source
import com.pedro.encoder.input.sources.video.ScreenSource
import com.pedro.encoder.input.video.CameraHelper
import com.pedro.library.base.recording.RecordController
import com.pedro.library.multiple.MultiStream
import com.pedro.library.multiple.MultiType
import com.pedro.library.view.RenderErrorCallback
import org.json.JSONArray
import org.json.JSONObject

/**
 * The stream itself: one camera (or screen) picture and one sound, encoded once, sent to up to 4 platforms
 * and to a file. Each platform connects, drops and comes back on its own. Everything here runs on the main thread.
 */
class LiveEngine(private val ctx: Context, private val store: LiveStore, private val changed: () -> Unit) {
    /** One platform's connection. */
    private inner class Slot(val type: MultiType, val index: Int) : ConnectChecker {
        var target: LiveStore.Target? = null
        var state = "idle" // idle | connecting | live | retrying | failed
        var error = ""
        var bps = 0L
        var bytes = 0L
        fun clear() { target = null; state = "idle"; error = ""; bps = 0; bytes = 0 }
        private fun set(s: String, e: String = "") { if (target == null) return; state = s; error = e; if (s != "live") bps = 0; changed() }
        override fun onConnectionStarted(url: String) { if (state != "retrying") set("connecting") }
        override fun onConnectionSuccess() {
            client().setReTries(300) // it worked once, so a drop is the network: keep trying for 20 minutes
            set("live")
            if (startedAt == 0L) { startedAt = SystemClock.elapsedRealtime(); changed() }
        }
        override fun onConnectionFailed(reason: String) {
            if (target == null) return
            Log.w(TAG, "${target?.kind}: connection failed") // (never the address: it holds the key)
            if (client().reTry(4000, reason)) set("retrying") else set("failed", "Couldn’t connect. Check the address and the key.")
        }
        override fun onNewBitrate(bitrate: Long) { if (target != null) { bps = bitrate; bytes += bitrate / 8 } } // (once a second)
        override fun onDisconnect() {}
        override fun onAuthError() { set("failed", "The platform refused this key") }
        override fun onAuthSuccess() {}
        fun client() = stream.getStreamClient(type, index)
    }

    private val rtmp = Array(LiveLogic.MAX_TARGETS) { Slot(MultiType.RTMP, it) }
    private val srt = Array(LiveLogic.MAX_TARGETS) { Slot(MultiType.SRT, it) }
    private val slots get() = rtmp.asList() + srt
    private val stream = MultiStream(ctx, rtmp.map { it as ConnectChecker }.toTypedArray(), null, srt.map { it as ConnectChecker }.toTypedArray(), null,
        Camera2Source(ctx), MicrophoneSource(MediaRecorder.AudioSource.CAMCORDER))
    private val main = Handler(Looper.getMainLooper())

    private var ready = false
    private var problem = ""
    private var portrait = true
    private var width = 1280; private var height = 720; private var fps = 30
    private var front = false; private var torch = false; private var zoom = 1f
    private var micOn = true
    private var micId = 0
    private var projection: MediaProjection? = null
    private var overlay = ImageObjectFilterRender()
    var scene = "live"; private set
    private var soonUntil = 0L

    var on = false; private set // the user pressed Go live and hasn't ended it
    private var beats = 0
    private var recordPath = ""
    val recording get() = stream.isRecording
    val busy get() = on || recording
    private var startedAt = 0L
    private var recordAt = 0L
    private var bitrate = 0; private var maxBitrate = 0; private var calm = 0; private var lowest = 0
    private val marks = ArrayList<Long>()
    val screen get() = stream.videoSource is ScreenSource

    private val beat = object : Runnable { override fun run() { tick(); main.postDelayed(this, 1000) } }

    init {
        slots.forEach { it.client().setLogs(false) } // it would write a line for every packet
        stream.getGlInterface().setRenderErrorCallback(object : RenderErrorCallback { override fun onRenderError(error: RuntimeException) { Log.w(TAG, "render", error) } })
        main.post(beat)
    }

    // ---------- picture ----------

    /** Takes over size and quality from the settings. Not while live. */
    fun prepare() {
        if (busy) return
        val s = store.settings()
        if (stream.isOnPreview) stream.stopPreview()
        portrait = s.getBoolean("portrait"); fps = s.getInt("fps")
        ready = false; problem = ""
        for (h in listOf(s.getInt("height"), 720, 480).distinct()) {
            height = h; width = if (h == 480) 848 else h * 16 / 9
            maxBitrate = s.getInt("kbps") * 1000
            for (f in listOf(fps, 30).distinct()) {
                ready = runCatching {
                    stream.prepareVideo(width, height, maxBitrate, f, 2, rotation()) && stream.prepareAudio(44100, true, 128_000, false, false)
                }.onFailure { Log.w(TAG, "prepare ${height}p$f", it) }.getOrDefault(false)
                if (ready) { fps = f; break }
            }
            if (ready) break
        }
        if (!ready) problem = "This phone can’t prepare the camera or the video. Close other camera apps and try again."
        else if (height != s.getInt("height") || fps != s.getInt("fps")) problem = "This camera can’t do that quality, so it is ${height}p at $fps."
        bitrate = maxBitrate
        // A screen where nothing moves (a menu, a card game) sends no pictures of its own, and the platform would call
        // the stream dead. The library only listens to this before the picture starts, so it is on for the camera too.
        stream.getGlInterface().setForceRender(true, fps)
        orient(); changed()
    }
    private fun rotation() = if (portrait) 90 else 0
    // By the chosen shape, not by how the screen happens to be turned (a game may turn it).
    private fun orient() { stream.getGlInterface().setCameraOrientation(if (screen) 0 else if (portrait) 0 else 270) }

    fun show(surface: Surface, w: Int, h: Int) {
        if (!ready || !surface.isValid) return
        runCatching {
            if (stream.isOnPreview) stream.stopPreview()
            stream.startPreview(surface, w, h)
        }.onFailure { problem = "The camera didn’t open. Another app may be using it."; Log.w(TAG, "preview", it) }
        fresh()
    }
    /** The window went away. While live or recording the picture goes on without it. */
    fun hide() {
        if (!busy && screen) toCamera()
        if (stream.isOnPreview) runCatching { stream.stopPreview() }
    }
    // The picture pipeline was started: it knows nothing of the filters and camera settings yet.
    private fun fresh() { orient(); filters(); audio(); main.postDelayed({ camera() }, 400); changed() }

    fun filters() {
        val gl = stream.getGlInterface()
        val look: BaseFilterRender = when (store.settings().getString("look")) {
            "soft" -> BeautyFilterRender()
            "warm" -> TemperatureFilterRender().apply { temperature = 0.35f }
            "cool" -> TemperatureFilterRender().apply { temperature = -0.35f }
            "vivid" -> SaturationFilterRender().apply { saturation = 0.35f }
            "crisp" -> ContrastFilterRender().apply { contrast = 0.62f }
            "mono" -> GreyScaleFilterRender()
            else -> NoFilterRender()
        }
        val first = if (screen) NoFilterRender() else look
        if (gl.filtersCount() == 2) { gl.setFilter(0, first); return paint() } // the cover stays on all the while
        // Just started: nothing goes out until the title or cover is in place.
        gl.muteVideo()
        main.removeCallbacks(unhide); main.postDelayed(unhide, 350)
        gl.clearFilters()
        gl.addFilter(first)
        overlay = ImageObjectFilterRender()
        paint()
        gl.addFilter(overlay)
    }
    private val unhide = Runnable { stream.getGlInterface().unMuteVideo() }
    private fun left() = maxOf(0, (soonUntil - SystemClock.elapsedRealtime() + 999) / 1000)
    private fun paint() {
        val w = if (portrait) height else width; val h = if (portrait) width else height
        overlay.setImage(LiveOverlay.draw(w, h, store.settings(), store.logo(), scene, left(), hindi))
        overlay.setScale(100f, 100f); overlay.setPosition(0f, 0f)
    }
    var hindi = false
    fun repaint() { paint(); changed() }

    fun scene(name: String) {
        if (name !in LiveOverlay.SCENES) return
        scene = name
        if (name == "soon") soonUntil = SystemClock.elapsedRealtime() + store.settings().getInt("wait") * 60_000L
        paint(); audio(); changed()
    }

    // ---------- camera ----------

    private val cam get() = stream.videoSource as? Camera2Source
    fun flip() { cam?.let { torch = false; zoom = 1f; runCatching { it.switchCamera() }.onSuccess { front = !front }.onFailure { problem = "Couldn’t switch the camera" }; main.postDelayed({ camera() }, 500); changed() } }
    fun torch(on: Boolean) { cam?.let { c -> runCatching { if (on) c.enableLantern() else c.disableLantern(); torch = c.isLanternEnabled() }; changed() } }
    fun zoom(z: Float) { cam?.let { c -> runCatching { val r = c.getZoomRange(); zoom = z.coerceIn(r.lower, minOf(r.upper, 10f)); c.setZoom(zoom) } } }
    fun focus(v: View, x: Float, y: Float) {
        val t = SystemClock.uptimeMillis()
        val e = MotionEvent.obtain(t, t, MotionEvent.ACTION_DOWN, x, y, 0)
        runCatching { cam?.tapToFocus(v, e) }; e.recycle()
    }
    fun light(level: Int) { runCatching { cam?.setExposure(level) } }
    private fun camera() {
        val c = cam ?: return
        if (!c.isRunning()) return
        runCatching { if (store.settings().getBoolean("steady")) c.enableVideoStabilization() else c.disableVideoStabilization() }
        if (torch) runCatching { c.enableLantern() }
        if (zoom != 1f) runCatching { c.setZoom(zoom) }
    }

    // ---------- screen (games, apps) ----------

    fun toScreen(p: MediaProjection) {
        projection = p
        val gone = object : MediaProjection.Callback() { override fun onStop() { main.post { if (projection === p) toCamera() } } }
        p.registerCallback(gone, main)
        try {
            stream.changeVideoSource(ScreenSource(ctx, p))
            runCatching { stream.changeAudioSource(MixAudioSource(p, null, MediaRecorder.AudioSource.DEFAULT)) }.onFailure { problem = "This phone doesn’t let other apps’ sound through. Your microphone still works."; Log.w(TAG, "game sound", it) }
        } catch (e: Exception) {
            Log.w(TAG, "screen", e); problem = "Couldn’t show the screen"; toCamera(); return
        }
        orient(); filters(); audio(); changed()
    }
    fun toCamera(asked: Boolean = false) {
        val p = projection; projection = null
        if (stream.audioSource !is MicrophoneSource) runCatching { stream.changeAudioSource(MicrophoneSource(MediaRecorder.AudioSource.CAMCORDER)) }.onFailure { Log.w(TAG, "mic", it) }
        if (screen) {
            // Sharing was stopped while live: cover the picture first, so the room isn't shown by surprise.
            if (busy && !asked) scene = "break"
            front = false; torch = false; zoom = 1f
            runCatching { stream.changeVideoSource(Camera2Source(ctx)) }.onFailure { problem = "The camera didn’t open"; Log.w(TAG, "camera", it) }
        }
        runCatching { p?.stop() }
        orient(); filters(); audio(); main.postDelayed({ camera() }, 500); changed()
    }

    // ---------- sound ----------

    fun mic(on: Boolean) { micOn = on; audio(); changed() }
    fun useMic(id: Int) { micId = id; audio(); changed() }
    private fun mics() = ctx.getSystemService(AudioManager::class.java).getDevices(AudioManager.GET_DEVICES_INPUTS).filter {
        it.type in setOf(AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_HEADSET, 26 /* BLE headset */)
    }
    fun audio() {
        val s = store.settings()
        val covered = scene != "live"
        val dev = mics().firstOrNull { it.id == micId }
        val mic = if (micOn) s.getDouble("micGain").toFloat() else 0f
        runCatching {
            when (val a = stream.audioSource) {
                is MicrophoneSource -> { a.microphoneVolume = mic; if (covered || !micOn) a.mute() else a.unMute(); a.setPreferredDevice(dev) }
                is MixAudioSource -> { a.microphoneVolume = mic; a.internalVolume = s.getDouble("gameGain").toFloat(); if (covered) a.mute() else a.unMute(); a.setPreferredDevice(dev) }
                else -> {}
            }
        }.onFailure { Log.w(TAG, "sound", it) }
    }

    // ---------- live ----------

    fun start(targets: List<LiveStore.Target>) {
        if (on) return
        if (!ready) throw IllegalStateException(problem.ifEmpty { "The camera isn’t ready yet" })
        if (targets.isEmpty()) throw IllegalStateException("Choose where to go live first")
        slots.forEach { it.clear() }
        problem = ""; startedAt = 0; marks.clear(); bitrate = maxBitrate; lowest = maxBitrate; calm = 0
        val warm = stream.getGlInterface().isRunning()
        on = true
        try {
            for (t in targets) {
                val list = if (LiveLogic.isSrt(t.url)) srt else rtmp
                val slot = list.first { it.target == null }
                slot.target = t; slot.state = "connecting"
                slot.client().setReTries(3)
                stream.startStream(slot.type, slot.index, LiveLogic.endpoint(t.url, t.key))
            }
        } catch (e: Exception) { Log.w(TAG, "start", e); stop(); throw IllegalStateException("Couldn’t start the video. Close other camera apps and try again.") }
        runCatching { stream.setVideoBitrateOnFly(bitrate) }
        if (!warm) fresh() else { audio(); changed() }
    }

    /** Tries one platform again after it failed. */
    fun again(id: String) {
        val s = slots.firstOrNull { it.target?.id == id && it.state == "failed" } ?: return
        val t = store.targets().firstOrNull { it.id == id } ?: return
        s.target = t; s.error = ""
        // (never stopped and started: that would restart the picture for the other platforms too)
        s.client().setReTries(3)
        s.state = if (s.client().reTry(300, "again", LiveLogic.endpoint(t.url, t.key))) "connecting" else "failed"
        changed()
    }

    fun record(path: String) {
        if (recording) return
        val warm = stream.getGlInterface().isRunning()
        recordPath = path; recordAt = SystemClock.elapsedRealtime()
        stream.startRecord(path, object : RecordController.Listener {
            override fun onStatusChange(status: RecordController.Status) { main.post { changed() } }
            override fun onError(e: Exception) { Log.w(TAG, "record", e); main.post { problem = "Saving the video stopped. Is the phone full?"; changed() } }
        })
        if (!warm) fresh() else audio()
    }
    /** Answers the finished file, or null. */
    fun stopRecord(): String? {
        if (!recording) return null
        runCatching { stream.stopRecord() }.onFailure { Log.w(TAG, "stop record", it) }
        return recordPath.also { recordPath = "" }
    }

    /** Ends everything. Answers the report for the user. */
    fun stop(): JSONObject {
        val sum = JSONObject().put("seconds", seconds()).put("bytes", sent()).put("dropped", dropped()).put("lowest", lowest).put("max", maxBitrate)
            .put("platforms", JSONArray(used().map { JSONObject().put("name", it.target?.name).put("ok", it.bytes > 0) }))
            .put("marks", marksJson())
        on = false
        for (s in slots) if (s.target != null) { val t = s.type; val i = s.index; s.clear(); runCatching { stream.stopStream(t, i) } }
        runCatching { if (stream.isStreaming) stream.stopStream() }.onFailure { Log.w(TAG, "stop", it) }
        startedAt = 0
        scene = "live"
        if (stream.isOnPreview) { paint(); audio() }
        changed()
        return sum
    }

    fun mark(): Boolean { if (!busy) return false; marks.add(seconds()); changed(); return true }
    private fun marksJson() = JSONArray(marks.map { LiveLogic.clock(it) })
    private fun seconds() = when { startedAt > 0 -> (SystemClock.elapsedRealtime() - startedAt) / 1000; recording -> (SystemClock.elapsedRealtime() - recordAt) / 1000; else -> 0 }
    private fun used() = slots.filter { it.target != null }
    private fun sent() = used().sumOf { it.bytes }
    private fun dropped() = used().sumOf { runCatching { it.client().getDroppedVideoFrames() }.getOrDefault(0L) }

    private fun tick() {
        if (scene == "soon" && stream.getGlInterface().isRunning()) paint()
        // The library's frame limit makes up for every slow second later, with bursts of double speed. Start it afresh now and then.
        if (busy && ++beats % 4 == 0) stream.getGlInterface().forceFpsLimit(fps)
        if (!on) { if (recording) changed(); return }
        val up = used().filter { it.state == "live" }
        if (store.settings().getBoolean("auto") && up.isNotEmpty()) {
            val stuck = up.any { runCatching { it.client().hasCongestion() }.getOrDefault(false) }
            calm = if (stuck) 0 else calm + 1
            val next = LiveLogic.nextBitrate(bitrate, maxBitrate, stuck, calm)
            if (next != bitrate) { bitrate = next; lowest = minOf(lowest, next); calm = 0; runCatching { stream.setVideoBitrateOnFly(next) } }
        }
        changed()
    }

    /** All the page needs. No keys, no full addresses. */
    fun state(): JSONObject = JSONObject().put("ready", ready).put("problem", problem).put("on", on).put("recording", recording).put("seconds", seconds())
        .put("source", if (screen) "screen" else "camera").put("front", front).put("torch", torch).put("zoom", zoom.toDouble()).put("mic", micOn).put("scene", scene)
        .put("height", height).put("fps", fps).put("bitrate", bitrate).put("maxBitrate", maxBitrate).put("bytes", sent()).put("dropped", dropped()).put("marks", marksJson())
        .put("mics", JSONArray(mics().map { JSONObject().put("id", it.id).put("name", it.productName.toString()) })).put("micId", micId)
        .put("links", JSONObject().apply { used().forEach { this.put(it.target!!.id, JSONObject().put("state", it.state).put("error", it.error).put("bps", it.bps)) } })

    fun release() {
        main.removeCallbacksAndMessages(null)
        val p = projection; projection = null
        runCatching { if (recording) stream.stopRecord() }
        used().forEach { val t = it.type; val i = it.index; it.clear(); runCatching { stream.stopStream(t, i) } }
        runCatching { stream.release() }
        runCatching { p?.stop() }
    }

    companion object { private const val TAG = "DropWaveLive" }
}
