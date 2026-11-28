package com.dropwave.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.net.wifi.WifiManager
import android.provider.OpenableColumns
import android.util.Base64
import android.util.Log
import android.util.Size
import com.getcapacitor.JSObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.OutputStream
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.security.SecureRandom
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

/**
 * Serves the photos and videos picked for "Show on TV" to the TV over the Wi-Fi, so the TV plays
 * them straight from the phone (nothing goes through the internet). Each session gets a random
 * token in the path; photos are sent as a 1920 px JPEG (fast on any TV, HEIC included), videos as
 * they are, with Range support for seeking.
 */
object CastServer {
    private const val TAG = "DropWave"
    const val PORT = 47831

    class Item(val id: Int, val uri: Uri, val name: String, val mime: String, val size: Long) {
        val photo get() = mime.startsWith("image/")
    }

    private lateinit var app: Context
    private var server: ServerSocket? = null
    private val pool = Executors.newCachedThreadPool()
    private val items = ConcurrentHashMap<Int, Item>()
    private val ids = AtomicInteger()
    private var token = ""
    // The last few photos made TV-sized, so going back and forth is instant.
    private val scaled = object : LinkedHashMap<Int, ByteArray>(8, 0.75f, true) {
        override fun removeEldestEntry(e: MutableMap.MutableEntry<Int, ByteArray>?) = size > 6
    }

    /** Adds picked files; returns them for the page (with a small thumbnail). */
    fun add(ctx: Context, uris: List<Uri>): List<JSObject> {
        app = ctx.applicationContext
        val cr = app.contentResolver
        return uris.mapNotNull { u ->
            runCatching {
                var name = "file"; var size = -1L
                cr.query(u, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                    if (c.moveToFirst()) { name = c.getString(0) ?: name; if (!c.isNull(1)) size = c.getLong(1) }
                }
                val mime = cr.getType(u) ?: MediaSaver.mimeOf(name)
                if (!mime.startsWith("image/") && !mime.startsWith("video/")) return@runCatching null
                val it = Item(ids.incrementAndGet(), u, name, mime, size)
                items[it.id] = it
                JSObject().put("id", it.id).put("name", name).put("mime", mime).put("photo", it.photo).put("thumb", thumb(u))
            }.getOrNull()
        }
    }

    fun get(id: Int): Item? = items[id]

    fun remove(id: Int) { items.remove(id); synchronized(scaled) { scaled.remove(id) } }

    fun clear() { items.clear(); synchronized(scaled) { scaled.clear() }; stop() }

    /** The address the TV loads this item from, or null when the phone isn't on a Wi-Fi. */
    fun url(ctx: Context, id: Int): String? {
        val it = items[id] ?: return null
        val ip = wifiIp(ctx) ?: return null
        start()
        val ext = if (it.photo) "jpg" else it.name.substringAfterLast('.', "mp4")
        return "http://$ip:$PORT/c/$token/$id.$ext"
    }

    fun mimeFor(it: Item) = if (it.photo) "image/jpeg" else it.mime

    private fun thumb(u: Uri): String? = runCatching {
        val b = app.contentResolver.loadThumbnail(u, Size(240, 240), null)
        val o = ByteArrayOutputStream()
        b.compress(Bitmap.CompressFormat.JPEG, 72, o)
        "data:image/jpeg;base64," + Base64.encodeToString(o.toByteArray(), Base64.NO_WRAP)
    }.getOrNull()

    @Synchronized
    private fun start() {
        if (server?.isClosed == false) return
        if (token.isEmpty()) token = ByteArray(12).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
        val s = ServerSocket()
        s.reuseAddress = true
        s.bind(java.net.InetSocketAddress(PORT), 16)
        server = s
        pool.execute {
            while (!s.isClosed) {
                val c = try { s.accept() } catch (_: Exception) { break }
                pool.execute { runCatching { serve(c) }.onFailure { Log.w(TAG, "cast: ${it.message}") }; runCatching { c.close() } }
            }
        }
    }

    @Synchronized
    fun stop() { runCatching { server?.close() }; server = null; token = "" }

    private fun serve(c: Socket) {
        c.soTimeout = 60000
        val input = BufferedInputStream(c.getInputStream())
        val out = c.getOutputStream().buffered(1 shl 16)
        val first = readLine(input) ?: return
        val headers = mutableMapOf<String, String>()
        while (true) { val l = readLine(input) ?: break; if (l.isEmpty()) break; headers[l.substringBefore(':').trim().lowercase()] = l.substringAfter(':', "").trim() }
        val parts = first.split(' ')
        val method = parts.getOrElse(0) { "" }
        val path = parts.getOrElse(1) { "" }.substringBefore('?')
        val prefix = "/c/$token/"
        val id = if (token.isNotEmpty() && path.startsWith(prefix)) path.removePrefix(prefix).substringBefore('.').toIntOrNull() else null
        val it = id?.let { items[it] }
        if (it == null || (method != "GET" && method != "HEAD")) { head(out, 404, "text/plain", 0); out.flush(); return }
        if (it.photo) {
            val bytes = photo(it) ?: run { head(out, 404, "text/plain", 0); out.flush(); return }
            head(out, 200, "image/jpeg", bytes.size.toLong(), mapOf("Accept-Ranges" to "none"))
            if (method == "GET") out.write(bytes)
            out.flush(); return
        }
        app.contentResolver.openInputStream(it.uri)?.use { inp ->
            val size = it.size
            var start = 0L; var end = size - 1
            val range = headers["range"]
            if (range != null && size > 0 && range.startsWith("bytes=")) {
                val p = range.removePrefix("bytes=").substringBefore(',').split('-')
                start = p.getOrElse(0) { "" }.toLongOrNull() ?: 0L
                end = p.getOrElse(1) { "" }.toLongOrNull()?.coerceAtMost(size - 1) ?: (size - 1)
                if (start > end) { head(out, 416, "text/plain", 0, mapOf("Content-Range" to "bytes */$size")); out.flush(); return }
                var skip = start
                while (skip > 0) { val n = inp.skip(skip); if (n <= 0) break; skip -= n }
                head(out, 206, it.mime, end - start + 1, mapOf("Content-Range" to "bytes $start-$end/$size", "Accept-Ranges" to "bytes"))
            } else head(out, 200, it.mime, size, mapOf("Accept-Ranges" to "bytes"))
            if (method == "HEAD") { out.flush(); return }
            val buf = ByteArray(1 shl 16)
            var left = if (size >= 0) end - start + 1 else Long.MAX_VALUE
            while (left > 0) {
                val n = inp.read(buf, 0, minOf(buf.size.toLong(), left).toInt())
                if (n <= 0) break
                out.write(buf, 0, n); left -= n
            }
            out.flush()
        } ?: run { head(out, 404, "text/plain", 0); out.flush() }
    }

    /** The photo as a JPEG no bigger than 1920 px, the right way up. */
    private fun photo(it: Item): ByteArray? {
        synchronized(scaled) { scaled[it.id]?.let { b -> return b } }
        val bytes = runCatching {
            val bmp = ImageDecoder.decodeBitmap(ImageDecoder.createSource(app.contentResolver, it.uri)) { d, info, _ ->
                val w = info.size.width; val h = info.size.height
                val k = 1920.0 / maxOf(w, h)
                if (k < 1) d.setTargetSize((w * k).toInt().coerceAtLeast(1), (h * k).toInt().coerceAtLeast(1))
                d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            }
            ByteArrayOutputStream().also { o -> bmp.compress(Bitmap.CompressFormat.JPEG, 88, o); bmp.recycle() }.toByteArray()
        }.onFailure { e -> Log.w(TAG, "cast photo: ${e.message}") }.getOrNull() ?: return null
        synchronized(scaled) { scaled[it.id] = bytes }
        return bytes
    }

    private fun readLine(input: java.io.InputStream): String? {
        val sb = StringBuilder()
        while (true) {
            val b = input.read()
            if (b < 0) return if (sb.isEmpty()) null else sb.toString()
            if (b == '\n'.code) return sb.toString().trimEnd('\r')
            sb.append(b.toChar())
            if (sb.length > 8192) return null
        }
    }

    private fun head(out: OutputStream, code: Int, type: String, len: Long, extra: Map<String, String> = emptyMap()) {
        val reason = mapOf(200 to "OK", 206 to "Partial Content", 404 to "Not Found", 416 to "Range Not Satisfiable")[code] ?: "OK"
        val sb = StringBuilder("HTTP/1.1 $code $reason\r\nContent-Type: $type\r\nConnection: close\r\nAccess-Control-Allow-Origin: *\r\n")
        if (len >= 0) sb.append("Content-Length: $len\r\n")
        extra.forEach { (k, v) -> sb.append("$k: $v\r\n") }
        sb.append("\r\n")
        out.write(sb.toString().toByteArray())
    }

    private fun wifiIp(ctx: Context): String? {
        val wm = ctx.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        @Suppress("DEPRECATION")
        val v = wm?.connectionInfo?.ipAddress ?: 0
        if (v != 0) return "${v and 0xff}.${v shr 8 and 0xff}.${v shr 16 and 0xff}.${v shr 24 and 0xff}"
        return runCatching {
            NetworkInterface.getNetworkInterfaces().toList().filter { it.isUp && it.name.startsWith("wlan") }
                .flatMap { it.inetAddresses.toList() }.firstOrNull { it is Inet4Address && !it.isLoopbackAddress }?.hostAddress
        }.getOrNull()
    }
}
