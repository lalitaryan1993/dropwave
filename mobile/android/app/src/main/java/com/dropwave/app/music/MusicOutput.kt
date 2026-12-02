package com.dropwave.app.music

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject

/**
 * Where the music comes out and how loud: the phone speaker, wired or USB headphones, or a
 * Bluetooth speaker/headset/car. Android owns the routing and the Bluetooth connection (there is no
 * public API to connect a device), so DropWave shows the state and links to Bluetooth settings.
 */
object MusicOutput {
    private val CAR = Regex("(?i)\\b(car|auto|sync|uconnect|carplay|mylink|intellilink|mbux|idrive|bluelink|kia|hyundai|maruti|suzuki|toyota|honda|tata|mahindra|skoda|volkswagen|vw|ford|nissan|renault)\\b")

    private fun kind(d: AudioDeviceInfo): String? = when (d.type) {
        AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, 26 /* BLE_HEADSET */, 27 /* BLE_SPEAKER */, 30 /* BLE_BROADCAST */ ->
            if (CAR.containsMatchIn(d.productName?.toString().orEmpty())) "car" else "bluetooth"
        AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_WIRED_HEADSET -> "wired"
        AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_ACCESSORY -> "usb"
        AudioDeviceInfo.TYPE_HDMI, AudioDeviceInfo.TYPE_HDMI_ARC, 29 /* HDMI_EARC */ -> "hdmi"
        AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "speaker"
        else -> null // earpiece, call (SCO) routes, telephony, internal buses: not where music plays
    }

    private val RANK = listOf("car", "bluetooth", "usb", "wired", "hdmi", "speaker")

    fun state(ctx: Context): JSObject {
        val am = ctx.getSystemService(AudioManager::class.java)
        val outs = try { am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).toList() } catch (_: Throwable) { emptyList() }
        val list = outs.filter { it.isSink }.mapNotNull { d -> kind(d)?.let { k -> d to k } }
            .distinctBy { (d, k) -> k + "|" + d.productName }
        // Android 13+ says where media actually goes; older phones: the best connected device.
        var current: Pair<AudioDeviceInfo, String>? = null
        if (Build.VERSION.SDK_INT >= 33) {
            try {
                val attrs = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build()
                val routed = am.getAudioDevicesForAttributes(attrs).firstOrNull()
                if (routed != null) {
                    current = list.firstOrNull { it.first.type == routed.type && it.first.address == routed.address }
                        ?: list.firstOrNull { it.first.type == routed.type }
                }
            } catch (_: Throwable) {}
        }
        if (current == null) current = list.minByOrNull { RANK.indexOf(it.second).let { i -> if (i < 0) 99 else i } }

        val devices = JSArray()
        for ((d, k) in list) {
            devices.put(JSObject().put("name", label(d, k)).put("kind", k).put("current", current?.first?.id == d.id))
        }
        val s = AudioManager.STREAM_MUSIC
        val o = JSObject()
            .put("devices", devices)
            .put("volume", am.getStreamVolume(s))
            .put("volumeMax", am.getStreamMaxVolume(s))
            .put("muted", am.isStreamMute(s))
        current?.let { (d, k) -> o.put("current", JSObject().put("name", label(d, k)).put("kind", k)) }
            ?: o.put("current", JSObject().put("name", "").put("kind", "speaker"))
        return o
    }

    private fun label(d: AudioDeviceInfo, kind: String): String {
        if (kind == "speaker") return "" // the page says "This phone" in the user's language
        val n = d.productName?.toString()?.trim().orEmpty()
        // Some phones report their own model as the product name of the wired jack.
        return if (n.isEmpty() || n.equals(Build.MODEL, true)) "" else n
    }

    /** Set media volume 0..max; returns what Android actually applied (headsets can refuse steps). */
    fun setVolume(ctx: Context, value: Int): JSObject {
        val am = ctx.getSystemService(AudioManager::class.java)
        val s = AudioManager.STREAM_MUSIC
        val v = value.coerceIn(0, am.getStreamMaxVolume(s))
        if (am.isStreamMute(s) && v > 0) am.adjustStreamVolume(s, AudioManager.ADJUST_UNMUTE, 0)
        am.setStreamVolume(s, v, 0)
        return state(ctx)
    }

    fun toggleMute(ctx: Context): JSObject {
        val am = ctx.getSystemService(AudioManager::class.java)
        am.adjustStreamVolume(AudioManager.STREAM_MUSIC, AudioManager.ADJUST_TOGGLE_MUTE, 0)
        return state(ctx)
    }
}
