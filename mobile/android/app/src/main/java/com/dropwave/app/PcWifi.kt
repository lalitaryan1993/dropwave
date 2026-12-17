package com.dropwave.app

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiNetworkSpecifier
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.getcapacitor.JSObject
import java.net.Inet4Address

/**
 * The PC's own Wi-Fi (no router around). Joins it from the code on the PC, and sends this app's traffic
 * (the page and downloads) over it: the network has no internet, so Android would otherwise keep using
 * mobile data. Everything else on the phone stays on mobile data.
 */
object PcWifi {
    private const val PREFIX = "192.168.137." // what Windows uses for its own Wi-Fi
    private const val PC = PREFIX + "1"
    private val main = Handler(Looper.getMainLooper())
    private var callback: ConnectivityManager.NetworkCallback? = null
    private var bound: Network? = null
    @Volatile var ssid = ""; private set

    private fun cm(ctx: Context) = ctx.applicationContext.getSystemService(ConnectivityManager::class.java)

    fun state(): JSObject = JSObject().put("on", bound != null).put("ssid", ssid).put("host", PC)

    /** raw: the Wi-Fi code from the PC's screen. done(state with the password, null) or done(null, what went wrong). */
    fun join(ctx: Context, raw: String, done: (JSObject?, String?) -> Unit) {
        if (!raw.startsWith("WIFI:", true)) return done(null, "That isn’t the PC’s Wi-Fi code. On the PC choose “No Wi-Fi here” and scan code 1.")
        val f = P2PReceive.parseWifi(raw)
        val name = f["S"].orEmpty(); val pass = f["P"].orEmpty()
        if (name.isEmpty()) return done(null, "That code has no Wi-Fi name")
        leave(ctx)
        // Already on it (joined with the camera or in the phone's settings)?
        if (attach(ctx)) { ssid = name; return done(state().put("pass", pass), null) }
        request(ctx, name, pass, 60000, 1) { err -> if (err == null) done(state().put("pass", pass), null) else done(null, err) }
    }

    private fun request(ctx: Context, name: String, pass: String, ms: Int, again: Int, done: (String?) -> Unit) {
        val cm = cm(ctx) ?: return done("No network service")
        val spec = WifiNetworkSpecifier.Builder().setSsid(name).apply { if (pass.isNotEmpty()) setWpa2Passphrase(pass) }.build()
        val req = NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).setNetworkSpecifier(spec).build()
        var answered = false
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(n: Network) {
                if (callback !== this) return
                cm.bindProcessToNetwork(n); bound = n; ssid = name
                if (!answered) { answered = true; done(null) }
            }
            override fun onUnavailable() {
                if (callback !== this) return
                drop(ctx)
                if (!answered) { answered = true; done("Couldn’t join the PC’s Wi-Fi. Stay near the PC and try again.") }
            }
            override fun onLost(n: Network) {
                if (callback !== this || n != bound) return
                // Out of reach for a moment: one more try, so a transfer can go on from where it stopped.
                drop(ctx)
                if (again > 0) main.postDelayed({ if (callback == null && bound == null) request(ctx, name, pass, 30000, again - 1) {} }, 1500)
            }
        }
        callback = cb
        try { cm.requestNetwork(req, cb, main, ms) } catch (e: Exception) { callback = null; done(e.message ?: "Couldn’t join the Wi-Fi") }
    }

    /** The phone is on the PC's Wi-Fi without our help: use that network for this app. */
    fun attach(ctx: Context): Boolean {
        if (bound != null) return true
        val cm = cm(ctx) ?: return false
        @Suppress("DEPRECATION")
        val n = cm.allNetworks.firstOrNull { net ->
            cm.getNetworkCapabilities(net)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true &&
                cm.getLinkProperties(net)?.linkAddresses?.any { it.address is Inet4Address && it.address.hostAddress.orEmpty().startsWith(PREFIX) } == true
        } ?: return false
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onLost(x: Network) { if (callback === this && x == n) drop(ctx) }
        }
        return try {
            cm.registerNetworkCallback(NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), cb, main)
            callback = cb; bound = n; ssid = ""
            cm.bindProcessToNetwork(n)
        } catch (e: Exception) { Log.w(TAG, "pc wifi: ${e.message}"); callback = null; bound = null; false }
    }

    private fun drop(ctx: Context) {
        val cm = cm(ctx)
        callback?.let { runCatching { cm?.unregisterNetworkCallback(it) } }
        callback = null; bound = null; ssid = ""
        cm?.bindProcessToNetwork(null)
    }

    /** Back to the phone's usual network. */
    fun leave(ctx: Context) { if (callback != null || bound != null) drop(ctx) }
}
