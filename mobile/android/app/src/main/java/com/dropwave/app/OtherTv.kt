package com.dropwave.app

import android.content.Context
import android.net.wifi.WifiManager
import android.util.Base64
import com.getcapacitor.JSObject
import org.json.JSONArray
import org.json.JSONObject
import java.io.InputStream
import java.io.OutputStream
import java.net.DatagramPacket
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.MulticastSocket
import java.net.Socket
import java.net.URL
import java.net.URLEncoder
import java.security.SecureRandom
import java.security.cert.X509Certificate
import java.util.concurrent.Executors
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager

/**
 * The phone as a remote for TVs that aren't Android TV, over the home Wi-Fi:
 *  - Roku (and Roku TVs: TCL, Hisense...): ECP, plain HTTP on port 8060, no pairing.
 *  - Samsung (Tizen, 2016+): WebSocket on 8002 (8001 on older sets); the TV asks "Allow" once.
 *  - LG (webOS): WebSocket on 3000/3001; the TV asks "Allow" once.
 * The page speaks Android key codes (same as for Android TV); they're turned into each TV's own keys here.
 * Found by SSDP. These TVs are only on the home network: their self-signed certificates are accepted.
 */
object OtherTv {
    private lateinit var app: Context
    private val io = Executors.newCachedThreadPool()
    private fun emit(o: JSObject) = DropWavePlugin.emitOnly("tv", o)

    // ---------- finding them (SSDP) ----------
    private const val ST_ROKU = "roku:ecp"
    private const val ST_SAMSUNG = "urn:samsung.com:device:RemoteControlReceiver:1"
    private const val ST_LG = "urn:lge-com:service:webos-second-screen:1"
    @Volatile private var finding = false
    private val seen = HashMap<String, Long>()

    fun discover(ctx: Context, on: Boolean) {
        app = ctx.applicationContext
        finding = on
        if (!on) return
        io.execute {
            val lock = app.getSystemService(WifiManager::class.java)?.createMulticastLock("DropWave:tv-ssdp")?.apply { setReferenceCounted(false); acquire() }
            try {
                MulticastSocket(null).use { s ->
                    s.reuseAddress = true; s.soTimeout = 1200; s.bind(InetSocketAddress(0))
                    val group = InetAddress.getByName("239.255.255.250")
                    var round = 0
                    while (finding && round < 60) {
                        for (st in listOf(ST_ROKU, ST_SAMSUNG, ST_LG)) {
                            val q = "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 1\r\nST: $st\r\n\r\n".toByteArray()
                            runCatching { s.send(DatagramPacket(q, q.size, group, 1900)) }
                        }
                        val until = System.currentTimeMillis() + 4000
                        while (finding && System.currentTimeMillis() < until) {
                            val buf = ByteArray(2048); val p = DatagramPacket(buf, buf.size)
                            try { s.receive(p) } catch (_: Exception) { continue }
                            val text = String(buf, 0, p.length)
                            val head = text.lines().associate { it.substringBefore(':').trim().lowercase() to it.substringAfter(':', "").trim() }
                            val st = head["st"] ?: continue
                            val brand = when { st.contains("roku", true) -> "roku"; st.contains("samsung", true) -> "samsung"; st.contains("lge", true) -> "lg"; else -> continue }
                            val host = p.address.hostAddress ?: continue
                            if (System.currentTimeMillis() - (seen[host] ?: 0) < 20_000) continue
                            seen[host] = System.currentTimeMillis()
                            io.execute { found(brand, host, head["location"]) }
                        }
                        round++
                    }
                }
            } catch (_: Exception) {} finally { lock?.takeIf { it.isHeld }?.release() }
        }
    }

    private fun found(brand: String, host: String, location: String?) {
        val name = runCatching {
            when (brand) {
                "roku" -> get("http://$host:8060/query/device-info").let { x -> tag(x, "user-device-name") ?: tag(x, "friendly-device-name") ?: tag(x, "model-name") }
                "samsung" -> JSONObject(get("http://$host:8001/api/v2/")).getJSONObject("device").let { d -> d.optString("name").ifBlank { d.optString("modelName") } }
                else -> location?.let { tag(get(it), "friendlyName") }
            }
        }.getOrNull()?.takeIf { it.isNotBlank() } ?: (BRAND[brand] + " TV")
        emit(JSObject().put("type", "found").put("name", name.take(40)).put("host", host).put("brand", brand).put("paired", saved(app).let { a -> (0 until a.length()).any { a.getJSONObject(it).optString("host") == host } }))
    }

    private val BRAND = mapOf("roku" to "Roku", "samsung" to "Samsung", "lg" to "LG")
    private fun tag(xml: String, t: String) = Regex("<$t>([^<]*)</$t>").find(xml)?.groupValues?.get(1)?.let { android.text.Html.fromHtml(it, 0).toString() }

    private fun get(url: String, method: String = "GET"): String {
        val c = URL(url).openConnection() as HttpURLConnection
        c.connectTimeout = 2500; c.readTimeout = 3000; c.requestMethod = method
        if (method == "POST") { c.doOutput = true; c.setFixedLengthStreamingMode(0); c.outputStream.close() }
        return try { if (c.responseCode !in 200..299) throw Exception("HTTP ${c.responseCode}"); c.inputStream.bufferedReader().readText() } finally { c.disconnect() }
    }

    // ---------- saved TVs (with their brand and the key the TV gave us) ----------
    private fun prefs() = app.getSharedPreferences("othertv", Context.MODE_PRIVATE)
    fun saved(ctx: Context): JSONArray { app = ctx.applicationContext; return runCatching { JSONArray(prefs().getString("tvs", "[]")) }.getOrDefault(JSONArray()) }
    fun brandOf(ctx: Context, host: String): String? = saved(ctx).let { a -> (0 until a.length()).map { a.getJSONObject(it) }.firstOrNull { it.optString("host") == host }?.optString("brand") }
    private fun savedOne(host: String) = saved(app).let { a -> (0 until a.length()).map { a.getJSONObject(it) }.firstOrNull { it.optString("host") == host } }
    private fun save(host: String, name: String, brand: String, token: String?) {
        val a = saved(app); val out = JSONArray()
        val old = savedOne(host)
        for (k in 0 until a.length()) if (a.getJSONObject(k).optString("host") != host) out.put(a.getJSONObject(k))
        out.put(JSONObject().put("host", host).put("name", old?.optString("name")?.ifBlank { null } ?: name).put("brand", brand)
            .put("token", token ?: old?.optString("token") ?: "").put("at", System.currentTimeMillis()))
        prefs().edit().putString("tvs", out.toString()).apply()
    }
    fun rename(ctx: Context, host: String, name: String) {
        val a = saved(ctx); for (k in 0 until a.length()) if (a.getJSONObject(k).optString("host") == host) a.getJSONObject(k).put("name", name.take(40))
        prefs().edit().putString("tvs", a.toString()).apply()
    }
    fun forget(ctx: Context, host: String) {
        val a = saved(ctx); val out = JSONArray()
        for (k in 0 until a.length()) if (a.getJSONObject(k).optString("host") != host) out.put(a.getJSONObject(k))
        prefs().edit().putString("tvs", out.toString()).apply()
        if (cur?.host == host) close()
    }

    // ---------- the open TV ----------
    private class Cur(val host: String, val brand: String) { var ws: Ws? = null; var pointer: Ws? = null; var lgId = 0 }
    @Volatile private var cur: Cur? = null
    val open get() = cur != null

    /** Connects (and for Samsung / LG, waits up to 40 s for "Allow" on the TV the first time). */
    fun open(ctx: Context, host: String, brandIn: String?, name: String, done: (String?) -> Unit) {
        app = ctx.applicationContext
        val brand = brandIn ?: brandOf(ctx, host) ?: return done("Not a TV DropWave knows")
        close()
        io.execute {
            try {
                val c = Cur(host, brand)
                when (brand) {
                    "roku" -> { get("http://$host:8060/query/device-info"); save(host, name, brand, null) }
                    "samsung" -> openSamsung(c, name)
                    "lg" -> openLg(c, name)
                    else -> throw Exception("Not a TV DropWave knows")
                }
                cur = c
                emit(JSObject().put("type", "connected"))
                done(null)
            } catch (e: Exception) {
                done(e.message ?: "Couldn’t reach the TV. Is it on?")
            }
        }
    }

    fun close() { val c = cur; cur = null; runCatching { c?.ws?.close() }; runCatching { c?.pointer?.close() } }

    private fun lost() { if (cur != null) { close(); emit(JSObject().put("type", "disconnected")) } }

    // Samsung: the TV shows "Allow DropWave?" once and then gives a token for next time.
    private fun openSamsung(c: Cur, name: String) {
        val app64 = Base64.encodeToString("DropWave".toByteArray(), Base64.NO_WRAP)
        val token = savedOne(c.host)?.optString("token").orEmpty()
        var err: Exception? = null
        for ((port, tls) in listOf(8002 to true, 8001 to false)) {
            try {
                val got = java.util.concurrent.LinkedBlockingQueue<String>()
                val ws = Ws.connect(c.host, port, tls, "/api/v2/channels/samsung.remote.control?name=$app64" + (if (token.isNotBlank()) "&token=$token" else ""),
                    onText = { got.offer(it) }, onClose = { got.offer("{\"event\":\"closed\"}"); lost() })
                emit(JSObject().put("type", "allow").put("brand", "samsung"))
                while (true) {
                    val m = got.poll(40, java.util.concurrent.TimeUnit.SECONDS) ?: throw Exception("No answer. Press “Allow” on the TV when it asks, then try again.")
                    val j = runCatching { JSONObject(m) }.getOrNull() ?: continue
                    when (j.optString("event")) {
                        "ms.channel.connect" -> { c.ws = ws; save(c.host, name, "samsung", j.optJSONObject("data")?.optString("token")?.ifBlank { null }); return }
                        "ms.channel.unauthorized" -> throw Exception("The TV said no. On the TV: Settings › General › External device manager › Device connection manager, allow DropWave.")
                        "closed" -> throw Exception("The TV closed the connection")
                    }
                }
            } catch (e: Exception) { err = e; if (e.message?.contains("said no") == true || e.message?.contains("No answer") == true) throw e }
        }
        throw err ?: Exception("Couldn’t reach the TV")
    }

    // LG webOS: register (the TV asks once), then a second socket for the remote's buttons.
    private val LG_PERMS = listOf("LAUNCH", "LAUNCH_WEBAPP", "APP_TO_APP", "CONTROL_AUDIO", "CONTROL_DISPLAY", "CONTROL_INPUT_JOYSTICK", "CONTROL_INPUT_MEDIA_PLAYBACK",
        "CONTROL_INPUT_TV", "CONTROL_POWER", "CONTROL_INPUT_TEXT", "CONTROL_MOUSE_AND_KEYBOARD", "READ_INSTALLED_APPS", "READ_RUNNING_APPS", "READ_CURRENT_CHANNEL",
        "READ_INPUT_DEVICE_LIST", "READ_TV_CHANNEL_LIST", "WRITE_NOTIFICATION_TOAST", "READ_POWER_STATE", "READ_COUNTRY_INFO")
    private val lgWait = HashMap<String, java.util.concurrent.LinkedBlockingQueue<JSONObject>>()

    private fun openLg(c: Cur, name: String) {
        var err: Exception? = null
        for ((port, tls) in listOf(3001 to true, 3000 to false)) {
            try {
                val reg = java.util.concurrent.LinkedBlockingQueue<JSONObject>()
                val ws = Ws.connect(c.host, port, tls, "/", onText = { t ->
                    val j = runCatching { JSONObject(t) }.getOrNull() ?: return@connect
                    val id = j.optString("id")
                    if (id == "reg0") reg.offer(j) else lgWait.remove(id)?.offer(j)
                }, onClose = { reg.offer(JSONObject().put("type", "closed")); lost() })
                val key = savedOne(c.host)?.optString("token").orEmpty()
                val manifest = JSONObject().put("manifestVersion", 1).put("appVersion", "1.1").put("permissions", JSONArray(LG_PERMS))
                    .put("signed", JSONObject().put("appId", "com.dropwave.remote").put("vendorId", "com.dropwave").put("localizedAppNames", JSONObject().put("", "DropWave")).put("serial", "dropwave"))
                val payload = JSONObject().put("forcePairing", false).put("pairingType", "PROMPT").put("manifest", manifest)
                if (key.isNotBlank()) payload.put("client-key", key)
                ws.send(JSONObject().put("type", "register").put("id", "reg0").put("payload", payload).toString())
                emit(JSObject().put("type", "allow").put("brand", "lg"))
                while (true) {
                    val m = reg.poll(40, java.util.concurrent.TimeUnit.SECONDS) ?: throw Exception("No answer. Press “Allow” on the TV when it asks, then try again.")
                    when (m.optString("type")) {
                        "registered" -> {
                            c.ws = ws
                            save(c.host, name, "lg", m.optJSONObject("payload")?.optString("client-key"))
                            // The buttons' socket.
                            val r = lgCall(c, "ssap://com.webos.service.networkinput/getPointerInputSocket", null)
                            val path = r?.optJSONObject("payload")?.optString("socketPath").orEmpty()
                            if (path.isNotBlank()) {
                                val u = java.net.URI(path)
                                c.pointer = Ws.connect(u.host, if (u.port > 0) u.port else port, u.scheme == "wss", u.rawPath + (u.rawQuery?.let { "?$it" } ?: ""), onText = {}, onClose = {})
                            }
                            return
                        }
                        "error" -> throw Exception(if (m.optString("error").contains("cancel", true) || m.optString("error").contains("denied", true)) "The TV said no. Try again and choose “Allow”." else "The TV refused: ${m.optString("error").take(80)}")
                        "closed" -> throw Exception("The TV closed the connection")
                    }
                }
            } catch (e: Exception) { err = e; if (e.message?.contains("said no") == true || e.message?.contains("No answer") == true) throw e }
        }
        throw err ?: Exception("Couldn’t reach the TV")
    }

    private fun lgCall(c: Cur, uri: String, payload: JSONObject?, wait: Boolean = true): JSONObject? {
        val id = "q" + (++c.lgId)
        val q = java.util.concurrent.LinkedBlockingQueue<JSONObject>()
        if (wait) lgWait[id] = q
        c.ws?.send(JSONObject().put("type", "request").put("id", id).put("uri", uri).apply { if (payload != null) put("payload", payload) }.toString())
        return if (wait) q.poll(4, java.util.concurrent.TimeUnit.SECONDS).also { lgWait.remove(id) } else null
    }

    // ---------- keys ----------
    private val ROKU = mapOf(3 to "Home", 4 to "Back", 19 to "Up", 20 to "Down", 21 to "Left", 22 to "Right", 23 to "Select", 66 to "Enter", 67 to "Backspace",
        24 to "VolumeUp", 25 to "VolumeDown", 164 to "VolumeMute", 26 to "Power", 223 to "PowerOff", 224 to "PowerOn", 85 to "Play", 126 to "Play", 127 to "Play",
        89 to "Rev", 90 to "Fwd", 88 to "InstantReplay", 165 to "Info", 82 to "Info", 84 to "Search", 166 to "ChannelUp", 167 to "ChannelDown", 178 to "InputTuner", 170 to "InputTuner")
    private val SAMSUNG = mapOf(3 to "KEY_HOME", 4 to "KEY_RETURN", 19 to "KEY_UP", 20 to "KEY_DOWN", 21 to "KEY_LEFT", 22 to "KEY_RIGHT", 23 to "KEY_ENTER", 66 to "KEY_ENTER",
        24 to "KEY_VOLUP", 25 to "KEY_VOLDOWN", 164 to "KEY_MUTE", 26 to "KEY_POWER", 223 to "KEY_POWER", 166 to "KEY_CHUP", 167 to "KEY_CHDOWN", 82 to "KEY_MENU",
        165 to "KEY_INFO", 172 to "KEY_GUIDE", 178 to "KEY_SOURCE", 85 to "KEY_PLAY", 126 to "KEY_PLAY", 127 to "KEY_PAUSE", 86 to "KEY_STOP", 89 to "KEY_REWIND", 90 to "KEY_FF",
        175 to "KEY_CAPTION", 229 to "KEY_PRECH", 183 to "KEY_RED", 184 to "KEY_GREEN", 185 to "KEY_YELLOW", 186 to "KEY_CYAN", 170 to "KEY_TV", 176 to "KEY_MENU", 284 to "KEY_APPS")
    private val LG = mapOf(3 to "HOME", 4 to "BACK", 19 to "UP", 20 to "DOWN", 21 to "LEFT", 22 to "RIGHT", 23 to "ENTER", 66 to "ENTER", 82 to "MENU", 165 to "INFO",
        166 to "CHANNELUP", 167 to "CHANNELDOWN", 85 to "PLAY", 126 to "PLAY", 127 to "PAUSE", 86 to "STOP", 89 to "REWIND", 90 to "FASTFORWARD", 172 to "GUIDE",
        175 to "CC", 183 to "RED", 184 to "GREEN", 185 to "YELLOW", 186 to "BLUE", 176 to "MENU", 284 to "HOME", 229 to "BACK")

    private val LG_CALLS = setOf(24, 25, 164, 26, 223, 67, 178)

    /** Returns false when this TV has no such key. */
    fun key(code: Int): Boolean {
        val c = cur ?: throw Exception("Not connected")
        val digit = if (code in 7..16) (code - 7).toString() else null
        when (c.brand) {
            "roku" -> { val k = ROKU[code] ?: digit?.let { "Lit_$it" } ?: return false; io.execute { runCatching { get("http://${c.host}:8060/keypress/$k", "POST") }.onFailure { lost() } } }
            "samsung" -> { val k = SAMSUNG[code] ?: digit?.let { "KEY_$it" } ?: return false; samsungKey(c, k) }
            "lg" -> { if (code !in LG_CALLS && LG[code] == null && digit == null) return false; io.execute {
                when (code) {
                    24 -> lgCall(c, "ssap://audio/volumeUp", null, false)
                    25 -> lgCall(c, "ssap://audio/volumeDown", null, false)
                    164 -> { val m = lgCall(c, "ssap://audio/getStatus", null)?.optJSONObject("payload")?.optBoolean("mute") ?: false; lgCall(c, "ssap://audio/setMute", JSONObject().put("mute", !m), false) }
                    26, 223 -> lgCall(c, "ssap://system/turnOff", null, false)
                    67 -> lgCall(c, "ssap://com.webos.service.ime/deleteCharacters", JSONObject().put("count", 1), false)
                    178 -> lgCall(c, "ssap://tv/switchInput", null, false)
                    else -> { val k = LG[code] ?: digit ?: return@execute; c.pointer?.send("type:button\nname:$k\n\n") }
                }
            } }
            else -> return false
        }
        return true
    }

    private fun samsungKey(c: Cur, k: String) = io.execute {
        runCatching { c.ws!!.send(JSONObject().put("method", "ms.remote.control").put("params", JSONObject().put("Cmd", "Click").put("DataOfCmd", k).put("Option", "false").put("TypeOfRemote", "SendRemoteKey")).toString()) }.onFailure { lost() }
    }

    fun text(s: String) {
        val c = cur ?: throw Exception("Not connected")
        when (c.brand) {
            "roku" -> io.execute { for (ch in s) runCatching { get("http://${c.host}:8060/keypress/Lit_" + URLEncoder.encode(ch.toString(), "UTF-8"), "POST") } }
            "samsung" -> io.execute { runCatching { c.ws!!.send(JSONObject().put("method", "ms.remote.control").put("params", JSONObject().put("Cmd", Base64.encodeToString(s.toByteArray(), Base64.NO_WRAP)).put("DataOfCmd", "base64").put("TypeOfRemote", "SendInputString")).toString()) } }
            "lg" -> io.execute { lgCall(c, "ssap://com.webos.service.ime/insertText", JSONObject().put("text", s).put("replace", 0), false) }
        }
    }

    /** Opens YouTube / Netflix / Prime Video (the links the page uses for Android TV). */
    fun launch(link: String): Boolean {
        val c = cur ?: throw Exception("Not connected")
        val which = when { link.contains("youtube") -> "yt"; link.contains("netflix") -> "nf"; link.contains("primevideo") -> "pv"; link.contains("hotstar") -> "hs"; else -> return false }
        when (c.brand) {
            "roku" -> { val id = mapOf("yt" to "837", "nf" to "12", "pv" to "13")[which] ?: return false; io.execute { runCatching { get("http://${c.host}:8060/launch/$id", "POST") } } }
            "samsung" -> { val id = mapOf("yt" to "111299001912", "nf" to "11101200001", "pv" to "3201512006785")[which] ?: return false
                io.execute { runCatching { c.ws!!.send(JSONObject().put("method", "ms.channel.emit").put("params", JSONObject().put("event", "ed.apps.launch").put("to", "host").put("data", JSONObject().put("appId", id).put("action_type", "DEEP_LINK"))).toString()) } } }
            "lg" -> { val id = mapOf("yt" to "youtube.leanback.v4", "nf" to "netflix", "pv" to "amazon")[which] ?: return false; io.execute { lgCall(c, "ssap://system.launcher/launch", JSONObject().put("id", id), false) } }
        }
        return true
    }

    // ---------- a small WebSocket client (text frames) ----------
    class Ws private constructor(private val sock: Socket, private val onText: (String) -> Unit, private val onClose: () -> Unit) {
        private val out: OutputStream = sock.getOutputStream()
        private val inp: InputStream = sock.getInputStream()
        @Volatile private var closed = false
        private val rnd = SecureRandom()

        companion object {
            private val trustAll = arrayOf<TrustManager>(object : X509TrustManager {
                override fun checkClientTrusted(c: Array<out X509Certificate>?, a: String?) {}
                override fun checkServerTrusted(c: Array<out X509Certificate>?, a: String?) {}
                override fun getAcceptedIssuers(): Array<X509Certificate> = arrayOf()
            })
            fun connect(host: String, port: Int, tls: Boolean, path: String, onText: (String) -> Unit, onClose: () -> Unit): Ws {
                val raw = Socket(); raw.connect(InetSocketAddress(host, port), 3000); raw.soTimeout = 8000
                val s: Socket = if (tls) (SSLContext.getInstance("TLS").apply { init(null, trustAll, SecureRandom()) }.socketFactory.createSocket(raw, host, port, true) as SSLSocket).also { it.startHandshake() } else raw
                val key = Base64.encodeToString(ByteArray(16).also { SecureRandom().nextBytes(it) }, Base64.NO_WRAP)
                s.getOutputStream().write(("GET $path HTTP/1.1\r\nHost: $host:$port\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: $key\r\nSec-WebSocket-Version: 13\r\n\r\n").toByteArray())
                val head = StringBuilder(); val i = s.getInputStream()
                while (!head.endsWith("\r\n\r\n")) { val b = i.read(); if (b < 0) throw Exception("The TV closed the connection"); head.append(b.toChar()); if (head.length > 8192) throw Exception("Bad answer") }
                if (!head.startsWith("HTTP/1.1 101")) throw Exception("The TV refused (${head.lineSequence().first().take(40)})")
                s.soTimeout = 0
                return Ws(s, onText, onClose).also { w -> Thread { w.loop() }.apply { isDaemon = true }.start() }
            }
        }

        @Synchronized fun send(text: String) {
            if (closed) throw Exception("closed")
            val data = text.toByteArray(); val mask = ByteArray(4).also { rnd.nextBytes(it) }
            val h = java.io.ByteArrayOutputStream(); h.write(0x81)
            when { data.size < 126 -> h.write(0x80 or data.size); data.size < 65536 -> { h.write(0x80 or 126); h.write(data.size shr 8); h.write(data.size and 0xff) }
                else -> { h.write(0x80 or 127); for (k in 7 downTo 0) h.write(((data.size.toLong() shr (8 * k)) and 0xff).toInt()) } }
            h.write(mask); for (k in data.indices) h.write(data[k].toInt() xor mask[k % 4].toInt())
            out.write(h.toByteArray()); out.flush()
        }

        private fun readN(n: Int): ByteArray { val b = ByteArray(n); var got = 0; while (got < n) { val r = inp.read(b, got, n - got); if (r < 0) throw Exception("eof"); got += r }; return b }

        private fun loop() {
            val msg = java.io.ByteArrayOutputStream()
            try {
                while (!closed) {
                    val h = readN(2); val op = h[0].toInt() and 0x0f; val fin = h[0].toInt() and 0x80 != 0
                    var len = (h[1].toInt() and 0x7f).toLong()
                    if (len == 126L) readN(2).let { len = ((it[0].toInt() and 0xff shl 8) or (it[1].toInt() and 0xff)).toLong() }
                    else if (len == 127L) readN(8).let { b -> len = 0; for (x in b) len = (len shl 8) or (x.toLong() and 0xff) }
                    val masked = h[1].toInt() and 0x80 != 0
                    val m = if (masked) readN(4) else null
                    val p = readN(len.toInt()); if (m != null) for (k in p.indices) p[k] = (p[k].toInt() xor m[k % 4].toInt()).toByte()
                    when (op) {
                        0x8 -> break
                        0x9 -> synchronized(this) { out.write(byteArrayOf(0x8A.toByte(), 0x80.toByte(), 0, 0, 0, 0)); out.flush() } // pong
                        0x1, 0x0 -> { msg.write(p); if (fin) { onText(msg.toString("UTF-8")); msg.reset() } }
                    }
                }
            } catch (_: Exception) {}
            if (!closed) { closed = true; runCatching { sock.close() }; onClose() }
        }

        fun close() { closed = true; runCatching { sock.close() } }
    }
}
