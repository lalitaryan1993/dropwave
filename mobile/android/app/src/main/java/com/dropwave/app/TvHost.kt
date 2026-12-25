package com.dropwave.app

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.provider.Settings
import android.util.Log
import com.getcapacitor.JSObject
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.OutputStream
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * DropWave on the TV: announces "_dwtv._tcp" on the Wi-Fi and answers PCs and phones that want
 * to show their screen here. The WebRTC part runs in the TV page; this only carries the offer in
 * and the answer back (POST /rtc/offer), so the picture itself goes straight device to device.
 */
object TvHost {
    private const val TAG = "DropWave"
    const val PORT = 47834
    private const val SERVICE = "_dwtv._tcp."

    private var server: ServerSocket? = null
    private val pool = Executors.newCachedThreadPool()
    private var nsd: NsdManager? = null
    private var reg: NsdManager.RegistrationListener? = null
    private val ids = AtomicInteger()
    private class Wait(val latch: CountDownLatch = CountDownLatch(1)) { @Volatile var answer: String? = null; @Volatile var error: String? = null }
    private val waits = ConcurrentHashMap<Int, Wait>()
    @Volatile var running = false; private set
    /** The TV page is loaded and listening (set when it calls tvHostStart). */
    @Volatile var pageReady = false
    /** DropWave is the app on the TV screen right now. */
    @Volatile var visible = false

    /** Another app is on the TV: bring DropWave TV to the front and wait for its page. */
    private fun comeForward(ctx: Context) {
        if (visible && pageReady) return
        runCatching {
            ctx.startActivity(android.content.Intent(ctx, MainActivity::class.java)
                .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK or android.content.Intent.FLAG_ACTIVITY_REORDER_TO_FRONT))
        }
        val until = System.currentTimeMillis() + 10_000
        while (System.currentTimeMillis() < until && !(visible && pageReady)) Thread.sleep(150)
        Thread.sleep(300) // let the page settle
    }

    fun name(ctx: Context): String =
        Settings.Global.getString(ctx.contentResolver, Settings.Global.DEVICE_NAME)?.takeIf { it.isNotBlank() } ?: "${Build.MANUFACTURER} ${Build.MODEL}".trim()

    @Synchronized
    fun start(ctx: Context) {
        if (running) return
        val app = ctx.applicationContext
        val s = ServerSocket()
        s.reuseAddress = true
        s.bind(java.net.InetSocketAddress(PORT), 16)
        server = s; running = true
        pool.execute {
            while (!s.isClosed) {
                val c = try { s.accept() } catch (_: Exception) { break }
                pool.execute { runCatching { serve(app, c) }.onFailure { Log.w(TAG, "tvhost: ${it.message}") }; runCatching { c.close() } }
            }
        }
        // Be findable on the Wi-Fi.
        val info = NsdServiceInfo().apply { serviceName = name(app); serviceType = SERVICE; port = PORT }
        val l = object : NsdManager.RegistrationListener {
            override fun onServiceRegistered(i: NsdServiceInfo) {}
            override fun onRegistrationFailed(i: NsdServiceInfo, e: Int) { Log.w(TAG, "tvhost nsd $e") }
            override fun onServiceUnregistered(i: NsdServiceInfo) {}
            override fun onUnregistrationFailed(i: NsdServiceInfo, e: Int) {}
        }
        nsd = app.getSystemService(Context.NSD_SERVICE) as NsdManager
        runCatching { nsd?.registerService(info, NsdManager.PROTOCOL_DNS_SD, l); reg = l }
    }

    @Synchronized
    fun stop() {
        runCatching { reg?.let { nsd?.unregisterService(it) } }; reg = null
        runCatching { server?.close() }; server = null; running = false
    }

    /** On a phone: DropWave TVs on this Wi-Fi ({name, host, port}), found for [ms] milliseconds. */
    fun discover(ctx: Context, ms: Long, done: (List<JSObject>) -> Unit) {
        val nm = ctx.applicationContext.getSystemService(Context.NSD_SERVICE) as NsdManager
        val found = ConcurrentHashMap<String, JSObject>()
        val resolveQueue = java.util.concurrent.LinkedBlockingQueue<NsdServiceInfo>()
        val dl = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(t: String) {}
            override fun onDiscoveryStopped(t: String) {}
            override fun onStartDiscoveryFailed(t: String, e: Int) {}
            override fun onStopDiscoveryFailed(t: String, e: Int) {}
            override fun onServiceFound(i: NsdServiceInfo) { resolveQueue.offer(i) }
            override fun onServiceLost(i: NsdServiceInfo) {}
        }
        runCatching { nm.discoverServices(SERVICE, NsdManager.PROTOCOL_DNS_SD, dl) }
        pool.execute {
            // Resolve one at a time (older Android allows only one resolve in flight).
            val end = System.currentTimeMillis() + ms
            while (System.currentTimeMillis() < end) {
                val i = resolveQueue.poll(200, TimeUnit.MILLISECONDS) ?: continue
                val latch = CountDownLatch(1)
                @Suppress("DEPRECATION")
                runCatching {
                    nm.resolveService(i, object : NsdManager.ResolveListener {
                        override fun onResolveFailed(s: NsdServiceInfo, e: Int) { latch.countDown() }
                        override fun onServiceResolved(s: NsdServiceInfo) {
                            val host = s.host?.hostAddress
                            if (host != null && !host.contains(':')) found[host] = JSObject().put("name", s.serviceName).put("host", host).put("port", s.port)
                            latch.countDown()
                        }
                    })
                }
                latch.await(2, TimeUnit.SECONDS)
            }
            runCatching { nm.stopServiceDiscovery(dl) }
            done(found.values.toList())
        }
    }

    /** The TV page's answer to an offer. */
    fun answer(id: Int, sdp: String?, error: String?) {
        val w = waits[id] ?: return
        w.answer = sdp; w.error = error; w.latch.countDown()
    }

    private fun serve(ctx: Context, c: Socket) {
        c.soTimeout = 30000
        val input = BufferedInputStream(c.getInputStream())
        val out = c.getOutputStream().buffered()
        val first = line(input) ?: return
        val headers = mutableMapOf<String, String>()
        while (true) { val l = line(input) ?: break; if (l.isEmpty()) break; headers[l.substringBefore(':').trim().lowercase()] = l.substringAfter(':', "").trim() }
        val method = first.substringBefore(' ')
        val path = first.split(' ').getOrElse(1) { "" }.substringBefore('?')
        if (method == "OPTIONS") { reply(out, 204, ""); return }
        when {
            method == "GET" && path == "/hello" -> reply(out, 200, JSONObject().put("app", "dropwave-tv").put("name", name(ctx)).toString())
            method == "POST" && path == "/rtc/offer" -> {
                val len = headers["content-length"]?.toIntOrNull() ?: 0
                if (len <= 0 || len > 200_000) return reply(out, 400, "{\"error\":\"Bad request\"}")
                val body = ByteArray(len); var got = 0
                while (got < len) { val n = input.read(body, got, len - got); if (n < 0) break; got += n }
                val req = runCatching { JSONObject(String(body, 0, got)) }.getOrNull() ?: return reply(out, 400, "{\"error\":\"Bad request\"}")
                comeForward(ctx)
                val id = ids.incrementAndGet(); val w = Wait(); waits[id] = w
                DropWavePlugin.emitOnly("tvhost", JSObject().put("type", "offer").put("id", id).put("sdp", req.optString("sdp")).put("from", req.optString("from", "A device").take(60)).put("kind", req.optString("kind", "screen")))
                val ok = w.latch.await(20, TimeUnit.SECONDS)
                waits.remove(id)
                if (!ok || w.answer == null) reply(out, 409, JSONObject().put("error", w.error ?: "The TV didn’t answer").toString())
                else reply(out, 200, JSONObject().put("sdp", w.answer).toString())
            }
            // A phone's screen (its hardware H.264 stream), played by the TV's own decoder.
            method == "POST" && path == "/api/mirror" -> {
                val from = first.substringAfter("from=", "").substringBefore('&').substringBefore(' ').let { runCatching { java.net.URLDecoder.decode(it, "UTF-8") }.getOrDefault(it) }.ifBlank { "a phone" }.take(60)
                val body = if (headers["transfer-encoding"]?.contains("chunked", true) == true) Chunked(input) else input
                c.soTimeout = 0
                TvMirrorActivity.play(ctx, body, from)
                reply(out, 200, "{}")
            }
            // Ghar (home) intercom and family board, from the PC on the home Wi-Fi. Text and a short voice clip only.
            method == "POST" && (path == "/ghar/announce" || path == "/ghar/board") -> {
                val len = headers["content-length"]?.toIntOrNull() ?: 0
                if (len <= 0 || len > 1_500_000) return reply(out, 400, "{\"error\":\"Bad request\"}")
                val body = ByteArray(len); var got = 0
                while (got < len) { val n = input.read(body, got, len - got); if (n < 0) break; got += n }
                val text = String(body, 0, got)
                val req = runCatching { JSONObject(text) }.getOrNull() ?: return reply(out, 400, "{\"error\":\"Bad request\"}")
                if (path == "/ghar/board") {
                    Ghar.saveBoard(ctx, text)
                    DropWavePlugin.emitOnly("tvhost", JSObject().put("type", "board").put("data", text))
                } else if (visible && pageReady) {
                    DropWavePlugin.emitOnly("tvhost", JSObject().put("type", "announce").put("data", text))
                } else Ghar.showOnTv(ctx, req)
                reply(out, 200, "{}")
            }
            // PC library: a PC shares its movie folders with this TV, or plays one file here, on the TV's own player.
            method == "POST" && (path == "/lib/pc" || path == "/lib/forget" || path == "/play") -> {
                val len = headers["content-length"]?.toIntOrNull() ?: 0
                if (len <= 0 || len > 64_000) return reply(out, 400, "{\"error\":\"Bad request\"}")
                val body = ByteArray(len); var got = 0
                while (got < len) { val n = input.read(body, got, len - got); if (n < 0) break; got += n }
                val req = runCatching { JSONObject(String(body, 0, got)) }.getOrNull() ?: return reply(out, 400, "{\"error\":\"Bad request\"}")
                when (path) {
                    "/lib/pc" -> if (!TvLib.savePc(ctx, req)) return reply(out, 400, "{\"error\":\"Bad request\"}")
                    "/lib/forget" -> TvLib.forgetPc(ctx, req.optString("id"))
                    else -> {
                        val url = req.optString("url")
                        if (!Regex("^http://(10|172|192|169)\\.[0-9.]+:\\d{2,5}/.*").matches(url)) return reply(out, 400, "{\"error\":\"Bad request\"}")
                        TvPlayerActivity.open(ctx, JSONObject().put("url", url).put("title", req.optString("title", "Video").take(200))
                            .put("subs", req.optJSONArray("subs") ?: org.json.JSONArray()).put("key", req.optString("key").take(600)).put("from", req.optString("from").take(60))
                            .put("kind", if (req.optString("kind") == "audio") "audio" else "video")
                            .put("thumb", req.optString("thumb").takeIf { it.startsWith("http://") }?.take(600) ?: ""))
                    }
                }
                if (path != "/play") DropWavePlugin.emitOnly("tvhost", JSObject().put("type", "libpcs"))
                reply(out, 200, "{}")
            }
            method == "POST" && path == "/rtc/stop" -> { DropWavePlugin.emitOnly("tvhost", JSObject().put("type", "stop")); reply(out, 200, "{}") }
            else -> reply(out, 404, "{\"error\":\"Not found\"}")
        }
    }

    /** Reads an HTTP "Transfer-Encoding: chunked" body as one plain stream. */
    private class Chunked(private val src: java.io.InputStream) : java.io.InputStream() {
        private var left = 0L; private var done = false
        private fun next(): Boolean {
            if (done) return false
            val size = line(src)?.substringBefore(';')?.trim()?.toLongOrNull(16) ?: run { done = true; return false }
            if (size == 0L) { done = true; return false }
            left = size; return true
        }
        override fun read(): Int { val b = ByteArray(1); return if (read(b, 0, 1) <= 0) -1 else b[0].toInt() and 0xff }
        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (left == 0L) { if (!next()) return -1 }
            val n = src.read(b, off, minOf(len.toLong(), left).toInt())
            if (n < 0) { done = true; return -1 }
            left -= n
            if (left == 0L) line(src) // the CRLF after each chunk
            return n
        }
    }

    private fun reply(out: OutputStream, code: Int, json: String) {
        val b = json.toByteArray()
        val reason = mapOf(200 to "OK", 204 to "No Content", 400 to "Bad Request", 404 to "Not Found", 409 to "Conflict")[code] ?: "OK"
        out.write(("HTTP/1.1 $code $reason\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: ${b.size}\r\nConnection: close\r\n" +
            "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\n" +
            "Access-Control-Allow-Private-Network: true\r\n\r\n").toByteArray())
        out.write(b); out.flush()
    }

    private fun line(input: java.io.InputStream): String? {
        val sb = StringBuilder()
        while (true) {
            val b = input.read()
            if (b < 0) return if (sb.isEmpty()) null else sb.toString()
            if (b == '\n'.code) return sb.toString().trimEnd('\r')
            sb.append(b.toChar())
            if (sb.length > 8192) return null
        }
    }
}
