package com.dropwave.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.app.Service
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import android.media.MediaRecorder
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.PowerManager
import android.os.StatFs
import android.os.SystemClock
import android.provider.MediaStore
import android.util.Log
import android.util.Range
import android.util.Size
import android.view.OrientationEventListener
import android.view.Surface
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import java.io.DataOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URLEncoder
import java.nio.ByteBuffer
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

/**
 * Home camera: an old phone that watches a room. It goes on with the screen off, and a notification always shows it.
 *  - "home": short clips, sent to the PC and removed here once the PC has them. While the PC or the Wi-Fi is off they
 *    wait here, the oldest going first when the space given to them is full.
 *  - "video": an ordinary long video with the screen off, saved to the gallery. Needs no PC.
 * The live picture is only sent while somebody watches it.
 */
object HomeCam {
    const val TAG = "DropWaveCam"
    const val MODE_HOME = "home"
    const val MODE_VIDEO = "video"

    fun prefs(c: Context) = c.getSharedPreferences("homecam", Context.MODE_PRIVATE)
    fun dir(c: Context) = File(c.filesDir, "homecam").apply { mkdirs() }

    /** "1735123456789_118000.mp4": when it began and how long it is. */
    fun clipName(start: Long, ms: Long) = "${start}_$ms.mp4"
    fun parse(name: String): Pair<Long, Long>? {
        val m = Regex("""^(\d{13})_(\d{1,8})\.mp4$""").matchEntire(name) ?: return null
        return m.groupValues[1].toLong() to m.groupValues[2].toLong()
    }
    fun waiting(c: Context): List<File> = dir(c).listFiles()?.filter { parse(it.name) != null }?.sortedBy { it.name }.orEmpty()

    /** Which clips have to go so that the rest fits. Oldest first. */
    fun overflow(sizes: List<Long>, max: Long): Int {
        var total = sizes.sum(); var n = 0
        while (total > max && n < sizes.size) total -= sizes[n++]
        return n
    }

    /** 0 fine, 1 warm (send less), 2 too hot (rest). It has to cool down well before it starts again. */
    fun heat(now: Int, batteryC: Float, thermal: Int): Int = when {
        batteryC >= 49f || thermal >= 4 -> 2
        now == 2 && (batteryC >= 44f || thermal >= 3) -> 2
        batteryC >= 43f || thermal >= 2 -> 1
        now == 1 && batteryC >= 41f -> 1
        else -> 0
    }

    /** How a picture from the sensor has to be turned to stand upright. */
    fun turn(sensor: Int, device: Int, front: Boolean): Int = ((sensor + (if (front) -device else device)) % 360 + 360) % 360

    /** What to ask the encoder for next, so that about [want] bits a second come out. */
    fun askFor(want: Int, asked: Int, real: Long): Int =
        if (real <= 0 || real in (want * 85L / 100)..(want * 115L / 100)) asked else (asked.toLong() * want / real).coerceIn(asked / 2L, asked * 3L / 2).coerceIn(want / 6L, want.toLong()).toInt()
    const val CLOSED = "The phone closed the camera by itself, mostly to save battery."
    const val RESTARTED = "The phone was restarted, so the camera is off."
    private fun boots(c: Context) = android.provider.Settings.Global.getInt(c.contentResolver, android.provider.Settings.Global.BOOT_COUNT, 0)

    /** It was on, and nobody stopped it: some phones close apps with the screen off. Says so, once, with a tap to go on. */
    @Synchronized fun lost(c: Context): Boolean {
        val p = prefs(c)
        if (HomeCamService.instance != null || !p.getBoolean("on", false)) return false
        val why = if (p.getInt("boots", 0) != boots(c)) RESTARTED else CLOSED
        p.edit().putBoolean("on", false).putString("ended", why).commit()
        dir(c).listFiles()?.filter { it.name.endsWith(".part") }?.forEach { it.delete() }
        // Only told, also when DropWave is open: a camera never goes on without a tap.
        val go = PendingIntent.getActivity(c, 7354, Intent(c, HomeCamActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE)
        Notifs.post(c, 7354, NotificationCompat.Builder(c, Notifs.CH_TRANSFERS).setSmallIcon(R.drawable.ic_stat_dropwave).setContentTitle("The camera stopped").setContentText("$why Tap to start it again.")
            .setStyle(NotificationCompat.BigTextStyle().bigText("$why Tap to start it again.")).setPriority(NotificationCompat.PRIORITY_HIGH).setAutoCancel(true).setContentIntent(go))
        return true
    }
    fun begun(c: Context) = prefs(c).edit().putBoolean("on", true).putInt("boots", boots(c)).apply()

    fun state(c: Context): JSObject {
        lost(c)
        val s = HomeCamService.instance
        val p = prefs(c)
        val w = waiting(c)
        return JSObject().put("on", s != null).put("mode", s?.mode ?: p.getString("mode", MODE_HOME)).put("since", s?.since ?: 0L)
            .put("front", s?.front ?: p.getBoolean("front", false)).put("sound", s?.sound ?: p.getBoolean("sound", true)).put("torch", s?.torch ?: false)
            .put("problem", s?.problem ?: p.getString("ended", "")).put("heat", s?.heat ?: 0).put("live", s?.watching ?: false)
            .put("waiting", w.size).put("waitingBytes", w.sumOf { it.length() }).put("keepMb", p.getInt("keepMb", 2000))
            .put("follow", s?.following ?: p.getBoolean("follow", false)).put("bright", (s?.bright ?: 0f).toDouble()).put("spin", p.getInt("spin", 0)).put("hold", s?.hold ?: false).put("closed", s == null && p.getString("ended", "") == CLOSED).put("view", 1)
            .put("free", StatFs(c.filesDir.path).availableBytes).put("saved", s?.saved ?: 0).put("pc", if (s != null) p.getString("pc", "") else if (Link.isConnected()) Link.pcName(c) else "")
    }
    fun tell(c: Context) = DropWavePlugin.emit("homecam", state(c))

    /** The clips belong to the PC the camera was started for. After pairing again its key is new, its name is not. */
    fun mine(c: Context): Boolean {
        val p = prefs(c); val name = p.getString("pc", "").orEmpty()
        return Link.isConnected() && (Link.pcKey(c) == p.getString("pcKey", "") || (name.isNotEmpty() && name == Link.pcName(c)))
    }

    @Volatile private var sending = false
    /** Sends what still waits here while the camera is off: the last clip after Stop, or all of them once the PC is back. */
    fun send(ctx: Context) {
        val c = ctx.applicationContext
        synchronized(this) { if (sending || HomeCamService.instance != null || waiting(c).isEmpty()) return; sending = true }
        thread(name = "dw-homecam-rest") {
            val wake = c.getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "dropwave:homecam-rest").apply { acquire(20 * 60_000L) }
            try {
                var missed = 0
                while (HomeCamService.instance == null && missed < 3) {
                    val f = waiting(c).firstOrNull() ?: break
                    if (mine(c) && Link.clipOk() && Link.sendClip(f)) { f.delete(); missed = 0; tell(c) } else { missed++; Thread.sleep(5000) }
                }
            } catch (e: Exception) { Log.w(TAG, "rest", e) } finally { sending = false; runCatching { wake.release() } }
        }
    }

    /** Start (from this page: at once; for the PC: Android wants a tap on this phone first). */
    fun ask(c: Context, mode: String, front: Boolean, sound: Boolean, onScreen: Boolean, follow: Boolean? = null): String {
        if (follow != null) prefs(c).edit().putBoolean("follow", follow).apply()
        prefs(c).edit().putString("mode", if (mode == MODE_VIDEO) MODE_VIDEO else MODE_HOME).putBoolean("front", front).putBoolean("sound", sound).putString("ended", "").apply()
        return Launch.openOrNotify(c, Intent(c, HomeCamActivity::class.java), onScreen, "Start the home camera?", "Your PC asks to use this phone as a home camera. Tap to start it.")
    }
    fun stop(c: Context) { if (HomeCamService.instance != null) c.startService(Intent(c, HomeCamService::class.java).setAction(HomeCamService.ACTION_STOP)) }

    /** A command from the PC. */
    fun command(c: Context, o: JSObject) {
        val s = HomeCamService.instance
        when (o.optString("do")) {
            "start" -> if (s == null) { val r = ask(c, MODE_HOME, o.optBoolean("front"), o.optBoolean("sound", true), false); Link.post("homecam", state(c).put("asked", r)); return }
            "stop" -> { stop(c); return }
            "live" -> { s?.watch(o.optString("token")); return }
            "unwatch" -> { s?.unwatch(); return }
            "set" -> { if (o.has("front")) s?.flip(o.optBoolean("front")); if (o.has("torch")) s?.light(o.optBoolean("torch"))
                if (o.has("z")) s?.aim(CamAim(o.optDouble("z", 1.0).toFloat(), o.optDouble("x", .5).toFloat(), o.optDouble("y", .5).toFloat()))
                if (o.has("follow")) s?.follow(o.optBoolean("follow")); if (o.has("bright")) s?.brighten(o.optDouble("bright", 0.0).toFloat()); if (o.has("spin")) s?.spin(o.optInt("spin")); if (o.has("hold")) s?.hold(o.optBoolean("hold")); return }
        }
        Link.post("homecam", state(c))
    }
}

class HomeCamService : Service() {
    var mode = HomeCam.MODE_HOME; private set
    val since = System.currentTimeMillis()
    @Volatile var front = false; private set
    @Volatile var sound = true; private set
    @Volatile var torch = false; private set
    @Volatile var problem = ""; private set
    @Volatile var heat = 0; private set
    @Volatile var saved = 0; private set
    @Volatile private var stopping = false
    val watching get() = live != null

    private val camThread = HandlerThread("dw-homecam").apply { start() }
    private val cam = Handler(camThread.looper)
    private var device: CameraDevice? = null
    private var session: CameraCaptureSession? = null
    @Volatile private var surface: Surface? = null // the encoder's
    @Volatile private var gl: CamGl? = null
    @Volatile private var finder: CamFollow? = null
    @Volatile var following = false; private set
    @Volatile var bright = 0f; private set
    @Volatile var hold = false; private set // keep this view when nobody watches any more
    private var source = Size(1920, 1080)
    private var video: MediaCodec? = null
    private var size = Size(1280, 720)
    private var fps = 15
    private var bitrate = 1_200_000
    private var asked = 0; private var weighed = 0L; private var weighing = 0L // see weigh()
    @Volatile private var lastFrame = 0L
    @Volatile private var opening = 0 // each try to open the camera has a number; an old one's answer is ignored
    @Volatile private var devTurn = 0
    private var orient: OrientationEventListener? = null
    private var wake: PowerManager.WakeLock? = null
    private var wifi: WifiManager.WifiLock? = null
    private var thermal = 0
    private var thermalListener: Any? = null
    private val threads = ArrayList<Thread>()

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) { stopSelf(); return START_NOT_STICKY }
        if (instance === this || stopping) return START_NOT_STICKY
        val p = HomeCam.prefs(this)
        mode = p.getString("mode", HomeCam.MODE_HOME)!!; front = p.getBoolean("front", false)
        sound = p.getBoolean("sound", true) && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        try {
            if (Build.VERSION.SDK_INT >= 30) startForeground(NOTIF_ID, note(), ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA or (if (sound) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0))
            else startForeground(NOTIF_ID, note())
        } catch (e: Exception) { Log.w(HomeCam.TAG, "foreground", e); end("Android didn’t let the camera start. Open DropWave and try again."); return START_NOT_STICKY }
        // Stopped and started again at once: the one before still finishes its last clip.
        if (instance != null) { Handler(mainLooper).postDelayed({ if (!stopping) onStartCommand(intent, flags, startId) }, 300); return START_NOT_STICKY }
        instance = this
        getSystemService(android.app.NotificationManager::class.java).cancel(7354)
        // The clips of this camera belong to the PC it was started for, not to any PC that connects later.
        p.edit().putString("pcKey", Link.pcKey(this)).putString("pc", Link.pcName(this)).putString("ended", "").apply(); HomeCam.begun(this)
        HomeCam.dir(this).listFiles()?.filter { it.name.endsWith(".part") }?.forEach { it.delete() } // cut off by a crash or a dead battery
        wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "dropwave:homecam").apply { acquire() }
        @Suppress("DEPRECATION")
        wifi = (applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "dropwave:homecam").apply { acquire() }
        orient = object : OrientationEventListener(this) {
            override fun onOrientationChanged(d: Int) { if (d == ORIENTATION_UNKNOWN) return; val near = (d + 45) / 90 * 90 % 360; if (near != devTurn && kotlin.math.abs(((d - near + 540) % 360) - 180) < 30) { devTurn = near; turned() } }
        }.apply { if (canDetectOrientation()) enable() }
        watchHeat()
        if (mode == HomeCam.MODE_VIDEO) { fps = 30; bitrate = 6_000_000 }
        try { prepareVideo() } catch (e: Exception) { Log.w(HomeCam.TAG, "encoder", e); end("This phone can’t prepare the video. Close other camera apps and try again."); return START_NOT_STICKY }
        lastFrame = System.currentTimeMillis()
        if (p.getBoolean("follow", false)) follow(true)
        cam.post { openCamera() }
        run("dw-homecam-video") { videoLoop() }
        if (sound) run("dw-homecam-sound") { soundLoop() }
        if (mode == HomeCam.MODE_HOME) run("dw-homecam-send") { sendLoop() }
        cam.postDelayed(check, 5000)
        HomeCam.tell(this)
        return START_NOT_STICKY
    }

    private fun run(name: String, f: () -> Unit) { threads += thread(name = name) { try { f() } catch (_: InterruptedException) {} catch (e: Throwable) { if (!stopping) { Log.w(HomeCam.TAG, name, e); if (name != "dw-homecam-send") end("The video stopped: ${e.message}") } } } }

    /** Ends by itself, and remembers why, so that the user finds out. */
    private fun end(why: String) {
        HomeCam.prefs(this).edit().putString("ended", why).apply()
        problem = why
        Notifs.post(this, NOTIF_ID + 1, NotificationCompat.Builder(this, Notifs.CH_TRANSFERS).setSmallIcon(R.drawable.ic_stat_dropwave).setContentTitle("The camera stopped").setContentText(why).setAutoCancel(true).setContentIntent(Notifs.openApp(this)))
        Handler(mainLooper).post { stopSelf() }
    }

    private fun note(): android.app.Notification {
        val stop = PendingIntent.getService(this, NOTIF_ID, Intent(this, HomeCamService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(this, Notifs.CH_STATUS).setSmallIcon(R.drawable.ic_stat_dropwave)
            .setContentTitle(if (mode == HomeCam.MODE_VIDEO) "Recording a video" else "Home camera is on")
            .setContentText(problem.ifEmpty { "It goes on with the screen off. Tap Stop to end." })
            .setOngoing(true).setSilent(true).setWhen(since).setUsesChronometer(true)
            .addAction(0, "Stop", stop).setContentIntent(Notifs.openApp(this)).build()
    }
    private fun say(p: String) { if (p == problem) return; problem = p; runCatching { getSystemService(android.app.NotificationManager::class.java).notify(NOTIF_ID, note()) }; HomeCam.tell(this) }

    override fun onDestroy() {
        stopping = true
        cam.removeCallbacksAndMessages(null)
        orient?.disable()
        if (Build.VERSION.SDK_INT >= 29) (thermalListener as? PowerManager.OnThermalStatusChangedListener)?.let { runCatching { getSystemService(PowerManager::class.java).removeThermalStatusListener(it) } }
        live?.close(); live = null
        // Finishing the last clip takes a moment, and the camera has to be let go first.
        cam.post { closeCamera(); camThread.quitSafely() }
        val left = threads.toList()
        thread(name = "dw-homecam-end") {
            left.filter { it.name != "dw-homecam-send" }.forEach { it.join(3000) }
            finishClip()
            finder?.close(); gl?.close()
            runCatching { video?.stop() }; runCatching { video?.release() }; surface?.release()
            left.forEach { it.interrupt() }
            runCatching { wifi?.release() }; runCatching { wake?.release() }
            if (instance === this) { HomeCam.prefs(this).edit().putBoolean("on", false).commit(); instance = null }
            HomeCam.tell(applicationContext)
            HomeCam.send(applicationContext)
        }
        super.onDestroy()
    }

    // ---------- camera ----------

    private fun cams() = getSystemService(CameraManager::class.java)
    private fun camId(): String? {
        val want = if (front) CameraCharacteristics.LENS_FACING_FRONT else CameraCharacteristics.LENS_FACING_BACK
        return cams().cameraIdList.firstOrNull { cams().getCameraCharacteristics(it).get(CameraCharacteristics.LENS_FACING) == want } ?: cams().cameraIdList.firstOrNull()
    }
    private fun turn(): Int = camId()?.let { HomeCam.turn(cams().getCameraCharacteristics(it).get(CameraCharacteristics.SENSOR_ORIENTATION) ?: 90, devTurn + HomeCam.prefs(this).getInt("spin", 0), front) } ?: 0
    private fun turned() { gl?.turn = turn(); live?.sizeAgain(); live?.view(true) }

    private fun prepareVideo() {
        val id = camId() ?: throw Exception("No camera")
        val h = if (mode == HomeCam.MODE_VIDEO) 1080 else 720
        // One size for both cameras, so that switching doesn't end the clip.
        val sizes = cams().cameraIdList.mapNotNull { cams().getCameraCharacteristics(it).get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)?.getOutputSizes(SurfaceTexture::class.java)?.toList() }
        size = listOf(Size(h * 16 / 9, h), Size(1280, 720)).firstOrNull { s -> sizes.all { s in it } }
            ?: cams().getCameraCharacteristics(id).get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)!!.getOutputSizes(SurfaceTexture::class.java).filter { it.width in 640..1920 }.maxByOrNull { it.width * it.height } ?: Size(640, 480)
        // Taken larger than it is kept: room to zoom in without losing detail.
        source = listOf(Size(1920, 1080), size).first { s -> s == size || sizes.all { s in it } }
        val f = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, size.width, size.height).apply {
            setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
            setInteger(MediaFormat.KEY_BIT_RATE, bitrate)
            setInteger(MediaFormat.KEY_FRAME_RATE, fps)
            setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 2)
        }
        val c = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
        // Days of recordings have to fit: some phones otherwise use twice of what they were given in a noisy, dark room.
        if (mode == HomeCam.MODE_HOME && c.codecInfo.getCapabilitiesForType(MediaFormat.MIMETYPE_VIDEO_AVC).encoderCapabilities.isBitrateModeSupported(MediaCodecInfo.EncoderCapabilities.BITRATE_MODE_CBR)) f.setInteger(MediaFormat.KEY_BITRATE_MODE, MediaCodecInfo.EncoderCapabilities.BITRATE_MODE_CBR)
        c.configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        surface = c.createInputSurface(); c.start(); video = c
        gl = CamGl(surface!!, source.width, source.height, size.width, size.height, fps).also { g -> g.turn = turn(); finder = CamFollow(this, g) { live?.view(false) } }
    }

    private fun closeCamera() { opening++; runCatching { session?.close() }; session = null; runCatching { device?.close() }; device = null }

    @SuppressLint("MissingPermission")
    private fun openCamera() {
        closeCamera()
        if (stopping || heat == 2) return
        val n = opening; val out = gl?.input ?: return
        fun again(why: String) { if (n != opening || stopping) return; closeCamera(); say(why); cam.postDelayed({ openCamera() }, 5000) }
        try {
            cams().openCamera(camId() ?: throw Exception("No camera"), object : CameraDevice.StateCallback() {
                override fun onOpened(d: CameraDevice) {
                    if (stopping || n != opening) { d.close(); return }
                    device = d
                    try {
                        @Suppress("DEPRECATION")
                        d.createCaptureSession(listOf(out), object : CameraCaptureSession.StateCallback() {
                            override fun onConfigured(s: CameraCaptureSession) { if (n != opening) return; session = s; repeat(); say("") }
                            override fun onConfigureFailed(s: CameraCaptureSession) = again("The camera refused this video size. Trying again.")
                        }, cam)
                    } catch (e: Exception) { again("The camera didn’t open. Trying again.") }
                }
                override fun onDisconnected(d: CameraDevice) { d.close(); again("Another app is using the camera. It comes back by itself.") }
                override fun onError(d: CameraDevice, error: Int) { d.close(); again("The camera didn’t open. Trying again.") }
            }, cam)
        } catch (e: Exception) { Log.w(HomeCam.TAG, "open", e); again("The camera didn’t open. Trying again.") }
    }

    private fun repeat() {
        val d = device ?: return; val s = session ?: return; val out = gl?.input ?: return
        runCatching {
            val info = cams().getCameraCharacteristics(d.id)
            val want = if (heat > 0) 10 else fps
            // The smallest top speed that is enough; the lower its bottom, the brighter the picture at night.
            val range = info.get(CameraCharacteristics.CONTROL_AE_AVAILABLE_TARGET_FPS_RANGES)?.sortedWith(compareBy({ if (it.upper >= want) it.upper else 1000 - it.upper }, { it.lower }))?.firstOrNull() ?: Range(15, 30)
            val r = d.createCaptureRequest(CameraDevice.TEMPLATE_RECORD).apply {
                addTarget(out)
                set(CaptureRequest.CONTROL_AE_TARGET_FPS_RANGE, range)
                info.get(CameraCharacteristics.CONTROL_AE_COMPENSATION_RANGE)?.let { set(CaptureRequest.CONTROL_AE_EXPOSURE_COMPENSATION, ((if (bright < 0) -it.lower else it.upper) * bright).toInt()) }
                set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO)
                set(CaptureRequest.FLASH_MODE, if (torch && !front) CaptureRequest.FLASH_MODE_TORCH else CaptureRequest.FLASH_MODE_OFF)
            }
            s.setRepeatingRequest(r.build(), null, cam)
        }.onFailure { Log.w(HomeCam.TAG, "repeat", it) }
    }

    fun flip(toFront: Boolean) { cam.post { if (front != toFront) { front = toFront; torch = false; HomeCam.prefs(this).edit().putBoolean("front", front).apply(); newClip = true; gl?.jump(CamAim()); openCamera(); turned(); HomeCam.tell(this) } } }
    /** Looks there. By hand, so the view no longer goes after people. */
    fun aim(a: CamAim) { if (following) follow(false); gl?.aim = Framing.fit(a) }
    fun follow(on: Boolean) { following = on; HomeCam.prefs(this).edit().putBoolean("follow", on).apply(); finder?.set(on && heat < 2, heat > 0); if (!on) live?.view(true); HomeCam.tell(this) }
    fun brighten(b: Float) { bright = if (b.isFinite()) b.coerceIn(-1f, 1f) else 0f; gl?.bright = bright; cam.post { repeat() }; HomeCam.tell(this) }
    /** Turned by hand: a phone that looks straight down can't know which way is up. */
    fun spin(d: Int) { HomeCam.prefs(this).edit().putInt("spin", ((d / 90 * 90) % 360 + 360) % 360).apply(); newClip = true; gl?.jump(CamAim()); turned(); HomeCam.tell(this) }
    fun hold(on: Boolean) { hold = on; HomeCam.tell(this) }
    fun light(on: Boolean) { cam.post { torch = on && !front; repeat(); HomeCam.tell(this) } }

    // ---------- watching over it ----------

    private val check = object : Runnable {
        override fun run() {
            if (stopping) return
            val b = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            val level = b?.getIntExtra(BatteryManager.EXTRA_LEVEL, 100) ?: 100
            val plugged = (b?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0
            if (level <= 5 && !plugged) return end("The battery is almost empty. Connect the charger and start it again.")
            setHeat(HomeCam.heat(heat, (b?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 300) ?: 300) / 10f, thermal))
            val free = StatFs(filesDir.path).availableBytes
            if (mode == HomeCam.MODE_VIDEO && free < 400_000_000L) return end("This phone is almost full. The video until now is saved.")
            // No picture for a while though nothing said so: some phones do this. Open the camera again.
            if (heat < 2 && System.currentTimeMillis() - lastFrame > 15_000) { Log.w(HomeCam.TAG, "no picture"); lastFrame = System.currentTimeMillis(); openCamera() }
            cam.postDelayed(this, 5000)
        }
    }

    private fun watchHeat() {
        if (Build.VERSION.SDK_INT < 29) return
        val l = PowerManager.OnThermalStatusChangedListener { thermal = it }
        runCatching { getSystemService(PowerManager::class.java).addThermalStatusListener(mainExecutor, l); thermalListener = l }
    }
    private fun give(bits: Int) { asked = bits; weighed = 0; weighing = 0; runCatching { video?.setParameters(Bundle().apply { putInt(MediaCodec.PARAMETER_KEY_VIDEO_BITRATE, bits) }) } }
    /** Some phones make twice of what they were asked for, and days of recordings have to fit: so weigh what really comes out, and ask for less (or more again). */
    private fun weigh(bytes: Int) {
        if (mode != HomeCam.MODE_HOME) return
        val now = SystemClock.elapsedRealtime()
        if (weighing == 0L) { weighing = now; return }
        weighed += bytes
        if (now - weighing < 8000) return
        val real = weighed * 8000 / (now - weighing); val next = HomeCam.askFor(if (heat > 0) bitrate / 2 else bitrate, if (asked > 0) asked else bitrate, real)
        Log.i("DropWaveCam", "video ${real / 1000} kbps, asked ${asked / 1000}, next ${next / 1000}")
        if (next != asked) give(next) else { weighed = 0; weighing = 0 }
    }
    private fun setHeat(h: Int) {
        if (h == heat) return
        val was = heat; heat = h
        gl?.fps = if (h > 0) 10 else fps; finder?.set(following && h < 2, h > 0)
        give(if (h > 0) bitrate / 2 else bitrate)
        if (h == 2) { closeCamera(); newClip = true; say("The phone is too hot, so the camera rests. It starts again when it is cooler.") }
        else if (was == 2) { say(""); lastFrame = System.currentTimeMillis(); openCamera() } else { repeat(); HomeCam.tell(this) }
    }

    // ---------- clips ----------

    private val lock = Any()
    private var mux: MediaMuxer? = null
    private var muxV = -1; private var muxA = -1
    private var clipStart = 0L // pts of its first picture
    private var clipLast = 0L
    private var clipA = -1L
    private var clipWall = 0L
    private var clipFile: File? = null
    private var clipUri: android.net.Uri? = null
    private var clipFd: android.os.ParcelFileDescriptor? = null
    private var vFormat: MediaFormat? = null
    private var aFormat: MediaFormat? = null
    @Volatile private var newClip = false
    private val clipUs get() = if (mode == HomeCam.MODE_VIDEO) 600_000_000L else 120_000_000L

    private fun beginClip(pts: Long) {
        val m = if (mode == HomeCam.MODE_VIDEO && Build.VERSION.SDK_INT >= 29) {
            val name = "DropWave ${java.text.SimpleDateFormat("yyyy-MM-dd HH-mm-ss", java.util.Locale.US).format(java.util.Date())}.mp4"
            val v = ContentValues().apply { put(MediaStore.MediaColumns.DISPLAY_NAME, name); put(MediaStore.MediaColumns.MIME_TYPE, "video/mp4"); put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/DropWave"); put(MediaStore.MediaColumns.IS_PENDING, 1) }
            clipUri = contentResolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, v) ?: throw Exception("Couldn’t save to the gallery")
            clipFd = contentResolver.openFileDescriptor(clipUri!!, "rw")!!
            MediaMuxer(clipFd!!.fileDescriptor, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        } else {
            clipFile = File(HomeCam.dir(this), "${System.currentTimeMillis()}.part")
            MediaMuxer(clipFile!!.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        }
        m.setOrientationHint(turn())
        muxV = m.addTrack(vFormat!!); muxA = if (sound) aFormat?.let { m.addTrack(it) } ?: -1 else -1
        m.start()
        mux = m; clipStart = pts; clipLast = pts; clipA = -1; clipWall = System.currentTimeMillis(); newClip = false
    }

    private fun finishClip() = synchronized(lock) {
        val m = mux ?: return; mux = null
        val ms = (clipLast - clipStart) / 1000
        val good = runCatching { m.stop() }.onFailure { Log.w(HomeCam.TAG, "clip", it) }.isSuccess && ms > 500
        runCatching { m.release() }; runCatching { clipFd?.close() }; clipFd = null
        clipUri?.let { u -> if (good) contentResolver.update(u, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null) else contentResolver.delete(u, null, null) }
        clipFile?.let { f ->
            if (!good) f.delete()
            else if (mode == HomeCam.MODE_VIDEO) { // Android 9 and older: an ordinary file in Movies
                val to = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), "DropWave").apply { mkdirs() }.resolve("DropWave $clipWall.mp4")
                runCatching { f.copyTo(to); f.delete(); android.media.MediaScannerConnection.scanFile(this, arrayOf(to.path), null, null) }
            } else f.renameTo(File(HomeCam.dir(this), HomeCam.clipName(clipWall, ms)))
        }
        clipUri = null; clipFile = null
        if (good) saved++
        if (mode == HomeCam.MODE_HOME) {
            val w = HomeCam.waiting(this)
            repeat(HomeCam.overflow(w.map { it.length() }, HomeCam.prefs(this).getInt("keepMb", 2000) * 1_000_000L)) { w[it].delete() }
        }
        HomeCam.tell(this)
    }

    private fun videoLoop() {
        val c = video!!; val info = MediaCodec.BufferInfo(); var shift = Long.MIN_VALUE
        while (!stopping) {
            val i = c.dequeueOutputBuffer(info, 50_000)
            if (i == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) { vFormat = c.outputFormat; continue }
            if (i < 0) { if (newClip && System.currentTimeMillis() - lastFrame > 3000) finishClip(); continue }
            val b = c.getOutputBuffer(i)!!
            b.position(info.offset); b.limit(info.offset + info.size)
            if (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0 && info.size > 0) {
                lastFrame = System.currentTimeMillis()
                // Some cameras count from another clock than the microphone.
                val now = System.nanoTime() / 1000
                if (shift == Long.MIN_VALUE || kotlin.math.abs(now - info.presentationTimeUs - shift) > 5_000_000) shift = (now - info.presentationTimeUs).let { if (kotlin.math.abs(it) > 1_000_000) it else 0 }
                val pts = info.presentationTimeUs + shift
                val key = info.flags and MediaCodec.BUFFER_FLAG_KEY_FRAME != 0
                live?.video(b.duplicate(), info.size, pts, key)
                weigh(info.size)
                synchronized(lock) {
                    if (key && mux != null && (newClip || pts - clipStart >= clipUs || pts < clipLast)) finishClip()
                    if (mux == null && key && (!sound || aFormat != null || System.currentTimeMillis() - since > 5000)) beginClip(pts)
                    mux?.let { m -> if (pts > clipLast || pts == clipStart) { info.presentationTimeUs = pts - clipStart; m.writeSampleData(muxV, b, info); clipLast = pts } }
                }
            }
            c.releaseOutputBuffer(i, false)
        }
    }

    @SuppressLint("MissingPermission")
    private fun soundLoop() {
        val rate = 44100
        val min = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val rec = AudioRecord(MediaRecorder.AudioSource.CAMCORDER, rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(min * 4, 32768))
        val c = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
        try {
            c.configure(MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, rate, 1).apply { setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC); setInteger(MediaFormat.KEY_BIT_RATE, 64_000); setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384) }, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            c.start(); rec.startRecording()
            val pcm = ByteArray(4096); val info = MediaCodec.BufferInfo()
            while (!stopping) {
                val n = rec.read(pcm, 0, pcm.size)
                if (n <= 0) { Thread.sleep(50); continue }
                val at = System.nanoTime() / 1000 - n * 1_000_000L / (rate * 2)
                val i = c.dequeueInputBuffer(20_000)
                if (i >= 0) { c.getInputBuffer(i)!!.apply { clear(); put(pcm, 0, n) }; c.queueInputBuffer(i, 0, n, at, 0) }
                while (true) {
                    val o = c.dequeueOutputBuffer(info, 0)
                    if (o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) { aFormat = c.outputFormat; live?.soundFormat(); continue }
                    if (o < 0) break
                    val b = c.getOutputBuffer(o)!!
                    if (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0 && info.size > 0) {
                        b.position(info.offset); b.limit(info.offset + info.size)
                        live?.audio(b.duplicate(), info.size, info.presentationTimeUs)
                        synchronized(lock) { val t = info.presentationTimeUs - clipStart; if (mux != null && muxA >= 0 && t > clipA && t >= 0) { clipA = t; info.presentationTimeUs = t; mux!!.writeSampleData(muxA, b, info) } }
                    }
                    c.releaseOutputBuffer(o, false)
                }
            }
        } finally { runCatching { rec.stop() }; rec.release(); runCatching { c.stop() }; c.release() }
    }

    // ---------- to the PC ----------

    private fun sendLoop() {
        while (!stopping) {
            val f = HomeCam.waiting(this).firstOrNull()
            if (f == null || !HomeCam.mine(this)) { Thread.sleep(3000); continue }
            if (Link.clipOk() && Link.sendClip(f)) { f.delete(); HomeCam.tell(this) } else Thread.sleep(10_000)
        }
    }

    @Volatile private var live: Live? = null
    fun watch(token: String) { if (token.isEmpty() || stopping) return; live?.close(); live = Live(token).also { it.begin() }; HomeCam.tell(this) }
    fun unwatch() { live?.close(); live = null; if (!following && !hold) gl?.aim = CamAim(); HomeCam.tell(this) } // recordings show the whole room again

    /** The picture for whoever watches: [u32 length][u8 type][u64 time][data], as in the webcam. 5 and 6 are the sound. */
    private inner class Live(val token: String) {
        private inner class Piece(val type: Int, val pts: Long, val data: ByteArray)
        private val q = ArrayBlockingQueue<Piece>(240)
        @Volatile private var closed = false
        @Volatile private var needKey = true
        private var conn: HttpURLConnection? = null

        fun begin() {
            sizeAgain(); view(true); soundFormat()
            runCatching { video?.setParameters(Bundle().apply { putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0) }) }
            thread(name = "dw-homecam-live") {
                try {
                    val c = Link.stream(token) ?: throw Exception("No PC"); conn = c
                    val out = DataOutputStream(c.outputStream.buffered(128 * 1024))
                    while (!closed) {
                        view(false)
                        val p = q.poll(1, TimeUnit.SECONDS) ?: continue
                        out.writeInt(p.data.size); out.writeByte(p.type); out.writeLong(p.pts); out.write(p.data); if (q.isEmpty()) out.flush()
                    }
                    out.close(); c.responseCode
                } catch (e: Exception) { if (!closed) Log.i(HomeCam.TAG, "live ended: ${e.message}") }
                finally { runCatching { conn?.disconnect() }; if (live === this) { live = null; HomeCam.tell(this@HomeCamService) } }
            }
        }
        fun close() { closed = true }
        private fun put(p: Piece): Boolean = q.offer(p)
        fun sizeAgain() { put(Piece(3, 0, ByteBuffer.allocate(12).putInt(size.width).putInt(size.height).putInt(turn()).array())) }
        private var lastView = ""; private var viewAt = 0L
        /** Where the camera looks and who is there, a few times a second while it changes. */
        @Synchronized fun view(now: Boolean) {
            val g = gl ?: return; val t = System.currentTimeMillis(); if (!now && t - viewAt < 120) return
            fun r(v: Float) = Math.round(v * 1000) / 1000.0
            val f = finder; val a = g.now
            val j = org.json.JSONObject().put("z", r(a.z)).put("x", r(a.x)).put("y", r(a.y)).put("follow", following).put("ms", f?.ms ?: 0).put("broken", f?.broken ?: false)
                .put("people", org.json.JSONArray(f?.people.orEmpty().map { b -> org.json.JSONArray(listOf(r(b.l), r(b.t), r(b.r), r(b.b))) })).toString()
            if (j == lastView && !now) return
            lastView = j; viewAt = t; put(Piece(7, 0, j.toByteArray()))
        }
        fun soundFormat() { if (sound) aFormat?.getByteBuffer("csd-0")?.duplicate()?.let { b -> b.rewind(); put(Piece(5, 0, ByteArray(b.remaining()).also { b.get(it) })) } }
        private fun config() {
            val f = vFormat ?: return; var all = ByteArray(0)
            for (k in listOf("csd-0", "csd-1")) f.getByteBuffer(k)?.duplicate()?.let { b -> b.rewind(); all += ByteArray(b.remaining()).also { b.get(it) } }
            put(Piece(1, 0, all))
        }
        fun video(b: ByteBuffer, n: Int, pts: Long, key: Boolean) {
            if (needKey) { if (!key) return; config(); needKey = false }
            if (!put(Piece(if (key) 2 else 0, pts, ByteArray(n).also { b.get(it) }))) { q.clear(); needKey = true; sizeAgain(); soundFormat() } // the Wi-Fi can't keep up: go on from the next whole picture
        }
        fun audio(b: ByteBuffer, n: Int, pts: Long) { if (!needKey) q.offer(Piece(6, pts, ByteArray(n).also { b.get(it) })) }
    }

    companion object {
        const val ACTION_STOP = "com.dropwave.app.HOMECAM_STOP"
        private const val NOTIF_ID = 7352
        @Volatile var instance: HomeCamService? = null
    }
}

/** Asks for what is missing, then starts the camera (Android wants this while DropWave is on screen). */
class HomeCamActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val need = buildList {
            add(Manifest.permission.CAMERA)
            if (HomeCam.prefs(this@HomeCamActivity).getBoolean("sound", true)) add(Manifest.permission.RECORD_AUDIO)
            if (Build.VERSION.SDK_INT >= 33) add(Manifest.permission.POST_NOTIFICATIONS)
            if (Build.VERSION.SDK_INT < 29 && HomeCam.prefs(this@HomeCamActivity).getString("mode", "") == HomeCam.MODE_VIDEO) add(Manifest.permission.WRITE_EXTERNAL_STORAGE)
        }.filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
        if (need.isEmpty()) go() else requestPermissions(need.toTypedArray(), 6)
    }
    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        go()
    }
    private fun go() {
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) ContextCompat.startForegroundService(this, Intent(this, HomeCamService::class.java))
        else { HomeCam.prefs(this).edit().putString("ended", "Allow the camera to use this.").apply(); HomeCam.tell(this) }
        finish()
    }
}
