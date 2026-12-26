package com.dropwave.app

import android.Manifest
import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.media.AudioManager
import android.net.Uri
import android.provider.MediaStore
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Log
import android.view.WindowManager
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File
import java.net.Inet4Address
import java.net.NetworkInterface
import kotlin.math.roundToInt

/**
 * Native side of the DropWave app (the page talks to it as Capacitor.Plugins.DropWave):
 *  - files: download (pinned HTTPS or DownloadManager), "Share → DropWave", local IPs for the scan
 *  - notifications for files/messages from the PC, and the background connection (keepAlive)
 *  - full screen for viewing / controlling a PC
 *  - Phone on PC: battery, volume, notifications (listener), what's playing, clipboard, Find my phone
 * Events to the page: shared, notifAction, battery, volume, clip, ring, phoneNotifs, phoneMedia.
 */
@CapacitorPlugin(name = "DropWave")
class DropWavePlugin : Plugin() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var pendingShare: JSObject? = null
    private var lastBattery = -1
    private var lastCharging = false
    private val receivers = mutableListOf<BroadcastReceiver>()

    override fun load() {
        instance = this
        rescueAsk = bridge.registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.StartIntentSenderForResult()) { rescueAnswered() }
        Notifs.ensureChannels(context)
        PhoneControls.watch(context) { emit("controls", PhoneControls.state(context)) }
        // Battery: tell the page when the level or charging changes.
        register(IntentFilter(Intent.ACTION_BATTERY_CHANGED)) { i ->
            val level = battery(i)
            val charging = charging(i)
            if (level != lastBattery || charging != lastCharging) {
                lastBattery = level; lastCharging = charging
                emit("battery", JSObject().put("battery", level).put("charging", charging))
            }
        }
        // Media volume changed (buttons, another app, or the PC).
        register(IntentFilter("android.media.VOLUME_CHANGED_ACTION").apply { addAction("android.media.STREAM_MUTE_CHANGED_ACTION") }) { i ->
            val stream = i.getIntExtra("android.media.EXTRA_VOLUME_STREAM_TYPE", -1)
            if (stream == -1 || stream == AudioManager.STREAM_MUSIC) emit("volume", volumeState())
        }
        // Calls: ringing / on a call / ended (with the number once the call log permission is allowed).
        register(IntentFilter(android.telephony.TelephonyManager.ACTION_PHONE_STATE_CHANGED)) { i -> Calls.onPhoneState(context, i) }
        // New SMS (only the system may send this broadcast: BROADCAST_SMS).
        val smsReceiver = object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) = Sms.onReceived(context, i) }
        ContextCompat.registerReceiver(context, smsReceiver, IntentFilter(android.provider.Telephony.Sms.Intents.SMS_RECEIVED_ACTION),
            "android.permission.BROADCAST_SMS", null, ContextCompat.RECEIVER_EXPORTED)
        receivers += smsReceiver
        // Clipboard: Android only reports changes while DropWave is on screen.
        clipboard().addPrimaryClipChangedListener { clip()?.let { emit("clip", it) } }
        val intent = activity.intent
        if (isShare(intent)) collectShare(intent, false)
    }

    override fun handleOnDestroy() {
        receivers.forEach { runCatching { context.unregisterReceiver(it) } }
        receivers.clear()
        scope.cancel()
        if (instance === this) instance = null
        super.handleOnDestroy()
    }

    private fun register(filter: IntentFilter, onReceive: (Intent) -> Unit) {
        val r = object : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) = onReceive(i) }
        ContextCompat.registerReceiver(context, r, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
        receivers += r
    }

    // ---------- full screen (viewing / controlling a PC's screen) ----------

    /** on: landscape, no status/navigation bars, screen kept on. off: back to normal. */
    @PluginMethod
    fun setImmersive(call: PluginCall) {
        val on = call.getBoolean("on", false) == true
        activity.runOnUiThread {
            val a = activity
            a.requestedOrientation = if (on) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            val c = WindowCompat.getInsetsController(a.window, a.window.decorView)
            if (on) {
                c.hide(WindowInsetsCompat.Type.systemBars())
                c.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                a.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            } else {
                c.show(WindowInsetsCompat.Type.systemBars())
                a.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }
        call.resolve()
    }

    // ---------- encryption ----------

    /** Trust this PC certificate fingerprint (hex SHA-256) from now on. */
    @PluginMethod
    fun pinCert(call: PluginCall) {
        Pins.add(context, call.getString("fp", ""))
        call.resolve()
    }

    // ---------- notifications ----------

    override fun handleOnResume() {
        super.handleOnResume()
        onScreen = true
        pendingAction?.let { emit("action", JSObject().put("action", it)) } // e.g. the PC asked for a scan
        Notifs.cancelAll(context) // the page shows everything now
        emit("access", JSObject()) // a permission may have changed while we were away
    }

    override fun handleOnPause() {
        super.handleOnPause()
        onScreen = false
    }

    @PluginMethod
    fun showNotification(call: PluginCall) {
        val id = call.getString("id", "dropwave")!!
        Log.i(TAG, "notification ${call.getString("kind")} $id" + if (onScreen) " (on screen: skipped)" else "")
        if (onScreen) { call.resolve(JSObject().put("shown", false)); return } // the page's own cards/toasts show it
        Notifs.show(context, id, call.getString("kind", "text")!!, call.getString("title", "DropWave")!!, call.getString("body", "")!!)
        call.resolve()
    }

    @PluginMethod
    fun cancelNotify(call: PluginCall) {
        call.getString("id")?.let { Notifs.cancel(context, it) } ?: Notifs.cancelAll(context)
        call.resolve()
    }

    /** on=true: stay connected in the background (and ask for the notification permission once). */
    @PluginMethod
    fun keepAlive(call: PluginCall) {
        val on = call.getBoolean("on", true) == true
        val i = Intent(context, KeepAliveService::class.java).putExtra("text", call.getString("text", "Connected"))
        try {
            if (on) {
                askNotificationPermission()
                context.startForegroundService(i)
            } else {
                context.stopService(i)
            }
            call.resolve()
        } catch (e: Exception) {
            // Android 12+ refuses to start a foreground service while the app is in the background.
            Log.w(TAG, "keepAlive($on) failed", e)
            call.reject(e.message)
        }
    }

    private fun askNotificationPermission() {
        if (Build.VERSION.SDK_INT < 33) return
        val p = Manifest.permission.POST_NOTIFICATIONS
        if (ContextCompat.checkSelfPermission(context, p) == PackageManager.PERMISSION_GRANTED) return
        val sp = context.getSharedPreferences("dropwave", Context.MODE_PRIVATE)
        if (sp.getBoolean("askedNotif", false)) return // ask once; after that it's in Android settings
        sp.edit().putBoolean("askedNotif", true).apply()
        ActivityCompat.requestPermissions(activity, arrayOf(p), 7301)
    }

    // ---------- phone on PC ----------

    /** Battery, model, Android version, media volume and whether notification access is on. */
    @PluginMethod
    fun phoneStatus(call: PluginCall) {
        val b = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val maker = Build.MANUFACTURER.orEmpty()
        val model = Build.MODEL.orEmpty().let { if (maker.isNotEmpty() && !it.lowercase().startsWith(maker.lowercase())) "${maker.replaceFirstChar { c -> c.uppercase() }} $it" else it }
        val v = volumeState()
        call.resolve(JSObject()
            .put("battery", battery(b))
            .put("charging", charging(b))
            .put("model", model)
            .put("android", Build.VERSION.RELEASE)
            .put("volume", v.getInteger("volume"))
            .put("volumeMax", v.getInteger("volumeMax"))
            .put("muted", v.getBool("muted"))
            .put("notifAccess", PhoneListener.enabled(context))
            .put("photosAccess", PhotoLibrary.access(context))
            .put("callsAccess", Calls.access(context))
            .put("smsAccess", Sms.access(context))
            .put("filesAccess", PhoneFiles.access())
            .put("controlAccess", ControlService.enabled(context))
            .put("mirroring", MirrorService.running)
            .put("unrestricted", Access.unrestricted(context))
            .put("maker", Oem.brand())
            .put("edition", if (BuildConfig.PLAY) "play" else "full"))
    }

    // ---------- permissions & privacy ----------

    @PluginMethod
    fun accessState(call: PluginCall) = call.resolve(Access.state(context))

    /** Ask Android for a group (or open the settings page for access only settings can grant). */
    @PluginMethod
    fun requestAccess(call: PluginCall) {
        when (val g = call.getString("group", "")!!) {
            "notifAccess" -> return openNotifAccess(call)
            "files" -> return openFilesAccess(call)
            "control" -> return openControlAccess(call)
            "usage" -> { runCatching { activity.startActivity(Apps.usageIntent()) }; return call.resolve() }
            "battery" -> {
                // Google Play build: no REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, so Android's battery list instead.
                if (BuildConfig.PLAY) {
                    if (runCatching { activity.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) }.isFailure) openAppSettings(call) else call.resolve()
                    return
                }
                // Android's own "Let app always run in background?" dialog.
                val i = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}"))
                if (runCatching { activity.startActivity(i) }.isFailure) openAppSettings(call) else call.resolve()
                return
            }
            else -> {
                val ps = Access.GROUPS[g] ?: return call.reject("Unknown access")
                ActivityCompat.requestPermissions(activity, ps, 7330)
            }
        }
        call.resolve()
    }

    /** Turn access off: give runtime permissions back (Android 13+, DropWave restarts), or open the settings page. */
    @PluginMethod
    fun revokeAccess(call: PluginCall) {
        val g = call.getString("group", "")!!
        when (g) {
            "notifAccess" -> return openNotifAccess(call)
            "files" -> return openFilesAccess(call)
            "usage" -> { runCatching { activity.startActivity(Apps.usageIntent()) }; return call.resolve() }
            "battery" -> {
                runCatching { activity.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) }
                return call.resolve()
            }
            "control" -> {
                val s = ControlService.instance
                if (s != null) { s.off(); call.resolve(JSObject().put("done", true)) } else openControlAccess(call)
                return
            }
        }
        if (!Access.GROUPS.containsKey(g)) return call.reject("Unknown access")
        call.resolve(JSObject().put("restarting", true))
        activity.runOnUiThread {
            if (!Access.revoke(context, g)) openAppSettings(call) // before Android 13: the app's permission page
        }
    }

    @PluginMethod
    fun openAppSettings(call: PluginCall) {
        val i = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
        runCatching { activity.startActivity(i) }
        if (!call.isReleased) runCatching { call.resolve() }
    }

    @PluginMethod
    fun setAccessPref(call: PluginCall) {
        val key = call.getString("key", "")!!
        if (key !in setOf("controlBankingOff", "controlAutoOff")) return call.reject("Unknown setting")
        Access.prefs(context).edit().putBoolean(key, call.getBoolean("value", false) == true).apply()
        call.resolve(Access.state(context))
    }

    /** The phone maker's own "let it run in the background" page (Xiaomi autostart, Realme battery…). */
    @PluginMethod
    fun openBackgroundPage(call: PluginCall) = call.resolve(JSObject().put("opened", Oem.openBackgroundPage(context, activity)))

    /** PCs announcing themselves on this Wi-Fi (listens for up to ms). */
    @PluginMethod
    fun discoverPcs(call: PluginCall) {
        val ms = (call.getInt("ms", 2500) ?: 2500).toLong()
        scope.launch { call.resolve(Discovery.listen(context, ms)) }
    }

    // ---------- native link to the PC (keeps working while the page sleeps) ----------

    @PluginMethod
    fun linkStart(call: PluginCall) {
        val base = call.getString("base", "")!!
        if (!(base.startsWith("http://") || base.startsWith("https://"))) return call.reject("No PC address")
        Link.start(context, Link.Config(base, call.getString("key", "")!!, call.getString("id", "")!!, call.getString("name", "")!!))
        call.getString("pcName")?.takeIf { it.isNotBlank() }?.let { Access.prefs(context).edit().putString("pc_name", it).apply() }
        DropWaveWidget.refresh(context)
        call.resolve()
    }

    @PluginMethod
    fun linkStop(call: PluginCall) { Link.stop(); call.resolve() }

    /** Developer options, at Wireless debugging (for pairing with the PC without a cable). */
    @PluginMethod
    fun openWirelessDebugging(call: PluginCall) {
        val dev = android.provider.Settings.Global.getInt(context.contentResolver, android.provider.Settings.Global.DEVELOPMENT_SETTINGS_ENABLED, 0) == 1
        if (!dev) return call.reject("Developer options are off. Settings › About phone › tap Build number 7 times first.")
        val i = android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS)
            .putExtra(":settings:fragment_args_key", "toggle_adb_wireless")
            .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
        try { context.startActivity(i); call.resolve() } catch (e: Exception) { call.reject(e.message ?: "Couldn’t open settings") }
    }

    /** The page takes a PC command / event; false when the native link already did. */
    @PluginMethod
    fun linkClaim(call: PluginCall) = call.resolve(JSObject().put("ok", Link.claim(call.getString("id", "")!!, true)))

    @PluginMethod
    fun setShare(call: PluginCall) { Link.setShare(context, call.getString("json", "{}")!!); call.resolve() }

    // ---------- contacts, apps, phone controls, camera for the PC ----------

    @PluginMethod
    fun contacts(call: PluginCall) {
        if (Access.group(context, "contacts") != "all") return call.reject("Allow contacts on the phone first (DropWave › Privacy)")
        scope.launch { try { call.resolve(Contacts.list(context)) } catch (e: Exception) { call.reject(e.message ?: "Couldn’t read contacts") } }
    }

    @PluginMethod
    fun contactPhoto(call: PluginCall) {
        val id = call.getLong("id") ?: call.getInt("id")?.toLong() ?: return call.reject("No contact")
        scope.launch { call.resolve(JSObject().put("data", Contacts.photo(context, id))) }
    }

    @PluginMethod
    fun requestContacts(call: PluginCall) {
        ActivityCompat.requestPermissions(activity, Access.GROUPS["contacts"]!!, 7331)
        call.resolve()
    }

    @PluginMethod
    fun apps(call: PluginCall) {
        scope.launch { try { call.resolve(Apps.list(context)) } catch (e: Exception) { call.reject(e.message ?: "Couldn’t list apps") } }
    }

    /** open | info | uninstall: on screen now, or a notification to tap. */
    @PluginMethod
    fun appAction(call: PluginCall) {
        val pkg = call.getString("pkg", "")!!
        val name = Apps.label(context, pkg)
        val r = when (call.getString("action", "")) {
            "open" -> Launch.openOrNotify(context, Apps.openIntent(context, pkg) ?: return call.reject("That app can’t be opened"), onScreen, "Open $name", "Your PC wants to open $name. Tap to open it.")
            "info" -> Launch.openOrNotify(context, Apps.infoIntent(pkg), onScreen, "$name: app info", "Tap to see $name in Android settings")
            "uninstall" -> Launch.openOrNotify(context, Apps.uninstallIntent(pkg), onScreen, "Uninstall $name?", "Your PC asked to uninstall $name. Tap to confirm on the phone.")
            "usage" -> Launch.openOrNotify(context, Apps.usageIntent(), onScreen, "Show recent apps on your PC", "Tap, then turn on Usage access for DropWave")
            else -> return call.reject("Unknown action")
        }
        call.resolve(JSObject().put("result", r))
    }

    /** Copy an app's APK to the PC (token from the PC). */
    @PluginMethod
    fun appApk(call: PluginCall) {
        val (f, name) = Apps.apk(context, call.getString("pkg", "")!!) ?: return call.reject("This app is split into parts, so it can’t be copied as one APK")
        val base = call.getString("base", "")!!
        if (!(base.startsWith("http://") || base.startsWith("https://"))) return call.reject("No PC address")
        call.resolve(JSObject().put("name", name).put("size", f.length()))
        scope.launch { Upload.file(context, f, name, "0", base, call.getString("key", "")!!, call.getString("token", "")!!, call.getString("from", "")!!) }
    }

    @PluginMethod
    fun controlsState(call: PluginCall) = call.resolve(PhoneControls.state(context))

    @PluginMethod
    fun controlsSet(call: PluginCall) {
        val what = call.getString("what", "")!!
        val v: Any? = call.data.opt("value")
        val value = if (v is org.json.JSONObject) JSObject.fromJSONObject(v) else v
        try { call.resolve(PhoneControls.set(context, what, value, onScreen)) } catch (e: Exception) { call.reject(e.message ?: "Couldn’t do that") }
    }

    /** Phone as webcam: start (asks on screen or by notification), stop, switch camera / torch. */
    @PluginMethod
    fun webcamStart(call: PluginCall) {
        val base = call.getString("base", "")!!
        if (!(base.startsWith("http://") || base.startsWith("https://"))) return call.reject("No PC address")
        val r = WebcamService.ask(context, WebcamService.Request(base, call.getString("key", "")!!, call.getString("token", "")!!, call.getString("from", "")!!, call.getBoolean("front", false) == true), onScreen)
        call.resolve(JSObject().put("result", r))
    }

    @PluginMethod
    fun webcamStop(call: PluginCall) { WebcamService.pending = null; WebcamService.stop(context); call.resolve() }

    /** Home camera (HomeCam.kt): start, stop, how it is, and what the PC asks of it. */
    @PluginMethod
    fun homecamStart(call: PluginCall) = call.resolve(JSObject().put("result", HomeCam.ask(context, call.getString("mode", "home")!!, call.getBoolean("front", false) == true, call.getBoolean("sound", true) != false, onScreen, call.getBoolean("follow"))))
    @PluginMethod
    fun homecamStop(call: PluginCall) { HomeCam.stop(context); call.resolve() }
    @PluginMethod
    fun homecamState(call: PluginCall) = call.resolve(HomeCam.state(context))
    @PluginMethod
    fun homecamCommand(call: PluginCall) { scope.launch(kotlinx.coroutines.Dispatchers.IO) { runCatching { HomeCam.command(context, call.data) }; call.resolve() } }

    /** Phone as the PC's microphone: start (asks on screen or by notification), stop. */
    @PluginMethod
    fun micStart(call: PluginCall) {
        val base = call.getString("base", "")!!
        if (!(base.startsWith("http://") || base.startsWith("https://"))) return call.reject("No PC address")
        val r = MicService.ask(context, MicService.Request(base, call.getString("key", "")!!, call.getString("token", "")!!, call.getString("from", "")!!), onScreen)
        call.resolve(JSObject().put("result", r))
    }

    @PluginMethod
    fun micStop(call: PluginCall) { MicService.pending = null; MicService.stop(context); call.resolve() }

    /** Bring DropWave up on a page action ("scan"): now if it's on screen, otherwise by a notification. */
    @PluginMethod
    fun openFor(call: PluginCall) {
        val r = openFor(context, call.getString("action", "")!!, call.getString("title", "DropWave")!!, call.getString("text", "Tap to open")!!)
        call.resolve(JSObject().put("result", r))
    }

    /** Google's document scanner; the pages arrive as a "docScanned" event. */
    @PluginMethod
    fun docScan(call: PluginCall) {
        try { activity.startActivity(Intent(context, DocScanActivity::class.java)); call.resolve() }
        catch (e: Exception) { call.reject(e.message ?: "unavailable") }
    }

    @PluginMethod
    fun takeAction(call: PluginCall) {
        val a = pendingAction
        pendingAction = null
        call.resolve(JSObject().put("action", a ?: ""))
    }

    // ---------- Exam forms: save a resized photo, and "My documents" (see MyDocs.kt) ----------

    /** A resized exam photo / signature (JPEG, base64) into Pictures/DropWave. */
    @PluginMethod
    fun examSave(call: PluginCall) {
        val name = call.getString("name", "photo.jpg")!!
        val data = call.getString("data", "")!!
        scope.launch {
            try {
                val bytes = android.util.Base64.decode(data, android.util.Base64.DEFAULT)
                if (bytes.isEmpty() || bytes.size > 20 * 1024 * 1024) throw IllegalArgumentException("Nothing to save")
                MediaSaver.save(context, name, bytes.size.toLong(), bytes.inputStream())
                call.resolve(JSObject().put("folder", MediaSaver.folderFor(MediaSaver.mimeOf(MediaSaver.cleanName(name)))))
            } catch (e: Exception) { call.reject(e.message ?: "Couldn’t save") }
        }
    }

    @PluginMethod
    fun docsState(call: PluginCall) = call.resolve(JSObject().put("secure", MyDocs.secure(context)).put("unlocked", MyDocs.unlocked()))

    @PluginMethod
    fun docsUnlock(call: PluginCall) {
        MyDocs.unlock(activity, call.getString("title", "My documents")!!, call.getString("subtitle", "")!!) { err ->
            if (err == null) call.resolve(JSObject().put("ok", true)) else call.reject(err)
        }
    }

    @PluginMethod
    fun docsLock(call: PluginCall) { MyDocs.lock(context); call.resolve() }

    /** All "My documents" calls: off the main thread, and refused while locked. */
    private fun docs(call: PluginCall, fn: () -> JSObject) {
        scope.launch { try { call.resolve(fn()) } catch (e: Exception) { call.reject(e.message ?: "Couldn’t do that") } }
    }

    @PluginMethod
    fun docsList(call: PluginCall) = docs(call) { JSObject().put("items", MyDocs.list(context)) }

    @PluginMethod
    fun docsAdd(call: PluginCall) = docs(call) {
        val item = MyDocs.add(context, call.getString("name", "Document")!!, call.getString("type", "application/octet-stream")!!,
            call.getString("data", "")!!, call.getString("thumb", "")!!)
        JSObject().put("item", item)
    }

    @PluginMethod
    fun docsGet(call: PluginCall) = docs(call) {
        val (item, bytes) = MyDocs.get(context, call.getString("id", "")!!)
        JSObject().put("data", android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)).put("type", item.optString("type")).put("name", item.optString("name"))
    }

    @PluginMethod
    fun docsRename(call: PluginCall) = docs(call) { MyDocs.rename(context, call.getString("id", "")!!, call.getString("name", "")!!); JSObject() }

    @PluginMethod
    fun docsDelete(call: PluginCall) = docs(call) { MyDocs.delete(context, call.getString("id", "")!!); JSObject() }

    @PluginMethod
    fun docsOpen(call: PluginCall) = docs(call) { MyDocs.openWith(activity, call.getString("id", "")!!); JSObject() }

    @PluginMethod
    fun docsShare(call: PluginCall) = docs(call) { MyDocs.share(activity, call.getString("id", "")!!); JSObject() }

    @PluginMethod
    fun webcamSet(call: PluginCall) {
        val s = WebcamService.instance ?: return call.reject("The webcam is off")
        if (call.data.has("front")) s.switchCamera(call.getBoolean("front", false) == true)
        if (call.data.has("torch")) s.setTorch(call.getBoolean("torch", false) == true)
        call.resolve()
    }

    /** Take a photo / video for the PC with the phone's camera app. */
    @PluginMethod
    fun cameraOpen(call: PluginCall) {
        val base = call.getString("base", "")!!
        if (!(base.startsWith("http://") || base.startsWith("https://"))) return call.reject("No PC address")
        val video = call.getString("mode", "photo") == "video"
        CameraActivity.pending = CameraActivity.Request(base, call.getString("key", "")!!, call.getString("token", "")!!, call.getString("from", "")!!, video)
        val i = Intent(context, CameraActivity::class.java)
        val r = Launch.openOrNotify(context, i, onScreen, if (video) "Your PC wants a video" else "Your PC wants a photo", "Tap to open the camera. It goes straight to the PC.")
        call.resolve(JSObject().put("result", r))
    }

    // ---------- phone screen on PC ----------

    /** The PC asked to see this screen: Android's consent prompt now (app on screen) or via a notification. */
    @PluginMethod
    fun mirrorStart(call: PluginCall) {
        val base = call.getString("base", "")!!
        if (!(base.startsWith("http://") || base.startsWith("https://"))) return call.reject("No PC address")
        MirrorService.pending = MirrorService.Request(base, call.getString("key", "")!!, call.getString("token", "")!!, call.getString("from", "")!!, q = call.getString("q", "")!!.ifEmpty { null })
        val open = Intent(context, MirrorConsentActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (onScreen) {
            activity.startActivity(open)
        } else {
            val pi = android.app.PendingIntent.getActivity(context, MirrorConsentActivity.MIRROR_ASK_ID, open, android.app.PendingIntent.FLAG_IMMUTABLE or android.app.PendingIntent.FLAG_UPDATE_CURRENT)
            Notifs.post(context, MirrorConsentActivity.MIRROR_ASK_ID, androidx.core.app.NotificationCompat.Builder(context, Notifs.CH_TRANSFERS)
                .setSmallIcon(R.drawable.ic_stat_dropwave)
                .setContentTitle("Your PC wants to see this screen")
                .setContentText("Tap to start showing it on the PC")
                .setPriority(androidx.core.app.NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(pi))
        }
        call.resolve(JSObject().put("prompted", onScreen))
    }

    @PluginMethod
    fun mirrorStop(call: PluginCall) {
        MirrorService.pending = null
        MirrorService.stop(context)
        call.resolve()
    }

    /** Settings › Accessibility, where the user turns on "DropWave: control from PC". */
    @PluginMethod
    fun openControlAccess(call: PluginCall) {
        if (BuildConfig.PLAY) return call.reject(PLAY_NOTE, "play")
        activity.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        call.resolve()
    }

    @PluginMethod
    fun mirrorInput(call: PluginCall) {
        val s = ControlService.instance ?: return call.reject("Turn on “DropWave: control from PC” in Accessibility settings")
        if (s.handle(call.data)) call.resolve() else call.reject("Couldn’t do that")
    }

    // ---------- messages (SMS) ----------

    @PluginMethod
    fun requestSms(call: PluginCall) {
        if (BuildConfig.PLAY) return call.reject(PLAY_NOTE, "play")
        ActivityCompat.requestPermissions(activity, Sms.permissions(), 7305)
        call.resolve()
    }

    @PluginMethod
    fun smsThreads(call: PluginCall) {
        val limit = (call.getInt("limit", 60) ?: 60).coerceIn(1, 200)
        scope.launch {
            try { call.resolve(JSObject().put("list", Sms.threads(context, limit)).put("access", Sms.access(context))) } catch (e: Exception) { call.reject(e.message) }
        }
    }

    @PluginMethod
    fun smsThread(call: PluginCall) {
        val id = call.data.optLong("thread", -1L).takeIf { it >= 0 } ?: return call.reject("No conversation") // getLong() can't read a JS number that fits an int
        scope.launch {
            try { call.resolve(JSObject().put("thread", id).put("messages", Sms.thread(context, id, 150))) } catch (e: Exception) { call.reject(e.message) }
        }
    }

    @PluginMethod
    fun smsSend(call: PluginCall) {
        val err = Sms.send(context, call.getString("to", "")!!, call.getString("text", "")!!)
        if (err == null) call.resolve() else call.reject(err)
    }

    // ---------- phone files ----------

    /** Android settings page for "All files access" (the page re-reads phoneStatus on return). */
    @PluginMethod
    fun openFilesAccess(call: PluginCall) {
        if (BuildConfig.PLAY) return call.reject(PLAY_NOTE, "play")
        val i = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:${context.packageName}"))
        try { activity.startActivity(i) } catch (e: Exception) { activity.startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)) }
        call.resolve()
    }

    @PluginMethod
    fun filesList(call: PluginCall) {
        if (PhoneFiles.access() != "all") return call.resolve(JSObject().put("access", "none"))
        val path = call.getString("path", "")!!
        val hidden = call.getBoolean("hidden", false) == true
        scope.launch {
            try { call.resolve(PhoneFiles.list(path, hidden).put("access", "all")) } catch (e: Exception) { call.reject(e.message) }
        }
    }

    @PluginMethod
    fun uploadFiles(call: PluginCall) {
        val paths = call.getArray("paths")?.toList<String>().orEmpty().take(500)
        val base = call.getString("base", "")!!
        if (paths.isEmpty() || !(base.startsWith("http://") || base.startsWith("https://"))) return call.reject("Nothing to send")
        call.resolve()
        scope.launch {
            PhoneFiles.upload(context, paths, base, call.getString("key", "")!!, call.getString("token", "")!!, call.getString("from", "")!!) { done, total ->
                emit("photoUpload", JSObject().put("done", done).put("total", total))
            }
        }
    }

    // ---------- calls ----------

    @PluginMethod
    fun requestCalls(call: PluginCall) {
        ActivityCompat.requestPermissions(activity, Calls.permissions(), 7304)
        call.resolve()
    }

    /** answer | decline | end */
    @PluginMethod
    fun callAction(call: PluginCall) {
        val err = Calls.control(context, call.getString("action", "")!!, call.getString("text", "")!!)
        if (err == null) call.resolve() else call.reject(err)
    }

    @PluginMethod
    fun dial(call: PluginCall) {
        val err = Calls.dial(context, call.getString("number", "")!!)
        if (err == null) call.resolve() else call.reject(err)
    }

    @PluginMethod
    fun callLog(call: PluginCall) {
        val limit = (call.getInt("limit", 50) ?: 50).coerceIn(1, 200)
        scope.launch { call.resolve(JSObject().put("list", Calls.log(context, limit)).put("access", Calls.access(context))) }
    }

    @PluginMethod
    fun callState(call: PluginCall) {
        call.resolve(JSObject().put("call", Calls.current(context) ?: JSONObject.NULL))
    }

    // ---------- photos (the PC's Photos page) ----------

    /** Ask for the photo permission (the page re-reads phoneStatus when DropWave is back on screen). */
    @PluginMethod
    fun requestPhotos(call: PluginCall) {
        ActivityCompat.requestPermissions(activity, PhotoLibrary.permissions(), 7303)
        call.resolve()
    }

    @PluginMethod
    fun photoPage(call: PluginCall) {
        val offset = call.getInt("offset", 0) ?: 0
        val limit = (call.getInt("limit", 60) ?: 60).coerceIn(1, 300)
        val kind = call.getString("kind", "all")!!
        scope.launch {
            if (PhotoLibrary.access(context) == "none") return@launch call.resolve(JSObject().put("access", "none").put("items", JSArray()))
            try {
                val after = call.data.optLong("after", 0L)
                val thumbs = call.getBoolean("thumbs", true) != false
                call.resolve(PhotoLibrary.page(context, offset, limit, kind, after, thumbs).put("access", PhotoLibrary.access(context)))
            } catch (e: Exception) {
                Log.w(TAG, "photo page", e)
                call.reject(e.message)
            }
        }
    }

    /** Upload the originals the PC asked for (token from the PC) to base/api/photo-upload. */
    @PluginMethod
    fun uploadPhotos(call: PluginCall) {
        val ids = call.getArray("ids")?.toList<String>().orEmpty().take(500)
        val base = call.getString("base", "")!!
        if (ids.isEmpty() || !(base.startsWith("http://") || base.startsWith("https://"))) return call.reject("Nothing to send")
        call.resolve()
        scope.launch {
            PhotoLibrary.upload(context, ids, base, call.getString("key", "")!!, call.getString("token", "")!!, call.getString("from", "")!!) { done, total ->
                emit("photoUpload", JSObject().put("done", done).put("total", total))
            }
        }
    }

    private fun audio() = context.getSystemService(AudioManager::class.java)

    /** Media volume: level 0..max and whether it's muted. */
    private fun volumeState(): JSObject {
        val am = audio()
        val s = AudioManager.STREAM_MUSIC
        return JSObject().put("volume", am.getStreamVolume(s)).put("volumeMax", am.getStreamMaxVolume(s)).put("muted", am.isStreamMute(s))
    }

    /** up | down | mute (toggle) | set (value 0..max). Changes the phone's media volume. */
    @PluginMethod
    fun volume(call: PluginCall) {
        val am = audio()
        val s = AudioManager.STREAM_MUSIC
        try {
            when (call.getString("action", "")) {
                "up" -> am.adjustStreamVolume(s, AudioManager.ADJUST_RAISE, 0)
                "down" -> am.adjustStreamVolume(s, AudioManager.ADJUST_LOWER, 0)
                "mute" -> am.adjustStreamVolume(s, AudioManager.ADJUST_TOGGLE_MUTE, 0)
                "set" -> {
                    val v = (call.getInt("value", 0) ?: 0).coerceIn(0, am.getStreamMaxVolume(s))
                    if (am.isStreamMute(s) && v > 0) am.adjustStreamVolume(s, AudioManager.ADJUST_UNMUTE, 0)
                    am.setStreamVolume(s, v, 0)
                }
                else -> { call.reject("Unknown volume action"); return }
            }
            call.resolve(volumeState())
        } catch (e: SecurityException) {
            call.reject("Android blocked the volume change (Do Not Disturb?)")
        }
    }

    /** System settings page where the user turns on notification access for DropWave. */
    @PluginMethod
    fun openNotifAccess(call: PluginCall) {
        var i = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
        if (Build.VERSION.SDK_INT >= 30) {
            val d = Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, ComponentName(context, PhoneListener::class.java).flattenToString())
            if (d.resolveActivity(context.packageManager) != null) i = d
        }
        try { activity.startActivity(i); call.resolve() } catch (e: Exception) { call.reject(e.message) }
    }

    @PluginMethod
    fun notifSnapshot(call: PluginCall) {
        call.resolve(JSObject().put("list", PhoneListener.instance?.snapshot() ?: JSArray()))
    }

    @PluginMethod
    fun mediaSnapshot(call: PluginCall) {
        call.resolve(JSObject().put("media", PhoneListener.instance?.media() ?: JSONObject.NULL))
    }

    @PluginMethod
    fun appIcon(call: PluginCall) {
        val pkg = call.getString("pkg", "")!!
        scope.launch { call.resolve(JSObject().put("data", PhoneListener.icon(context, pkg))) }
    }

    @PluginMethod
    fun notifAction(call: PluginCall) {
        val l = PhoneListener.instance ?: return call.reject("Notification access is off")
        val ok = l.act(call.getString("key", "")!!, call.getString("action", "")!!, call.getInt("i", 0) ?: 0, call.getString("text", "")!!)
        if (ok) call.resolve() else call.reject("That notification is gone")
    }

    @PluginMethod
    fun mediaControl(call: PluginCall) {
        val ok = PhoneListener.instance?.mediaControl(call.getString("action", "")!!, call.getDouble("pos") ?: 0.0) == true
        if (ok) call.resolve() else call.reject("Nothing playing")
    }

    @PluginMethod
    fun ring(call: PluginCall) {
        if (call.getBoolean("on", true) == true) Ringer.start(context) else Ringer.stop(context)
        call.resolve()
    }

    private fun clipboard() = context.getSystemService(ClipboardManager::class.java)

    /** Text on the clipboard; passwords from password managers are marked sensitive (never sent). */
    private fun clip(): JSObject? = try {
        val d = clipboard().primaryClip
        val t = d?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.text
        t?.let {
            val sensitive = d.description?.extras?.getBoolean("android.content.extra.IS_SENSITIVE", false) == true
            JSObject().put("text", it.toString()).put("sensitive", sensitive)
        }
    } catch (e: Exception) {
        null
    }

    /** Only works while DropWave is on screen (Android rule). */
    @PluginMethod
    fun readClipboard(call: PluginCall) = call.resolve(clip() ?: JSObject().put("text", ""))

    @PluginMethod
    fun setClipboard(call: PluginCall) {
        Clips.setFromPc(context, call.getString("text", "")!!)
        call.resolve()
    }

    // ---------- "Share → DropWave" ----------

    override fun handleOnNewIntent(intent: Intent) {
        super.handleOnNewIntent(intent)
        if (isShare(intent)) collectShare(intent, true)
    }

    private fun isShare(intent: Intent?) = intent?.action == Intent.ACTION_SEND || intent?.action == Intent.ACTION_SEND_MULTIPLE

    // Big shared files are kept open and read where they are; small ones (and ones that can't be read from
    // the middle) are copied into the app cache for the web layer.
    private val sharedOpen = java.util.concurrent.ConcurrentHashMap<String, android.os.ParcelFileDescriptor>()

    private fun openShared(cr: ContentResolver, u: Uri, min: Long = 8L * 1024 * 1024): Long {
        val fd = runCatching { cr.openFileDescriptor(u, "r") }.getOrNull() ?: return -1
        val size = fd.statSize
        val ok = size > min && runCatching { android.system.Os.pread(fd.fileDescriptor, ByteArray(1), 0, 1, size - 1) == 1 }.getOrDefault(false)
        if (!ok) { runCatching { fd.close() }; return -1 }
        sharedOpen.put(u.toString(), fd)?.let { runCatching { it.close() } }
        return size
    }

    /** A piece of a shared file: { path, off, len } -> { data } (base64). */
    @PluginMethod
    fun readShared(call: PluginCall) {
        val path = call.getString("path", "")!!
        val off = (call.data.opt("off") as? Number)?.toLong() ?: -1
        val len = call.getInt("len", 0)!!
        if (off < 0 || len < 0 || len > 16 * 1024 * 1024) return call.reject("Bad range")
        scope.launch {
            try {
                val buf = ByteArray(len)
                var got = 0
                val fd = sharedOpen[path]
                if (fd != null) {
                    while (got < len) { val n = android.system.Os.pread(fd.fileDescriptor, buf, got, len - got, off + got); if (n <= 0) break; got += n }
                } else {
                    val f = File(path).canonicalFile
                    if (!f.path.startsWith(File(context.cacheDir, "shared").canonicalPath + File.separator)) return@launch call.reject("Not a shared file")
                    java.io.RandomAccessFile(f, "r").use { r -> r.seek(off); while (got < len) { val n = r.read(buf, got, len - got); if (n <= 0) break; got += n } }
                }
                if (got != len) return@launch call.reject("The file is shorter than it was")
                call.resolve(JSObject().put("data", android.util.Base64.encodeToString(buf, android.util.Base64.NO_WRAP)))
            } catch (e: Exception) { call.reject(e.message ?: "Couldn’t read the file") }
        }
    }

    private fun collectShare(intent: Intent, notify: Boolean) {
        Log.i(TAG, "share intent: ${intent.action} type=${intent.type} notify=$notify")
        scope.launch {
            val files = JSArray()
            val errors = JSArray()
            val uris: List<Uri> = if (intent.action == Intent.ACTION_SEND) {
                listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
            } else {
                IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
            }
            val dir = File(context.cacheDir, "shared/${System.currentTimeMillis()}").apply { mkdirs() }
            val cr = context.contentResolver
            if (notify && uris.isNotEmpty()) notifyListeners("sharing", JSObject().put("count", uris.size))
            for (u in uris) {
                try {
                    val name = displayName(cr, u)
                    val big = openShared(cr, u)
                    if (big > 0) {
                        files.put(JSObject().put("path", u.toString()).put("name", name).put("type", cr.getType(u) ?: "application/octet-stream").put("size", big))
                        continue
                    }
                    val out = File(dir, name)
                    (cr.openInputStream(u) ?: continue).use { input -> out.outputStream().use { input.copyTo(it, 1 shl 16) } }
                    files.put(JSObject()
                        .put("path", out.absolutePath)
                        .put("name", name)
                        .put("type", cr.getType(u) ?: "application/octet-stream")
                        .put("size", out.length()))
                    Log.i(TAG, "shared file copied: $name (${out.length()} bytes)")
                } catch (e: Exception) {
                    Log.w(TAG, "could not read shared item $u", e)
                    errors.put(e.message.toString())
                }
            }
            val text = intent.getStringExtra(Intent.EXTRA_TEXT)
            val data = JSObject().put("files", files).put("errors", errors).put("text", if (text != null && uris.isEmpty()) text else "")
            pendingShare = data
            Log.i(TAG, "share ready: ${files.length()} file(s), notify=$notify")
            if (notify) notifyListeners("shared", data, true)
        }
    }

    private fun displayName(cr: ContentResolver, u: Uri): String {
        val name = runCatching {
            cr.query(u, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c -> if (c.moveToFirst()) c.getString(0) else null }
        }.getOrNull() ?: u.lastPathSegment
        return (name?.takeIf { it.isNotEmpty() } ?: "shared-file").replace(UNSAFE, "_")
    }

    @PluginMethod
    fun takeShared(call: PluginCall) {
        val d = pendingShare
        pendingShare = null
        call.resolve(d ?: JSObject().put("files", JSArray()).put("text", ""))
    }

    // ---------- phone to phone ----------

    private var p2pKeptAlive = false // we started the "keep running" service for sharing (not for a PC link)

    /** What stops DropWave Wi-Fi now: "permission" | "location" | null; and whether photos / contacts are allowed. */
    @PluginMethod
    fun p2pCheck(call: PluginCall) {
        call.resolve(JSObject().put("missing", P2P.missing(context) ?: JSONObject.NULL).put("photos", PhotoLibrary.access(context))
            .put("contacts", ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED)
            .put("name", P2P.deviceName()))
    }

    @PluginMethod
    fun p2pAllow(call: PluginCall) {
        when (call.getString("what") ?: P2P.missing(context)) {
            "permission" -> ActivityCompat.requestPermissions(activity, P2P.permissions(), 7340)
            "location" -> runCatching { activity.startActivity(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)) }
            "photos" -> ActivityCompat.requestPermissions(activity, PhotoLibrary.permissions(), 7303)
            "contacts" -> ActivityCompat.requestPermissions(activity, arrayOf(Manifest.permission.READ_CONTACTS), 7331)
        }
        call.resolve()
    }

    @PluginMethod
    fun p2pStart(call: PluginCall) {
        val hotspot = call.getBoolean("hotspot", true) == true
        val pin = call.getBoolean("pin", false) == true
        if (hotspot) P2P.missing(context)?.let { return call.reject(it, it) }
        activity.runOnUiThread {
            P2P.start(context, hotspot, pin) { info, err ->
                if (err != null) call.reject(err)
                else {
                    if (!KeepAliveService.running) {
                        p2pKeptAlive = runCatching { context.startForegroundService(Intent(context, KeepAliveService::class.java).putExtra("text", "Sharing with a phone nearby")) }.isSuccess
                    }
                    call.resolve(info)
                }
            }
        }
    }

    /**
     * One piece of a picked or shared file, sent by SendPiece: { id, url, key, path, off, len }
     * -> { status, body }; rejects when the connection went ("gone": the file can't be read any more).
     */
    @PluginMethod
    fun sendPiece(call: PluginCall) {
        val id = call.getString("id", "")!!
        val url = call.getString("url", "")!!
        val path = call.getString("path", "")!!
        val off = (call.data.opt("off") as? Number)?.toLong() ?: -1
        val len = call.getInt("len", 0)!!
        if (off < 0 || len < 0 || len > 16 * 1024 * 1024 || !url.startsWith("http")) return call.reject("Bad piece")
        scope.launch {
            try {
                val fd = sharedOpen[path] ?: return@launch call.reject("This file is no longer open", "gone")
                call.resolve(SendPiece.run(context, id, url, call.getString("key", "")!!, fd.fileDescriptor, off, len))
            } catch (e: SendPiece.Unreadable) { call.reject(e.message, "gone") }
            catch (e: Throwable) { call.reject(e.message ?: "Connection lost", "lost") }
        }
    }

    @PluginMethod
    fun dropPiece(call: PluginCall) { val id = call.getString("id", "")!!; scope.launch { SendPiece.drop(id) }; call.resolve() }

    /** "Send files": Android's own picker. The files stay where they are and are read while they are sent. */
    @PluginMethod
    fun pickToSend(call: PluginCall) {
        startActivityForResult(call, Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true), "toSendPicked")
    }

    @com.getcapacitor.annotation.ActivityCallback
    private fun toSendPicked(call: PluginCall?, result: androidx.activity.result.ActivityResult) {
        val uris = pickedUris(result)
        scope.launch {
            val files = JSArray()
            val cr = context.contentResolver
            val dir = File(context.cacheDir, "shared/${System.currentTimeMillis()}")
            var missed = 0
            for (u in uris) {
                try {
                    val name = displayName(cr, u)
                    val type = cr.getType(u) ?: "application/octet-stream"
                    val size = openShared(cr, u, 0)
                    if (size > 0) { files.put(JSObject().put("path", u.toString()).put("name", name).put("type", type).put("size", size).put("open", true)); continue }
                    // Can't be read from the middle (a file in the cloud): a copy first.
                    val out = File(dir.apply { mkdirs() }, "${files.length()}-$name")
                    (cr.openInputStream(u) ?: throw java.io.IOException("Couldn’t open it")).use { input -> out.outputStream().use { input.copyTo(it, 1 shl 16) } }
                    files.put(JSObject().put("path", out.absolutePath).put("name", name).put("type", type).put("size", out.length()))
                } catch (e: Exception) { missed++; Log.w(TAG, "could not read picked file $u", e) }
            }
            call?.resolve(JSObject().put("files", files).put("missed", missed))
        }
    }

    // ---------- Storage rescue (Rescue.kt) ----------

    private var rescueAsk: androidx.activity.result.ActivityResultLauncher<androidx.activity.result.IntentSenderRequest>? = null
    private var rescueCall: PluginCall? = null
    private var rescueIds: List<String> = emptyList()

    private fun ids(call: PluginCall): List<String> = call.getArray("ids", JSArray())!!.toList<Any>().map { it.toString() }

    @PluginMethod
    fun rescueAllow(call: PluginCall) { ActivityCompat.requestPermissions(activity, Rescue.permissions(), 7303); call.resolve() }

    /** { access, whole, groups, space, canDelete } */
    @PluginMethod
    fun rescueScan(call: PluginCall) {
        scope.launch {
            val access = PhotoLibrary.access(context)
            val whole = Rescue.wholeFiles(context)
            if (access == "none" || !whole) return@launch call.resolve(JSObject().put("access", access).put("whole", whole).put("space", Rescue.space()))
            try { call.resolve(Rescue.scan(context).put("access", access).put("whole", true)) }
            catch (e: Exception) { Log.w(TAG, "storage rescue", e); call.reject(e.message) }
        }
    }

    @PluginMethod
    fun rescueThumb(call: PluginCall) {
        scope.launch {
            val uri = PhotoLibrary.uriOf(call.getString("id", "")!!)
            call.resolve(JSObject().put("data", uri?.let { PhotoLibrary.thumb(context.contentResolver, it) } ?: ""))
        }
    }

    /** Opens the originals for sendPiece: { files: [{ id, path, name, size, type, mtime }], missed } */
    @PluginMethod
    fun rescueOpen(call: PluginCall) {
        val ids = ids(call)
        scope.launch {
            val files = JSArray()
            var missed = 0
            for (id in ids) {
                try {
                    val o = Rescue.describe(context.contentResolver, id) ?: throw java.io.IOException("gone")
                    val fd = Rescue.open(context, id) ?: throw java.io.IOException("can’t open")
                    val path = "rescue:$id"
                    sharedOpen.put(path, fd)?.let { runCatching { it.close() } }
                    files.put(o.put("path", path).put("size", fd.statSize).put("open", true))
                } catch (e: Exception) { missed++; Log.w(TAG, "storage rescue: $id", e) }
            }
            call.resolve(JSObject().put("files", files).put("missed", missed))
        }
    }

    @PluginMethod
    fun rescueClose(call: PluginCall) {
        for (k in sharedOpen.keys.filter { it.startsWith("rescue:") }) sharedOpen.remove(k)?.let { runCatching { it.close() } }
        call.resolve()
    }

    /** { id, sha } where sha is what the PC read back from its disk -> { ok } */
    @PluginMethod
    fun rescueVerify(call: PluginCall) {
        scope.launch {
            val ok = runCatching { Rescue.verify(context, call.getString("id", "")!!, call.getString("sha", "")!!) }.onFailure { Log.w(TAG, "storage rescue check", it) }.getOrDefault(false)
            call.resolve(JSObject().put("ok", ok))
        }
    }

    /** Deletes checked items after Android asked the user -> { gone: [ids], space } */
    @PluginMethod
    fun rescueDelete(call: PluginCall) {
        if (rescueCall != null) return call.reject("Already asking")
        val ids = ids(call)
        rescueCall = call
        scope.launch {
            try {
                val can = Rescue.deletable(context, ids)
                val ask = Rescue.deleteRequest(context, can) ?: throw IllegalStateException("Nothing here can be deleted safely")
                rescueIds = can
                activity.runOnUiThread {
                    try { rescueAsk!!.launch(androidx.activity.result.IntentSenderRequest.Builder(ask.intentSender).build()) }
                    catch (e: Exception) { rescueCall = null; call.reject(e.message) }
                }
            } catch (e: Exception) { rescueCall = null; call.reject(e.message) }
        }
    }

    // Allowed or not: what counts is which items are really gone.
    private fun rescueAnswered() {
        val call = rescueCall ?: return
        rescueCall = null
        val ids = rescueIds
        scope.launch {
            val gone = JSArray()
            Rescue.gone(context, ids).forEach { gone.put(it) }
            call.resolve(JSObject().put("gone", gone).put("space", Rescue.space()))
        }
    }

    private fun p2pReleaseKeepAlive() {
        if (p2pKeptAlive && !P2P.running && !P2PReceive.connected) { p2pKeptAlive = false; runCatching { context.stopService(Intent(context, KeepAliveService::class.java)) } }
    }

    @PluginMethod
    fun p2pStop(call: PluginCall) {
        if (call.getBoolean("clear", false) == true) P2P.clear() else P2P.stop()
        p2pReleaseKeepAlive()
        call.resolve(P2P.info())
    }

    @PluginMethod
    fun p2pInfo(call: PluginCall) { call.resolve(P2P.info()) }

    @PluginMethod
    fun p2pPick(call: PluginCall) {
        val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        if (call.getString("kind") == "media") i.putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/*", "video/*"))
        startActivityForResult(call, i, "p2pPicked")
    }

    private fun pickedUris(result: androidx.activity.result.ActivityResult): List<Uri> {
        val data = result.data ?: return emptyList()
        val uris = mutableListOf<Uri>()
        data.clipData?.let { c -> for (k in 0 until c.itemCount) uris.add(c.getItemAt(k).uri) }
        if (uris.isEmpty()) data.data?.let { uris.add(it) }
        return uris
    }

    @com.getcapacitor.annotation.ActivityCallback
    private fun p2pPicked(call: PluginCall?, result: androidx.activity.result.ActivityResult) {
        P2P.addUris(context, pickedUris(result))
        call?.resolve(P2P.info())
    }

    /** Photos / videos picked in DropWave's own gallery picker. */
    @PluginMethod
    fun p2pAddRefs(call: PluginCall) {
        val a = call.getArray("refs") ?: JSArray()
        scope.launch { P2P.addRefs(context, (0 until a.length()).map { a.getString(it) }); call.resolve(P2P.info()) }
    }

    @PluginMethod
    fun p2pAddApps(call: PluginCall) {
        val a = call.getArray("pkgs") ?: JSArray()
        scope.launch { val skipped = P2P.addApps(context, (0 until a.length()).map { a.getString(it) }); call.resolve(P2P.info().put("skipped", skipped)) }
    }

    @PluginMethod
    fun p2pAddApp(call: PluginCall) { P2P.addApp(context); call.resolve(P2P.info()) }

    @PluginMethod
    fun p2pAddContacts(call: PluginCall) {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) return call.reject("contacts", "contacts")
        scope.launch {
            try {
                val ids = call.getArray("ids")?.let { a -> (0 until a.length()).map { a.getLong(it) }.toSet() }
                val n = P2P.addContacts(context, ids)
                call.resolve(P2P.info().put("contacts", n))
            }
            catch (e: Exception) { call.reject(e.message ?: "Couldn’t read contacts") }
        }
    }

    /** Contacts for the picker (needs only "read contacts"). */
    @PluginMethod
    fun p2pContacts(call: PluginCall) {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) return call.reject("contacts", "contacts")
        scope.launch { try { call.resolve(Contacts.list(context)) } catch (e: Exception) { call.reject(e.message ?: "Couldn’t read contacts") } }
    }

    @PluginMethod
    fun p2pAddPaths(call: PluginCall) {
        val a = call.getArray("paths") ?: JSArray()
        val all = (0 until a.length()).map { a.getString(it) }
        val (uris, paths) = all.partition { it.startsWith("content://") }
        P2P.addPaths(paths)
        if (uris.isNotEmpty()) P2P.addUris(context, uris.map { Uri.parse(it) })
        call.resolve(P2P.info())
    }

    @PluginMethod
    fun p2pRemove(call: PluginCall) {
        if (call.getBoolean("all", false) == true) P2P.removeAll() else P2P.remove(call.getInt("i", -1)!!)
        call.resolve(P2P.info())
    }

    /** Open a received file: photos/videos in the gallery app, a .vcf in Contacts (import), an .apk in the installer. */
    @PluginMethod
    fun p2pOpen(call: PluginCall) {
        val u = Uri.parse(call.getString("uri") ?: return call.reject("No file"))
        val name = call.getString("name", "")!!
        if (BuildConfig.PLAY && name.endsWith(".apk", true)) {
            // Google Play build: no REQUEST_INSTALL_PACKAGES. Android's Files app can install it.
            runCatching { activity.startActivity(Intent(DownloadManager.ACTION_VIEW_DOWNLOADS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            return call.reject("Open it from the Files app to install it (Downloads)", "play")
        }
        val type = when {
            name.endsWith(".apk", true) -> "application/vnd.android.package-archive"
            name.endsWith(".vcf", true) -> "text/x-vcard"
            else -> context.contentResolver.getType(u) ?: "*/*"
        }
        runCatching { activity.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(u, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)) }
            .onFailure { return call.reject("No app on this phone opens that file") }
        call.resolve()
    }

    // ---------- the PC's own Wi-Fi (no router) ----------

    /** Scan the code on the PC and join its Wi-Fi. */
    @PluginMethod
    fun pcWifiJoin(call: PluginCall) {
        P2PReceive.scan(activity, call.getString("lang") == "hi") { raw, err ->
            if (raw == null) return@scan call.reject(err ?: "Couldn’t open the scanner", if (err == "cancelled") "cancelled" else null)
            PcWifi.join(context, raw) { st, e -> if (st == null) call.reject(e ?: "Couldn’t join the Wi-Fi") else call.resolve(st) }
        }
    }

    /** Is this phone on a PC's own Wi-Fi? (Also when it was joined with the camera.) */
    @PluginMethod
    fun pcWifiState(call: PluginCall) { PcWifi.attach(context); call.resolve(PcWifi.state()) }

    @PluginMethod
    fun pcWifiLeave(call: PluginCall) { PcWifi.leave(context); call.resolve() }

    // receiving with DropWave

    @PluginMethod
    fun p2pScan(call: PluginCall) {
        P2PReceive.scan(activity, call.getString("lang") == "hi") { raw, err ->
            if (raw == null) return@scan call.reject(err ?: "cancelled", if (err == "cancelled") "cancelled" else null)
            P2PReceive.connect(context, raw) { info, e ->
                if (info == null) call.reject(e ?: "Couldn’t connect")
                else {
                    if (!KeepAliveService.running) p2pKeptAlive = runCatching { context.startForegroundService(Intent(context, KeepAliveService::class.java).putExtra("text", "Receiving from a phone nearby")) }.isSuccess
                    call.resolve(info)
                }
            }
        }
    }

    @PluginMethod
    fun p2pRecvInfo(call: PluginCall) {
        call.getString("pin")?.let { P2PReceive.setPin(it) }
        scope.launch {
            try { call.resolve(P2PReceive.info(P2P.deviceName())) } catch (e: Exception) { call.reject(e.message ?: "Couldn’t reach the other phone") }
        }
    }

    @PluginMethod
    fun p2pRecvGet(call: PluginCall) {
        val a = call.getArray("items") ?: JSArray()
        val list = (0 until a.length()).map { a.getJSONObject(it) }
        scope.launch { P2PReceive.download(context, list) }
        call.resolve()
    }

    @PluginMethod
    fun p2pRecvStop(call: PluginCall) { P2PReceive.stopDownload(); call.resolve() }

    @PluginMethod
    fun p2pRecvSend(call: PluginCall) {
        val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        startActivityForResult(call, i, "p2pRecvPicked")
    }

    @com.getcapacitor.annotation.ActivityCallback
    private fun p2pRecvPicked(call: PluginCall?, result: androidx.activity.result.ActivityResult) {
        val uris = pickedUris(result)
        call?.resolve(JSObject().put("count", uris.size))
        if (uris.isNotEmpty()) scope.launch { P2PReceive.upload(context, uris) }
    }

    /** Accept or decline a phone that wants to send files; trust = always accept it. */
    @PluginMethod
    fun p2pAnswer(call: PluginCall) {
        P2P.answer(call.getString("id", "")!!, call.getBoolean("ok", false) == true, call.getBoolean("trust", false) == true, call.getString("gid", "")!!, call.getString("name", "Phone")!!)
        runCatching { androidx.core.app.NotificationManagerCompat.from(context).cancel(7710) }
        call.resolve()
    }

    // ---------- DropWave on the TV (this app running on an Android TV) ----------

    @PluginMethod
    fun isTv(call: PluginCall) {
        val ui = context.getSystemService(android.content.Context.UI_MODE_SERVICE) as android.app.UiModeManager
        val tv = ui.currentModeType == android.content.res.Configuration.UI_MODE_TYPE_TELEVISION || context.packageManager.hasSystemFeature("android.software.leanback")
        call.resolve(JSObject().put("tv", tv))
    }

    /**
     * During a DropWave call: sound from the loudspeaker (on=true) or the earpiece (on=false);
     * reset=true hands the choice back to Android when the call ends.
     */
    @PluginMethod
    fun callSpeaker(call: PluginCall) {
        val am = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val reset = call.getBoolean("reset", false) == true
        val on = call.getBoolean("on", true) == true
        try {
            if (Build.VERSION.SDK_INT >= 31) {
                if (reset) am.clearCommunicationDevice()
                else {
                    val want = if (on) android.media.AudioDeviceInfo.TYPE_BUILTIN_SPEAKER else android.media.AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
                    val dev = am.availableCommunicationDevices.firstOrNull { it.type == want }
                    if (dev != null) am.setCommunicationDevice(dev)
                }
            } else {
                @Suppress("DEPRECATION")
                am.isSpeakerphoneOn = if (reset) false else on
            }
            call.resolve(JSObject().put("speaker", !reset && on))
        } catch (e: Exception) {
            call.reject(e.message ?: "Couldn’t change the speaker")
        }
    }

    /**
     * Wakes a PC that is switched off or asleep (Wake-on-LAN): the "magic packet" (6 × 0xFF, then the
     * PC's MAC 16 times) as a UDP broadcast on ports 9 and 7. Needs Wake-on-LAN on in the PC's BIOS
     * and network card, and usually a cable to the router.
     */
    @PluginMethod
    fun wakePc(call: PluginCall) {
        val targets = call.getArray("targets")?.toList<org.json.JSONObject>() ?: return call.reject("Nothing to wake")
        Thread {
            var sent = 0
            java.net.DatagramSocket().use { s ->
                s.broadcast = true
                for (t in targets) {
                    val mac = t.optString("mac").split(':', '-').mapNotNull { it.toIntOrNull(16)?.toByte() }
                    if (mac.size != 6) continue
                    val pkt = ByteArray(6) { 0xFF.toByte() } + List(16) { mac }.flatten()
                    for (addr in listOf(t.optString("bcast"), "255.255.255.255").filter { it.isNotBlank() }.distinct())
                        for (port in listOf(9, 7)) runCatching {
                            s.send(java.net.DatagramPacket(pkt, pkt.size, java.net.InetAddress.getByName(addr), port)); sent++
                        }
                }
            }
            if (sent > 0) call.resolve(JSObject().put("sent", sent)) else call.reject("Couldn’t send the wake signal")
        }.start()
    }

    @PluginMethod
    fun tvHostStart(call: PluginCall) {
        try { TvHost.start(context) } catch (e: Exception) { return call.reject(e.message ?: "Couldn’t start") }
        TvHost.pageReady = true
        // Stay ready while another app is on the TV.
        runCatching { context.startForegroundService(Intent(context, KeepAliveService::class.java).putExtra("tvhost", true)) }
        // The family board stays on the TV. Google Play's TV rules want the screensaver to be allowed when
        // nothing plays, so that version keeps the TV awake only while a screen is showing (tvAwake).
        if (!BuildConfig.PLAY) activity.runOnUiThread { activity.window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
        call.resolve(JSObject().put("name", TvHost.name(context)).put("port", TvHost.PORT))
    }

    @PluginMethod
    fun tvHostAnswer(call: PluginCall) { TvHost.answer(call.getInt("id", 0)!!, call.getString("sdp"), call.getString("error")); call.resolve() }

    /** The family board the PC last sent to this TV (JSON text), or null. */
    @PluginMethod
    fun tvLibPcs(call: PluginCall) = call.resolve(JSObject().put("pcs", TvLib.pcs(context)).put("recent", TvLib.recent(context))
        // Google Play's version may not open the TV's files (Android 11+) or install apps: the page doesn't offer them.
        .put("noFiles", BuildConfig.PLAY && android.os.Build.VERSION.SDK_INT >= 30).put("noInstall", BuildConfig.PLAY))

    // ---- DropWave TV: file manager and app manager ----
    /** A PC's or phone's screen is on the TV page (on) or gone (off). */
    @PluginMethod
    fun tvAwake(call: PluginCall) {
        val on = call.getBoolean("on", false) == true || !BuildConfig.PLAY
        activity.runOnUiThread {
            val f = android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            if (on) activity.window.addFlags(f) else activity.window.clearFlags(f)
        }
        call.resolve()
    }

    @PluginMethod
    fun tvFilesRoots(call: PluginCall) = call.resolve(TvFiles.roots(context))

    @PluginMethod
    fun tvFilesAsk(call: PluginCall) {
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            if (BuildConfig.PLAY) return call.reject("This version can’t manage the TV’s files")
            runCatching { activity.startActivity(TvFiles.allFilesIntent(context)) }.onFailure { runCatching { activity.startActivity(Intent(android.provider.Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)) } }
        } else ActivityCompat.requestPermissions(activity, TvFiles.askPermissions, 7350)
        call.resolve()
    }

    @PluginMethod
    fun tvFilesList(call: PluginCall) {
        try { call.resolve(TvFiles.list(context, call.getString("path") ?: "")) } catch (e: Exception) { call.reject(e.message ?: "Couldn’t open it") }
    }

    @PluginMethod
    fun tvFilesDelete(call: PluginCall) {
        val arr = call.getArray("paths") ?: return call.reject("Nothing to delete")
        call.resolve(TvFiles.delete(context, (0 until arr.length()).map { arr.getString(it) }))
    }

    @PluginMethod
    fun tvFilesInstall(call: PluginCall) {
        if (BuildConfig.PLAY) return call.reject("This version can’t install apps")
        try { activity.startActivity(TvFiles.installIntent(context, call.getString("path") ?: "")); call.resolve() } catch (e: Exception) { call.reject(e.message ?: "Couldn’t install it") }
    }

    @PluginMethod
    fun tvApps(call: PluginCall) = call.resolve(TvFiles.apps(context))

    @PluginMethod
    fun tvAppAction(call: PluginCall) {
        val i = TvFiles.appIntent(context, call.getString("pkg") ?: "", call.getString("what") ?: "info") ?: return call.reject("That app can’t be opened")
        runCatching { activity.startActivity(i) }.onFailure { return call.reject("Couldn’t do that") }
        call.resolve()
    }

    @PluginMethod
    fun tvLibForgetRecent(call: PluginCall) { TvLib.forgetRecent(context, call.getString("key") ?: ""); call.resolve() }

    /** Plays a file from a PC's library on the TV's own player. */
    @PluginMethod
    fun tvPlay(call: PluginCall) {
        val url = call.getString("url") ?: ""
        if (!url.startsWith("http://") && !url.startsWith("file:///")) return call.reject("Bad address")
        TvPlayerActivity.open(context, JSONObject(call.data.toString()))
        call.resolve()
    }

    @PluginMethod
    fun tvGharBoard(call: PluginCall) = call.resolve(JSObject().put("board", Ghar.board(context) ?: JSONObject.NULL))

    /** Bill and recharge reminders for this phone (worked out by bills.js): kept and set as alarms. */
    @PluginMethod
    fun billsSchedule(call: PluginCall) {
        Bills.schedule(context, call.getArray("items") ?: com.getcapacitor.JSArray())
        call.resolve()
    }

    /** DropWave TVs on this Wi-Fi (for "Phone screen on TV"). */
    @PluginMethod
    fun tvScreensFind(call: PluginCall) { TvHost.discover(context, (call.getInt("ms", 2500) ?: 2500).toLong()) { call.resolve(JSObject().put("tvs", JSArray(it))) } }

    /** Shows this phone's screen on a DropWave TV (Android's "Start recording or casting?" first). */
    @PluginMethod
    fun tvPhoneScreen(call: PluginCall) {
        val host = call.getString("host") ?: return call.reject("No TV")
        val port = call.getInt("port", TvHost.PORT)!!
        val me = android.provider.Settings.Global.getString(context.contentResolver, android.provider.Settings.Global.DEVICE_NAME) ?: Build.MODEL
        MirrorService.pending = MirrorService.Request("http://$host:$port", "", "", me, tv = true)
        context.startActivity(Intent(context, MirrorConsentActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        call.resolve()
    }

    @PluginMethod
    fun tvPhoneScreenStop(call: PluginCall) { MirrorService.stop(context); call.resolve() }

    // ---------- Scan codes (QR, barcodes, UPI, Wi-Fi...) ----------

    /** Go live: its own full screen over the camera. */
    @PluginMethod
    fun liveOpen(call: PluginCall) {
        activity.startActivity(Intent(activity, com.dropwave.app.live.LiveActivity::class.java).putExtra("lang", call.getString("lang") ?: "en"))
        call.resolve()
    }

    @PluginMethod
    fun scanCode(call: PluginCall) {
        CodeScan.scan(activity, call.getString("lang") == "hi") { code, err ->
            if (code != null) call.resolve(JSObject().put("code", code))
            else if (err == "cancelled") call.reject("cancelled", "cancelled")
            else call.reject(err ?: "Couldn’t open the scanner")
        }
    }

    @PluginMethod
    fun scanCodeImage(call: PluginCall) {
        val i = Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*")
        startActivityForResult(call, i, "codeImagePicked")
    }

    @com.getcapacitor.annotation.ActivityCallback
    private fun codeImagePicked(call: PluginCall?, result: androidx.activity.result.ActivityResult) {
        call ?: return
        val uri = result.data?.data
        if (result.resultCode != android.app.Activity.RESULT_OK || uri == null) return call.reject("cancelled", "cancelled")
        CodeScan.scanImage(context, uri) { codes, err ->
            if (codes == null) call.reject(err ?: "Couldn’t read that photo")
            else if (codes.length() == 0) call.reject("No code found in that picture")
            else call.resolve(JSObject().put("codes", codes))
        }
    }

    private fun codeResult(call: PluginCall, err: String?) { if (err != null) call.reject(err) else call.resolve() }

    @PluginMethod
    fun codeWifi(call: PluginCall) {
        val ssid = call.getString("ssid") ?: ""
        val pw = call.getString("password") ?: ""
        val sec = call.getString("security") ?: "open"
        activity.runOnUiThread {
            val msg = CodeScan.addWifi(activity, ssid, pw, sec)
            call.resolve(JSObject().put("message", msg))
        }
    }

    @PluginMethod
    fun codeContact(call: PluginCall) {
        val c = call.getObject("contact") ?: return call.reject("No contact")
        activity.runOnUiThread { codeResult(call, CodeScan.addContact(activity, c)) }
    }

    @PluginMethod
    fun codeEvent(call: PluginCall) {
        val e = call.getObject("event") ?: return call.reject("No event")
        activity.runOnUiThread { codeResult(call, CodeScan.addEvent(activity, e)) }
    }

    @PluginMethod
    fun openUri(call: PluginCall) {
        val u = call.getString("uri") ?: return call.reject("No link")
        activity.runOnUiThread { codeResult(call, CodeScan.open(activity, u)) }
    }

    // ---------- Show on TV (Chromecast built-in) ----------

    @PluginMethod
    fun castPick(call: PluginCall) {
        val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true).putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/*", "video/*"))
        startActivityForResult(call, i, "castPicked")
    }

    @com.getcapacitor.annotation.ActivityCallback
    private fun castPicked(call: PluginCall?, result: androidx.activity.result.ActivityResult) {
        val uris = pickedUris(result)
        scope.launch {
            val list = CastServer.add(context, uris)
            call?.resolve(JSObject().put("items", JSArray(list)))
        }
    }

    @PluginMethod
    fun castFind(call: PluginCall) { Cast.find(context) { call.resolve(it) } }

    @PluginMethod
    fun castStopFind(call: PluginCall) { Cast.stopFind(); call.resolve() }

    @PluginMethod
    fun castConnect(call: PluginCall) { Cast.connect(call.getString("id", "")!!) { ok -> if (ok) call.resolve() else call.reject("That TV isn’t there any more") } }

    @PluginMethod
    fun castDisconnect(call: PluginCall) { Cast.disconnect(context); call.resolve() }

    @PluginMethod
    fun castShow(call: PluginCall) { Cast.show(context, call.getInt("id", 0)!!) { err -> if (err == null) call.resolve() else call.reject(err) } }

    @PluginMethod
    fun castControl(call: PluginCall) { Cast.control(context, call.getString("action", "")!!, call.getDouble("value", 0.0)!!); call.resolve() }

    @PluginMethod
    fun castStatus(call: PluginCall) { Cast.status(context); call.resolve() }

    @PluginMethod
    fun castRemove(call: PluginCall) { CastServer.remove(call.getInt("id", 0)!!); call.resolve() }

    @PluginMethod
    fun castClear(call: PluginCall) { CastServer.clear(); call.resolve() }

    // ---------- TV remote (Android TV / Google TV) ----------

    @PluginMethod
    fun tvFind(call: PluginCall) { val on = call.getBoolean("on", true) == true; TvRemote.discover(context, on); OtherTv.discover(context, on); call.resolve(JSObject().put("saved", allSavedTvs())) }

    /** Android TVs and other brands (Roku, Samsung, LG) in one list; the others carry a "brand". */
    private fun allSavedTvs(): JSArray { val a = JSArray(); val t = TvRemote.saved(context); for (k in 0 until t.length()) a.put(t.get(k)); val o = OtherTv.saved(context)
        for (k in 0 until o.length()) a.put(JSONObject(o.getJSONObject(k).toString()).apply { remove("token") }); return a }
    private fun otherTv(host: String?, brand: String?) = !brand.isNullOrBlank() && brand != "android" || (host != null && OtherTv.brandOf(context, host) != null)

    @PluginMethod
    fun tvSaved(call: PluginCall) { call.resolve(JSObject().put("saved", allSavedTvs())) }

    @PluginMethod
    fun tvForget(call: PluginCall) { val h = call.getString("host", "")!!; TvRemote.forget(context, h); OtherTv.forget(context, h); call.resolve(JSObject().put("saved", allSavedTvs())) }

    @PluginMethod
    fun tvRename(call: PluginCall) { val h = call.getString("host", "")!!; val n = call.getString("name", "TV")!!; TvRemote.rename(context, h, n); OtherTv.rename(context, h, n); call.resolve(JSObject().put("saved", allSavedTvs())) }

    @PluginMethod
    fun tvPair(call: PluginCall) {
        val host = call.getString("host") ?: return call.reject("No TV")
        TvRemote.pairStart(context, host, call.getString("name", "TV")!!) { err -> if (err == null) call.resolve() else call.reject(err) }
    }

    @PluginMethod
    fun tvCode(call: PluginCall) { TvRemote.pairFinish(call.getString("code", "")!!) { err -> if (err == null) call.resolve() else call.reject(err) } }

    @PluginMethod
    fun tvOpen(call: PluginCall) {
        val host = call.getString("host") ?: return call.reject("No TV")
        val brand = call.getString("brand")
        if (otherTv(host, brand)) { TvRemote.close(); return OtherTv.open(context, host, brand, call.getString("name", "TV")!!) { err -> if (err == null) call.resolve() else call.reject(err) } }
        OtherTv.close()
        TvRemote.open(context, host) { err -> if (err == null) call.resolve() else call.reject(err, if (err == "pair") "pair" else null) }
    }

    @PluginMethod
    fun tvClose(call: PluginCall) { TvRemote.close(); OtherTv.close(); call.resolve() }

    @PluginMethod
    fun tvKey(call: PluginCall) {
        try {
            if (OtherTv.open) { val d = call.getInt("dir", 3)!!; if (d == 2) return call.resolve(); if (!OtherTv.key(call.getInt("code", 0)!!)) return call.reject("This TV has no such button", "nokey"); return call.resolve() }
            TvRemote.key(call.getInt("code", 0)!!, call.getInt("dir", 3)!!); call.resolve() } catch (e: Exception) { call.reject(e.message) }
    }

    @PluginMethod
    fun tvText(call: PluginCall) { try { if (OtherTv.open) { OtherTv.text(call.getString("text", "")!!); return call.resolve() }; TvRemote.text(call.getString("text", "")!!); call.resolve() } catch (e: Exception) { call.reject(e.message) } }

    // Speech recognition, shared by the TV's voice search ("tv" events) and Dictate ("dictation" events).
    private var speech: android.speech.SpeechRecognizer? = null

    private fun listenOnce(call: PluginCall, event: String, rich: Boolean, dictation: Boolean = false) {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(activity, arrayOf(Manifest.permission.RECORD_AUDIO), 7350)
            return call.reject("mic", "mic")
        }
        if (!android.speech.SpeechRecognizer.isRecognitionAvailable(context)) return call.reject("This phone has no speech recognition (install Google app)")
        val lang = call.getString("lang", "en-IN")!!
        activity.runOnUiThread {
            speech?.destroy()
            val r = android.speech.SpeechRecognizer.createSpeechRecognizer(context)
            speech = r
            var done = false
            var heard = "" // the latest partial text: some phones end with "no match" after showing words
            r.setRecognitionListener(object : android.speech.RecognitionListener {
                override fun onReadyForSpeech(p: android.os.Bundle?) { if (rich) emitOnly(event, JSObject().put("type", "listening")) }
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(v: Float) { if (rich) emitOnly(event, JSObject().put("type", "rms").put("v", v.toDouble())) }
                override fun onBufferReceived(b: ByteArray?) {}
                override fun onEndOfSpeech() { if (rich) emitOnly(event, JSObject().put("type", "heard")) }
                override fun onError(e: Int) {
                    if (done) return; done = true
                    if (dictation && heard.isNotBlank()) return call.resolve(JSObject().put("text", heard))
                    // The code goes with the message, so the page can tell a pause from a real problem.
                    call.reject(when (e) { android.speech.SpeechRecognizer.ERROR_NO_MATCH, android.speech.SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "Didn’t catch that. Try again."; android.speech.SpeechRecognizer.ERROR_NETWORK, android.speech.SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "Voice needs internet on this phone"; android.speech.SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Allow the microphone for DropWave"; else -> "Voice stopped ($e)" }, e.toString())
                }
                override fun onResults(b: android.os.Bundle?) {
                    if (done) return; done = true
                    val t = b?.getStringArrayList(android.speech.SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty().ifBlank { heard }
                    if (t.isBlank()) call.reject("Didn’t catch that. Try again.", "7") else call.resolve(JSObject().put("text", t))
                }
                override fun onPartialResults(b: android.os.Bundle?) {
                    b?.getStringArrayList(android.speech.SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.let { heard = it; emitOnly(event, JSObject().put("type", "partial").put("text", it)) }
                }
                override fun onEvent(t: Int, p: android.os.Bundle?) {}
            })
            val intent = Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            if (dictation) {
                // Dictation: don't stop at the first short pause (many phones still end after a few seconds;
                // the page then starts listening again).
                intent.putExtra(android.speech.RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L)
                intent.putExtra(android.speech.RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2000L)
                intent.putExtra(android.speech.RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 6000L)
            }
            r.startListening(intent
                .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL, android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE, lang)
                .putExtra(android.speech.RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                .putExtra(android.speech.RecognizerIntent.EXTRA_PREFER_OFFLINE, false)
                .putExtra(android.speech.RecognizerIntent.EXTRA_MAX_RESULTS, 1))
        }
    }

    @PluginMethod
    fun tvListen(call: PluginCall) = listenOnce(call, "tv", true)

    @PluginMethod
    fun tvStopListen(call: PluginCall) { activity.runOnUiThread { speech?.stopListening() }; call.resolve() }

    /** Dictate: listen once, partial text as "dictation" events, final text as the result. */
    @PluginMethod
    fun dictate(call: PluginCall) = listenOnce(call, "dictation", false, dictation = true)

    @PluginMethod
    fun dictateStop(call: PluginCall) { activity.runOnUiThread { speech?.stopListening() }; call.resolve() }

    @PluginMethod
    fun tvLaunch(call: PluginCall) { try { if (OtherTv.open) { if (!OtherTv.launch(call.getString("link", "")!!)) return call.reject("This TV can’t open that app from here", "nokey"); return call.resolve() }; TvRemote.launch(call.getString("link", "")!!); call.resolve() } catch (e: Exception) { call.reject(e.message) } }

    /** Look for phones sharing on this Wi-Fi ("nearby" / "nearbylost" events). */
    @PluginMethod
    fun p2pNearby(call: PluginCall) { P2PReceive.nearby(context, call.getBoolean("on", true) == true); call.resolve() }

    /** Ask a nearby phone to let this one see its share. */
    @PluginMethod
    fun p2pKnock(call: PluginCall) {
        val host = call.getString("host") ?: return call.reject("No address")
        P2PReceive.knock(context, host, call.getInt("port", P2P.PORT) ?: P2P.PORT) { info, err ->
            if (info == null) call.reject(err ?: "Couldn’t connect", if (err == "declined") "declined" else null)
            else {
                if (!KeepAliveService.running) p2pKeptAlive = runCatching { context.startForegroundService(Intent(context, KeepAliveService::class.java).putExtra("text", "Receiving from a phone nearby")) }.isSuccess
                call.resolve(info)
            }
        }
    }

    @PluginMethod
    fun p2pTrusted(call: PluginCall) {
        val t = P2P.trusted(context); val a = JSArray()
        t.keys().forEach { k -> a.put(JSObject().put("gid", k).put("name", t.optString(k))) }
        call.resolve(JSObject().put("list", a))
    }

    @PluginMethod
    fun p2pUntrust(call: PluginCall) { P2P.untrust(context, call.getString("gid", "")!!); call.resolve() }

    @PluginMethod
    fun p2pLeave(call: PluginCall) { P2PReceive.leave(context); p2pReleaseKeepAlive(); call.resolve() }

    // ---------- files ----------

    @PluginMethod
    fun download(call: PluginCall) {
        val url = call.getString("url")
        val name = call.getString("name", "download")!!
        Log.i(TAG, "download $name")
        if (url == null || !(url.startsWith("http://") || url.startsWith("https://"))) return call.reject("Bad URL")
        // Our own downloader for both: pinned HTTPS, resume after a dropped connection, SHA-256 check,
        // and progress for the page (DownloadManager can do none of these with the PC).
        // public: a normal web server (the GitHub update), so no pinned PC certificate.
        val id = PinnedDownload.start(context, url, name.replace(UNSAFE, "_"), call.getString("sha"), call.getBoolean("public", false) == true)
        call.resolve(JSObject().put("id", id))
    }

    // ---------- app updates (Google Play in-app updates; the GitHub build answers "github") ----------

    @PluginMethod
    fun updateCheck(call: PluginCall) {
        val a = activity ?: return call.reject("No activity")
        a.runOnUiThread { StoreUpdate.check(a) { call.resolve(it) } }
    }

    @PluginMethod
    fun updateStart(call: PluginCall) {
        val a = activity ?: return call.reject("No activity")
        val immediate = call.getBoolean("immediate", false) == true
        a.runOnUiThread { StoreUpdate.start(a, immediate) { call.resolve(it) } }
    }

    @PluginMethod
    fun updateComplete(call: PluginCall) {
        val a = activity ?: return call.reject("No activity")
        a.runOnUiThread { StoreUpdate.complete(a); call.resolve() }
    }

    @PluginMethod
    fun cancelDownload(call: PluginCall) { PinnedDownload.cancel(call.getInt("id") ?: -1); call.resolve() }

    @PluginMethod
    fun pauseDownload(call: PluginCall) { PinnedDownload.pause(call.getInt("id") ?: -1); call.resolve() }

    @PluginMethod
    fun resumeDownload(call: PluginCall) { PinnedDownload.resume(call.getInt("id") ?: -1); call.resolve() }

    /** Received files this app saved: the gallery folders and Download/DropWave. */
    @PluginMethod
    fun listSaved(call: PluginCall) {
        scope.launch { call.resolve(JSObject().put("files", PinnedDownload.listSaved(context))) }
    }

    /** Open a saved file in another app ("Open with…"). */
    @PluginMethod
    fun openSaved(call: PluginCall) {
        val uri = savedUri(call) ?: return call.reject("Not a DropWave download")
        val type = context.contentResolver.getType(uri) ?: "*/*"
        val i = Intent(Intent.ACTION_VIEW).setDataAndType(uri, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        runCatching { activity.startActivity(Intent.createChooser(i, "Open with").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            .onSuccess { call.resolve() }.onFailure { call.reject("No app can open this file") }
    }

    @PluginMethod
    fun shareSaved(call: PluginCall) {
        val uri = savedUri(call) ?: return call.reject("Not a DropWave download")
        val type = context.contentResolver.getType(uri) ?: "*/*"
        val i = Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        runCatching { activity.startActivity(Intent.createChooser(i, null).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            .onSuccess { call.resolve() }.onFailure { call.reject(it.message) }
    }

    /** Download/DropWave (or another of our folders) in the phone's Files app. */
    @PluginMethod
    fun openSavedFolder(call: PluginCall) {
        val top = call.getString("folder", "")!!.substringBefore('/').takeIf { it in setOf("Pictures", "Movies", "Music") } ?: "Download"
        val dir = Uri.parse("content://com.android.externalstorage.documents/document/primary%3A$top%2FDropWave")
        val tries = listOf(
            Intent(Intent.ACTION_VIEW).setDataAndType(dir, "vnd.android.document/directory").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),
            Intent(DownloadManager.ACTION_VIEW_DOWNLOADS))
        for (i in tries) if (runCatching { activity.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess) return call.resolve()
        call.reject("No Files app")
    }

    @PluginMethod
    fun deleteSaved(call: PluginCall) {
        val uri = savedUri(call) ?: return call.reject("Not a DropWave download")
        scope.launch {
            val n = runCatching { context.contentResolver.delete(uri, null, null) }.getOrDefault(0)
            if (n > 0) call.resolve() else call.reject("Couldn’t delete it. Delete it in the Files app.")
        }
    }

    /** A small picture of a saved or just shared photo / video: { data } (base64 JPEG, "" when there is none). */
    @PluginMethod
    fun fileThumb(call: PluginCall) {
        val s = call.getString("uri", "")!!
        val uri = savedUri(call) ?: s.takeIf { sharedOpen.containsKey(it) }?.let { Uri.parse(it) } ?: return call.resolve(JSObject().put("data", ""))
        val want = (call.getInt("side") ?: 120).coerceIn(60, 480)
        scope.launch {
            val data = runCatching {
                val b = if (Build.VERSION.SDK_INT >= 29) context.contentResolver.loadThumbnail(uri, android.util.Size(want * 4 / 3, want * 4 / 3), null) else throw IllegalStateException()
                val side = minOf(b.width, b.height)
                val sq = android.graphics.Bitmap.createBitmap(b, (b.width - side) / 2, (b.height - side) / 2, side, side)
                val out = java.io.ByteArrayOutputStream()
                android.graphics.Bitmap.createScaledBitmap(sq, want, want, true).compress(android.graphics.Bitmap.CompressFormat.JPEG, 72, out)
                android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP)
            }.getOrDefault("")
            call.resolve(JSObject().put("data", data))
        }
    }

    // Only the files listSaved returns, never any other content uri.
    private fun savedUri(call: PluginCall): Uri? {
        val u = runCatching { Uri.parse(call.getString("uri") ?: "") }.getOrNull() ?: return null
        return u.takeIf { PinnedDownload.isSaved(context, it) }
    }

    @PluginMethod
    fun minimize(call: PluginCall) {
        activity.runOnUiThread { activity.moveTaskToBack(true) }
        call.resolve()
    }

    @PluginMethod
    fun localIps(call: PluginCall) {
        val ips = JSArray()
        runCatching {
            NetworkInterface.getNetworkInterfaces().toList()
                .filter { it.isUp && !it.isLoopback && !it.isVirtual }
                .forEach { ni ->
                    ni.inetAddresses.toList()
                        .filter { it is Inet4Address && !it.isLoopbackAddress && !it.isLinkLocalAddress }
                        .forEach { ips.put(JSObject().put("address", it.hostAddress).put("iface", ni.name)) }
                }
        }
        call.resolve(JSObject().put("ips", ips))
    }

    companion object {
        private val UNSAFE = Regex("[\\\\/:*?\"<>|]")

        private const val PLAY_NOTE = "Not in the Google Play version of DropWave"

        @Volatile private var instance: DropWavePlugin? = null

        // Whether DropWave is on screen. Tracked here because the page's visibilityState isn't reliable:
        // Capacitor keeps the WebView running in the background, so it can still say "visible".
        @Volatile private var onScreen = true
        fun isOnScreen() = onScreen

        @Volatile var pendingAction: String? = null
        fun openFor(ctx: Context, action: String, title: String, text: String): String {
            pendingAction = action
            if (onScreen && instance != null) { emit("action", JSObject().put("action", action)); return "opened" }
            val i = Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
            return Launch.openOrNotify(ctx, i, false, title, text)
        }

        /** Pass an event to the page (phone notifications, media, battery, ring, clipboard). */
        fun emit(event: String, data: JSObject) {
            instance?.notifyListeners(event, data, false)
            Link.onEvent(event, data) // the page may be asleep: the native link tells the PC then
        }

        /** To the page only. */
        fun emitOnly(event: String, data: JSObject) {
            instance?.notifyListeners(event, data, false)
        }

        /** The Quick Settings tile / launcher shortcut asked for the code scanner. */
        fun openCodes() {
            val p = instance
            Log.i(TAG, "openCodes -> page (plugin ${if (p == null) "not loaded" else "ready"})")
            p?.notifyListeners("openCodes", JSObject(), true)
        }

        /** A Download/Decline tap on a notification, passed to the page as "notifAction". */
        fun fireAction(id: String, action: String) {
            val p = instance ?: return
            Log.i(TAG, "notification action $action for $id")
            p.notifyListeners("notifAction", JSObject().put("id", id).put("action", action), true)
        }

        private fun battery(i: Intent?): Int {
            if (i == null) return -1
            val level = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
            val scale = i.getIntExtra(BatteryManager.EXTRA_SCALE, 100)
            return if (level < 0 || scale <= 0) -1 else (level * 100f / scale).roundToInt()
        }

        private fun charging(i: Intent?): Boolean {
            val s = i?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: return false
            return s == BatteryManager.BATTERY_STATUS_CHARGING || s == BatteryManager.BATTERY_STATUS_FULL
        }
    }
}
