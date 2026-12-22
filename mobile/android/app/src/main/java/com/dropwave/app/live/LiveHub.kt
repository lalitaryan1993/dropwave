package com.dropwave.app.live

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.MediaScannerConnection
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.PowerManager
import android.os.StatFs
import android.provider.MediaStore
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.concurrent.thread

/**
 * Joins the three parts of Go live: the screen (LiveActivity), the picture and sound (LiveEngine) and the
 * notification that keeps it going (LiveService). The screen may close while the engine runs on. Main thread only.
 */
object LiveHub {
    interface Screen { fun update(); fun ended(report: JSONObject); fun say(text: String) }

    lateinit var store: LiveStore; private set
    var engine: LiveEngine? = null; private set
    var screen: Screen? = null
    var front = false // DropWave's own live screen is what the user is looking at
        set(v) { field = v; onChange?.invoke() }
    var onChange: (() -> Unit)? = null // the service's notification
    var report: JSONObject? = null // of the last stream, until the user has seen it

    fun open(c: Context, s: Screen): LiveEngine {
        val app = c.applicationContext
        if (!::store.isInitialized) store = LiveStore(app)
        screen = s
        return engine ?: LiveEngine(app, store) { screen?.update(); onChange?.invoke() }.also { engine = it }
    }
    fun closed(s: Screen) { if (screen === s) screen = null; tidy() }
    /** No screen and nothing running: let go of the camera and the encoders. */
    fun tidy() { val e = engine ?: return; if (screen == null && !e.busy && onChange == null) { engine = null; e.release() } }

    // ---------- the saved copy ----------

    fun newRecording(c: Context): String {
        val name = "Live " + SimpleDateFormat("yyyy-MM-dd HH-mm-ss", Locale.US).format(Date()) + ".mp4"
        // From Android 11 an app may write its own video straight into Movies; Android 10 gets it copied there afterwards.
        val dir = if (Build.VERSION.SDK_INT >= 30) File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), "DropWave") else File(c.getExternalFilesDir(null), "live")
        dir.mkdirs()
        return File(dir, name).path
    }
    fun publish(c: Context, path: String, done: (Uri?) -> Unit) {
        val f = File(path)
        if (!f.exists() || f.length() == 0L) return done(null)
        if (Build.VERSION.SDK_INT >= 30) { MediaScannerConnection.scanFile(c, arrayOf(path), arrayOf("video/mp4")) { _, uri -> done(uri) }; return }
        thread(name = "dw-live-save") {
            done(runCatching {
                val v = android.content.ContentValues().apply {
                    put(MediaStore.Video.Media.DISPLAY_NAME, f.name); put(MediaStore.Video.Media.MIME_TYPE, "video/mp4"); put(MediaStore.Video.Media.RELATIVE_PATH, "Movies/DropWave")
                }
                val uri = c.contentResolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, v)!!
                c.contentResolver.openOutputStream(uri)!!.use { o -> f.inputStream().use { it.copyTo(o) } }
                f.delete(); uri
            }.getOrNull())
        }
    }

    // ---------- the phone's own health ----------

    fun phone(c: Context): JSONObject {
        val b = c.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = b?.let { it.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) * 100 / maxOf(1, it.getIntExtra(BatteryManager.EXTRA_SCALE, 100)) } ?: -1
        val cm = c.getSystemService(ConnectivityManager::class.java)
        val net = cm.getNetworkCapabilities(cm.activeNetwork)
        val free = runCatching { StatFs(Environment.getExternalStorageDirectory().path).availableBytes }.getOrDefault(-1)
        return JSONObject().put("battery", level).put("charging", (b?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0)
            .put("hot", if (Build.VERSION.SDK_INT >= 29) c.getSystemService(PowerManager::class.java).currentThermalStatus >= PowerManager.THERMAL_STATUS_SEVERE else false)
            .put("net", if (net == null || !net.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) "none" else if (net.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) "mobile" else "wifi")
            .put("free", free)
    }
}
