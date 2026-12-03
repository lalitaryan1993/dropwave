package com.dropwave.app.music

import android.Manifest
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.core.content.ContextCompat
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.google.common.util.concurrent.ListenableFuture
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * Native side of the Music section. Everything is local: the phone's own MediaStore and DropWave's
 * own files; nothing leaves the device.
 *
 * Page calls (Capacitor.Plugins.DropWaveMusic):
 *   permission() / requestPermission()  -> { granted }
 *   library()                           -> { tracks: [...], total }
 *   albumArt({ albumId })               -> { path } | {}
 *   openSettings() / openBluetooth()
 *   state({ queue? })                   -> player state (see MusicService.snapshot), or the saved one
 *   play({ ids, start, shuffle, from }) / control({ action, value }) / queueAdd({ ids, next })
 *   queueMove({ from, to }) / queueRemove({ index }) / sleep({ minutes, endOfTrack })
 *   eq() / eqSet({...})                 -> equalizer info
 *   load({ name }) / save({ name, data }) -> DropWave's own playlists and favourites
 *   recent()                            -> { items: [{ id, at }] }
 *   output() / volume({ value | mute }) -> current output, connected devices, media volume
 * Events: musicState, musicNotice, musicRecent, musicOutput.
 */
@CapacitorPlugin(
    name = "DropWaveMusic",
    permissions = [
        Permission(alias = "audio", strings = [Manifest.permission.READ_MEDIA_AUDIO]),
        Permission(alias = "storage", strings = [Manifest.permission.READ_EXTERNAL_STORAGE]),
    ],
)
class MusicPlugin : Plugin() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val main = Handler(Looper.getMainLooper())
    private var controller: ListenableFuture<MediaController>? = null
    private val receivers = mutableListOf<BroadcastReceiver>()

    private val alias: String
        get() = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) "audio" else "storage"

    private val onState: () -> Unit = { MusicService.instance?.let { notifyListeners("musicState", it.snapshot(false)) } }
    private val onNotice: (JSObject) -> Unit = { notifyListeners("musicNotice", it) }
    private val onRecent: () -> Unit = { notifyListeners("musicRecent", JSObject()) }
    private val outputChanged = Runnable { notifyListeners("musicOutput", MusicOutput.state(context)) }
    private val devices = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>?) = output()
        override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>?) = output()
    }

    override fun load() {
        MusicService.listeners += onState
        MusicService.noticeListeners += onNotice
        MusicService.recentListeners += onRecent
        val am = context.getSystemService(AudioManager::class.java)
        am.registerAudioDeviceCallback(devices, main)
        val r = object : BroadcastReceiver() {
            override fun onReceive(c: Context, i: Intent) {
                val stream = i.getIntExtra("android.media.EXTRA_VOLUME_STREAM_TYPE", -1)
                if (stream == -1 || stream == AudioManager.STREAM_MUSIC) output()
            }
        }
        ContextCompat.registerReceiver(context, r, IntentFilter("android.media.VOLUME_CHANGED_ACTION").apply {
            addAction("android.media.STREAM_MUTE_CHANGED_ACTION")
        }, ContextCompat.RECEIVER_EXPORTED)
        receivers += r
    }

    private fun output() { main.removeCallbacks(outputChanged); main.postDelayed(outputChanged, 250) }

    override fun handleOnDestroy() {
        MusicService.listeners -= onState
        MusicService.noticeListeners -= onNotice
        MusicService.recentListeners -= onRecent
        runCatching { context.getSystemService(AudioManager::class.java).unregisterAudioDeviceCallback(devices) }
        receivers.forEach { runCatching { context.unregisterReceiver(it) } }
        receivers.clear()
        controller?.let { MediaController.releaseFuture(it) }
        controller = null
        scope.cancel()
        super.handleOnDestroy()
    }

    /**
     * Runs [block] on the main thread with the player service running. Connecting a MediaController
     * starts the service the way Media3 expects, so it can go to the foreground when music plays.
     */
    private fun withPlayer(call: PluginCall, block: (MusicService) -> Unit) {
        main.post {
            val f = controller ?: MediaController.Builder(context, SessionToken(context, ComponentName(context, MusicService::class.java)))
                .buildAsync().also { controller = it }
            f.addListener({
                val svc = MusicService.instance
                if (svc == null) {
                    controller = null
                    call.reject("player not available")
                    return@addListener
                }
                try { block(svc) } catch (e: Throwable) { call.reject(e.message ?: "player error") }
            }, ContextCompat.getMainExecutor(context))
        }
    }

    // ---------------------------------------------------------------- library

    @PluginMethod
    fun permission(call: PluginCall) {
        call.resolve(JSObject().put("granted", MusicLibrary.hasPermission(context)))
    }

    @PluginMethod
    fun requestPermission(call: PluginCall) {
        if (MusicLibrary.hasPermission(context)) {
            call.resolve(JSObject().put("granted", true))
            return
        }
        requestPermissionForAlias(alias, call, "permissionResult")
    }

    @PermissionCallback
    fun permissionResult(call: PluginCall) {
        call.resolve(JSObject().put("granted", MusicLibrary.hasPermission(context)))
    }

    /** The whole library in one go: a few thousand small objects, read on a background thread. */
    @PluginMethod
    fun library(call: PluginCall) {
        if (!MusicLibrary.hasPermission(context)) {
            call.reject("no-access")
            return
        }
        scope.launch {
            try {
                val list = MusicLibrary.tracks(context)
                val arr = JSArray()
                for (t in list) arr.put(t.toJson())
                call.resolve(JSObject().put("tracks", arr).put("total", list.size))
            } catch (e: Throwable) {
                call.reject(e.message ?: "could not read the library")
            }
        }
    }

    /** Cover art cached by the library; the page turns the path into an <img> src. */
    @PluginMethod
    fun albumArt(call: PluginCall) {
        val albumId = call.getLong("albumId") ?: 0L
        scope.launch {
            val path = MusicLibrary.albumArt(context, albumId)
            call.resolve(if (path != null) JSObject().put("path", path) else JSObject())
        }
    }

    @PluginMethod
    fun openSettings(call: PluginCall) {
        val intent = Intent(
            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:${context.packageName}"),
        ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
        call.resolve()
    }

    // ---------------------------------------------------------------- player

    /** The player's state. When the service isn't running, the saved queue's song (to offer "resume"). */
    @PluginMethod
    fun state(call: PluginCall) {
        val withQueue = call.getBoolean("queue", false) == true
        main.post {
            val svc = MusicService.instance
            if (svc != null) { call.resolve(svc.snapshot(withQueue)); return@post }
            val saved = MusicStore.read(context, "player")?.let { runCatching { JSONObject(it) }.getOrNull() }
            val o = JSObject().put("ready", false).put("playing", false)
            saved?.optJSONObject("track")?.let { o.put("track", JSObject(it.toString())) }
            saved?.optJSONObject("from")?.let { o.put("from", JSObject(it.toString())) }
            if (saved != null) o.put("pos", saved.optLong("pos")).put("count", saved.optJSONArray("ids")?.length() ?: 0)
            call.resolve(o)
        }
    }

    /** Start the service (and restore the last queue) without playing: the page calls this when it opens. */
    @PluginMethod
    fun connect(call: PluginCall) = withPlayer(call) { call.resolve(it.snapshot(true)) }

    @PluginMethod
    fun play(call: PluginCall) {
        val ids = longs(call, "ids")
        if (ids.isEmpty()) return call.reject("nothing to play")
        val start = call.getInt("start", 0) ?: 0
        val shuffle = call.getBoolean("shuffle", false) == true
        val from = call.getObject("from")
        scope.launch {
            val tracks = MusicLibrary.byIds(context, ids)
            if (tracks.isEmpty()) return@launch call.reject("missing")
            // The start song may have been dropped (deleted file): start from the same song if it's still there.
            val startId = ids.getOrNull(start)
            val index = if (start < 0) -1 else tracks.indexOfFirst { it.id == startId }.coerceAtLeast(0)
            withPlayer(call) { svc ->
                svc.playList(tracks, index, shuffle, from)
                call.resolve(svc.snapshot(true).put("skipped", ids.size - tracks.size))
            }
        }
    }

    /** toggle | play | pause | next | prev | seek (value ms) | jump (value index) | repeat (0 off, 1 all, 2 one) | shuffle (1/0). */
    @PluginMethod
    fun control(call: PluginCall) {
        val action = call.getString("action", "")!!
        val value = call.getDouble("value") ?: 0.0
        withPlayer(call) { svc ->
            svc.control(action, value)
            call.resolve(svc.snapshot(false))
        }
    }

    @PluginMethod
    fun queue(call: PluginCall) = withPlayer(call) { call.resolve(it.snapshot(true)) }

    @PluginMethod
    fun queueAdd(call: PluginCall) {
        val ids = longs(call, "ids")
        val next = call.getBoolean("next", false) == true
        scope.launch {
            val tracks = MusicLibrary.byIds(context, ids)
            withPlayer(call) { svc ->
                svc.queueAdd(tracks, next)
                call.resolve(svc.snapshot(true).put("added", tracks.size))
            }
        }
    }

    @PluginMethod
    fun queueMove(call: PluginCall) = withPlayer(call) { svc ->
        svc.queueMove(call.getInt("from", -1) ?: -1, call.getInt("to", -1) ?: -1)
        call.resolve(svc.snapshot(true))
    }

    @PluginMethod
    fun queueRemove(call: PluginCall) = withPlayer(call) { svc ->
        svc.queueRemove(call.getInt("index", -1) ?: -1)
        call.resolve(svc.snapshot(true))
    }

    @PluginMethod
    fun sleep(call: PluginCall) = withPlayer(call) { svc ->
        svc.sleep(call.getInt("minutes", 0) ?: 0, call.getBoolean("endOfTrack", false) == true)
        call.resolve(svc.snapshot(false))
    }

    @PluginMethod
    fun eq(call: PluginCall) = withPlayer(call) { call.resolve(it.eq.info()) }

    @PluginMethod
    fun eqSet(call: PluginCall) = withPlayer(call) { svc ->
        svc.eq.set(call.data)
        call.resolve(svc.eq.info())
    }

    // ---------------------------------------------------------------- DropWave's own data

    @PluginMethod
    fun load(call: PluginCall) {
        val name = call.getString("name", "")!!
        if (name !in MusicStore.PAGE_FILES) return call.reject("unknown file")
        scope.launch {
            val raw = MusicStore.read(context, name)
            call.resolve(JSObject().put("data", raw?.let { runCatching { JSObject(it) }.getOrNull() } ?: JSObject()))
        }
    }

    @PluginMethod
    fun save(call: PluginCall) {
        val name = call.getString("name", "")!!
        if (name !in MusicStore.PAGE_FILES) return call.reject("unknown file")
        val data = call.getObject("data") ?: return call.reject("no data")
        scope.launch {
            try { MusicStore.write(context, name, data.toString()); call.resolve() } catch (e: Throwable) { call.reject(e.message ?: "could not save") }
        }
    }

    @PluginMethod
    fun recent(call: PluginCall) {
        scope.launch {
            val raw = MusicStore.read(context, "recent")
            val items = raw?.let { runCatching { JSObject(it).optJSONArray("items") }.getOrNull() }
            call.resolve(JSObject().put("items", items ?: JSArray()))
        }
    }

    // ---------------------------------------------------------------- output & volume

    @PluginMethod
    fun output(call: PluginCall) = call.resolve(MusicOutput.state(context))

    /** { value } sets media volume 0..max; { mute: true } toggles mute. Returns the volume Android applied. */
    @PluginMethod
    fun volume(call: PluginCall) {
        try {
            val res = if (call.getBoolean("mute", false) == true) MusicOutput.toggleMute(context)
            else MusicOutput.setVolume(context, call.getInt("value", 0) ?: 0)
            call.resolve(res)
        } catch (e: SecurityException) {
            call.reject("Android blocked the volume change")
        }
    }

    @PluginMethod
    fun openBluetooth(call: PluginCall) {
        val i = Intent(Settings.ACTION_BLUETOOTH_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try { context.startActivity(i) } catch (_: Throwable) {
            context.startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
        call.resolve()
    }

    private fun longs(call: PluginCall, key: String): List<Long> {
        val a = call.getArray(key) ?: return emptyList()
        return (0 until a.length()).mapNotNull { i -> a.opt(i)?.toString()?.toDoubleOrNull()?.toLong() }
    }

    private fun Track.toJson(): JSObject = JSObject().apply {
        put("id", id)
        put("title", title)
        put("artist", artist)
        put("album", album)
        put("albumId", albumId)
        put("durationMs", durationMs)
        put("addedAt", addedAt)
        put("path", path)
        put("mime", mime)
        put("size", size)
        put("year", year)
        put("trackNo", trackNo)
    }
}
