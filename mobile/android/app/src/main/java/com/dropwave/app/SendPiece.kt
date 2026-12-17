package com.dropwave.app

import android.content.Context
import com.getcapacitor.JSObject
import java.io.FileDescriptor
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLSocketFactory

/**
 * Sends one piece of a file to the paired PC, straight from storage to the Wi-Fi. The page (transfer.js)
 * decides which piece, when to pause and what to do after a lost connection; the bytes never pass through
 * it, which held a fast Wi-Fi to about 4 MB/s.
 */
object SendPiece {
    private val conns = ConcurrentHashMap<String, HttpURLConnection>()
    private val dropped = ConcurrentHashMap.newKeySet<String>()
    @Volatile private var tls: SSLSocketFactory? = null // one for all, so connections are used again
    private val anyName = javax.net.ssl.HostnameVerifier { _, _ -> true } // identity = pinned certificate

    class Unreadable(msg: String) : IOException(msg)

    /** Reads, hashes and posts the piece. Answers { status, body }. */
    fun run(c: Context, id: String, url: String, key: String, fd: FileDescriptor, off: Long, len: Int): JSObject {
        try {
            val buf = ByteArray(len)
            var got = 0
            while (got < len) {
                val n = try { android.system.Os.pread(fd, buf, got, len - got, off + got) } catch (e: Exception) { throw Unreadable(e.message ?: "Couldn’t read the file") }
                if (n <= 0) break
                got += n
            }
            if (got != len) throw Unreadable("The file is shorter than it was")
            val sha = MessageDigest.getInstance("SHA-256").digest(buf).joinToString("") { "%02x".format(it) }
            if (dropped.contains(id)) throw IOException("Stopped")
            val conn = URL("$url&sha=$sha").openConnection() as HttpURLConnection
            conns[id] = conn
            if (conn is HttpsURLConnection) {
                conn.sslSocketFactory = tls ?: Pins.socketFactory(c).also { tls = it }
                conn.hostnameVerifier = anyName
            }
            conn.connectTimeout = 8000
            conn.readTimeout = 30000
            conn.requestMethod = "POST"
            conn.doOutput = true
            conn.setRequestProperty("X-DropWave-Key", key)
            conn.setRequestProperty("Content-Type", "application/octet-stream")
            conn.setFixedLengthStreamingMode(len)
            if (dropped.contains(id)) throw IOException("Stopped")
            conn.outputStream.use { out ->
                var at = 0
                var told = 0L
                while (at < len) {
                    val n = minOf(1 shl 17, len - at)
                    out.write(buf, at, n)
                    at += n
                    val now = System.currentTimeMillis()
                    if (now - told > 200 || at == len) { told = now; DropWavePlugin.emitOnly("piece", JSObject().put("id", id).put("sent", at)) }
                }
            }
            val status = conn.responseCode
            val body = (if (status < 400) conn.inputStream else conn.errorStream)?.use { it.readBytes().toString(Charsets.UTF_8) } ?: ""
            return JSObject().put("status", status).put("body", body)
        } finally {
            conns.remove(id)
            dropped.remove(id)
        }
    }

    /** Paused, cancelled or stuck: let go of it now. */
    fun drop(id: String) {
        dropped.add(id)
        conns[id]?.let { runCatching { it.disconnect() } }
    }
}
