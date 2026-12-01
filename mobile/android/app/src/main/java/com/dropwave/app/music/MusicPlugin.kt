package com.dropwave.app.music

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Native side of the Music section. Everything is local: the phone's own MediaStore, nothing leaves
 * the device.
 *
 * Page calls (Capacitor.Plugins.DropWaveMusic):
 *   permission()              -> { granted }
 *   requestPermission()       -> { granted }
 *   library()                 -> { tracks: [...], total }
 *   albumArt({ albumId })     -> { path } | {}
 *   openSettings()            -> opens this app's permission screen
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

    private val alias: String
        get() = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) "audio" else "storage"

    override fun handleOnDestroy() {
        scope.cancel()
        super.handleOnDestroy()
    }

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
