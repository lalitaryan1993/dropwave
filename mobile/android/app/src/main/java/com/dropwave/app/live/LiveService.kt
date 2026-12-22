package com.dropwave.app.live

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.projection.MediaProjectionManager
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat
import com.dropwave.app.Notifs
import com.dropwave.app.R
import org.json.JSONObject

/** Keeps a live stream (or a recording) going while the user is in a game or the screen is off, with controls in its notification. */
class LiveService : Service() {
    private var wake: PowerManager.WakeLock? = null
    private var wifi: WifiManager.WifiLock? = null
    private var bubble: LiveBubble? = null
    private var up = false
    private var shown = ""
    private var since = 0L

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val e = LiveHub.engine
        val action = intent?.action
        // Android wants the notification up before anything else, even when there is nothing left to do.
        val sharing = (action == GO || action == SCREEN) && intent.hasExtra("data")
        // Once it is up it stays as it is: asking again from the background (a tap on "Mute mic" inside a game)
        // is something newer Androids refuse for camera and microphone, and that would end the stream.
        if (!up || sharing) try { foreground(e, sharing); up = true } catch (x: Exception) {
            Log.w(TAG, "foreground", x); LiveHub.screen?.say("Android didn’t allow the live stream to start. Open this screen and try again.")
            if (e?.busy != true) quit()
            return START_NOT_STICKY
        }
        if (e == null) { quit(); return START_NOT_STICKY }
        if (bubble == null) bubble = LiveBubble(this, e, end = { finishLive(e) }) { startActivity(Intent(this, LiveActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        LiveHub.onChange = { refresh() }
        try {
            when (action) {
                GO, SCREEN -> {
                    if (sharing) {
                        @Suppress("DEPRECATION") val data = intent.getParcelableExtra<Intent>("data")!!
                        e.toScreen(getSystemService(MediaProjectionManager::class.java).getMediaProjection(Activity.RESULT_OK, data) ?: throw IllegalStateException("Screen sharing wasn’t allowed"))
                    }
                    if (action == GO) {
                        val live = intent.getBooleanExtra("live", true)
                        if (live) e.start(LiveHub.store.targets().filter { it.on })
                        if (!live || LiveHub.store.settings().getBoolean("record")) runCatching { e.record(LiveHub.newRecording(this)) }.onFailure { Log.w(TAG, "record", it); if (!live) throw IllegalStateException("Couldn’t start recording") }
                        hold()
                    }
                }
                RECORD -> if (e.recording) save(e.stopRecord(), null) else e.record(LiveHub.newRecording(this))
                MIC -> e.mic(!e.state().getBoolean("mic"))
                COVER -> e.scene(if (e.scene == "live") "break" else "live")
                STOP -> { finishLive(e); return START_NOT_STICKY }
            }
        } catch (x: Exception) {
            Log.w(TAG, "live", x)
            LiveHub.screen?.say(x.message ?: "Couldn’t start")
            if (e.screen && !e.on) e.toCamera()
        }
        if (!e.busy) quit() else refresh()
        return START_NOT_STICKY
    }

    private fun finishLive(e: LiveEngine) {
        val file = e.stopRecord()
        val r = e.stop()
        if (e.screen) e.toCamera()
        save(file, r)
        quit()
    }

    /** Puts the copy in the gallery, then shows the report. */
    private fun save(path: String?, report: JSONObject?) {
        val app = applicationContext
        val done = { uri: String -> Handler(Looper.getMainLooper()).post {
            val r = report
            if (r != null) { r.put("video", uri); LiveHub.report = r; LiveHub.screen?.ended(r) } else LiveHub.screen?.say(if (uri.isEmpty()) "The video wasn’t saved" else "Saved in your gallery, in DropWave")
        }; Unit }
        if (path == null) done("") else LiveHub.publish(app, path) { done(it?.toString() ?: "") }
    }

    private fun quit() {
        bubble?.hide(); bubble = null
        LiveHub.onChange = null
        stopForeground(STOP_FOREGROUND_REMOVE); stopSelf()
        LiveHub.tidy()
    }

    override fun onConfigurationChanged(c: android.content.res.Configuration) { super.onConfigurationChanged(c); bubble?.turned() }

    override fun onDestroy() {
        bubble?.hide()
        runCatching { wake?.release() }; runCatching { wifi?.release() }
        super.onDestroy()
    }

    @SuppressLint("WakelockTimeout") // released with the service
    private fun hold() {
        if (wake == null) wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "dropwave:live").apply { setReferenceCounted(false); acquire() }
        @Suppress("DEPRECATION")
        if (wifi == null) wifi = applicationContext.getSystemService(WifiManager::class.java).createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "dropwave:live").apply { setReferenceCounted(false); acquire() }
    }

    // ---------- notification ----------

    private fun foreground(e: LiveEngine?, sharing: Boolean) {
        val n = note(e)
        if (Build.VERSION.SDK_INT < 30) return startForeground(ID, n)
        var types = 0
        if (granted(Manifest.permission.CAMERA)) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
        if (granted(Manifest.permission.RECORD_AUDIO)) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
        if (sharing || e?.screen == true) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
        startForeground(ID, n, types)
    }
    private fun granted(p: String) = checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED
    private fun act(a: String) = PendingIntent.getService(this, a.hashCode(), Intent(this, LiveService::class.java).setAction(a), PendingIntent.FLAG_IMMUTABLE)

    private fun note(e: LiveEngine?): android.app.Notification {
        val hi = e?.hindi == true
        fun t(en: String, h: String) = if (hi) h else en
        val s = e?.state()
        val links = s?.optJSONObject("links") ?: JSONObject()
        val states = links.keys().asSequence().map { links.getJSONObject(it).getString("state") }.toList()
        val up = states.count { it == "live" }
        val title = when {
            e?.on != true -> t("Recording", "रिकॉर्ड हो रहा है")
            up == 0 -> t("Connecting…", "जुड़ रहा है…")
            else -> t("You’re live", "आप लाइव हैं")
        }
        val text = when {
            e?.on != true -> t("Tap to open", "खोलने के लिए टैप करें")
            e.scene != "live" -> t("Viewers see your cover, without sound", "दर्शकों को सिर्फ़ कवर दिख रहा है, आवाज़ बंद है")
            up < states.size -> t("$up of ${states.size} platforms connected", "${states.size} में से $up प्लैटफ़ॉर्म जुड़े")
            else -> t("Tap for chat and controls", "चैट और कंट्रोल के लिए टैप करें")
        }
        if (up > 0 && since == 0L) since = System.currentTimeMillis() - (s?.optLong("seconds") ?: 0) * 1000
        val open = PendingIntent.getActivity(this, ID, Intent(this, LiveActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val b = NotificationCompat.Builder(this, Notifs.CH_STATUS).setSmallIcon(R.drawable.ic_stat_dropwave).setContentTitle(title).setContentText(text)
            .setOngoing(true).setSilent(true).setColor(0xFFE5304A.toInt()).setContentIntent(open).setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .addAction(0, t("End", "बंद करें"), act(STOP))
        if (since > 0) b.setUsesChronometer(true).setWhen(since)
        if (e != null) {
            b.addAction(0, if (e.scene == "live") t("Hide picture", "तस्वीर छिपाएँ") else t("Show picture", "तस्वीर दिखाएँ"), act(COVER))
            b.addAction(0, if (s?.optBoolean("mic") == true) t("Mute mic", "माइक बंद") else t("Unmute mic", "माइक चालू"), act(MIC))
        }
        return b.build()
    }
    /** Only when what it says has changed: Android drops notifications that update every second. */
    private fun refresh() {
        val e = LiveHub.engine ?: return
        bubble?.sync(e.busy && e.screen && !LiveHub.front && LiveHub.store.settings().getBoolean("bubble"))
        val s = e.state(); val l = s.getJSONObject("links")
        val now = "${e.on} ${e.scene} ${s.getBoolean("mic")} " + l.keys().asSequence().joinToString { l.getJSONObject(it).getString("state") }
        if (now == shown) return
        shown = now
        getSystemService(android.app.NotificationManager::class.java).notify(ID, note(e))
    }

    companion object {
        private const val TAG = "DropWaveLive"
        private const val ID = 7340
        const val GO = "live.go"; const val SCREEN = "live.screen"; const val RECORD = "live.record"; const val STOP = "live.stop"; const val MIC = "live.mic"; const val COVER = "live.cover"
        fun send(c: Context, action: String, live: Boolean = true, data: Intent? = null) {
            val i = Intent(c, LiveService::class.java).setAction(action).putExtra("live", live)
            if (data != null) i.putExtra("data", data)
            c.startForegroundService(i)
        }
    }
}
