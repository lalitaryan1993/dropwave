package com.dropwave.app

import android.app.PendingIntent
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Environment
import android.provider.MediaStore
import android.util.Log
import android.webkit.MimeTypeMap
import androidx.core.app.NotificationCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.HttpsURLConnection

/**
 * Downloads a file from a paired PC: photos into Pictures/DropWave and videos into Movies/DropWave (so the
 * gallery shows them), music into Music/DropWave, everything else into Download/DropWave.
 *  - HTTPS uses the pinned certificate (Android's DownloadManager only trusts certificate authorities).
 *  - A dropped connection is picked up again with a Range request, from the byte it stopped at.
 *  - The bytes are hashed while they arrive; when the PC sent a SHA-256 the file is checked against it
 *    (a mismatch deletes the file and says so).
 *  - Progress goes to the page ("download" events) and to a notification; tapping "done" opens the file.
 */
object PinnedDownload {
    private const val TAG = "DropWave"
    private const val TRIES = 8
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val seq = AtomicInteger(1)
    private val cancelled = ConcurrentHashMap<Int, Boolean>()
    private val paused = ConcurrentHashMap<Int, Boolean>()
    private val conns = ConcurrentHashMap<Int, HttpURLConnection>()

    fun start(ctx: Context, url: String, name: String, sha: String?, plain: Boolean = false): Int {
        val c = ctx.applicationContext
        val id = seq.getAndIncrement()
        scope.launch { run(c, id, url, name, sha?.lowercase()?.takeIf { Regex("^[0-9a-f]{64}$").matches(it) }, plain) }
        return id
    }

    /** Stops reading and lets the connection go; resume() asks the PC for the rest from that byte. */
    fun pause(id: Int) {
        paused[id] = true
        conns[id]?.let { c -> scope.launch { runCatching { c.disconnect() } } }
    }

    fun resume(id: Int) { paused.remove(id) }

    fun cancel(id: Int) {
        cancelled[id] = true
        paused.remove(id)
        conns[id]?.let { runCatching { it.disconnect() } }
    }

    private fun event(id: Int, name: String, state: String, done: Long, total: Long, extra: JSObject.() -> Unit = {}) {
        DropWavePlugin.emitOnly("download", JSObject().put("id", id).put("name", name).put("state", state)
            .put("done", done).put("total", total).apply(extra))
    }

    /** The PC's fast port for files (and its address on its own hotspot), best first; empty when it has none. */
    private fun routes(c: Context, url: String): List<String> = runCatching {
        val u = URL(url)
        val key = Regex("[?&](key=[^&]+)").find(url)?.groupValues?.get(1) ?: return emptyList()
        val q = connect(c, "${u.protocol}://${u.authority}/api/lane?$key", false)
        try {
            q.connectTimeout = 4000; q.readTimeout = 4000
            if (q.responseCode != 200) return emptyList() // an older PC
            val j = JSONObject(q.inputStream.bufferedReader().readText())
            val port = j.optInt("lane")
            if (port !in 1..65535) return emptyList()
            listOf(j.optString("near"), u.host).filter { it.isNotEmpty() }.distinct().map { "${u.protocol}://$it:$port${u.file}" }
        } finally { q.disconnect() }
    }.getOrDefault(emptyList())

    private fun connect(c: Context, url: String, plain: Boolean): HttpURLConnection {
        val conn = URL(url).openConnection() as HttpURLConnection
        if (conn is HttpsURLConnection && !plain) {
            conn.sslSocketFactory = Pins.socketFactory(c)
            conn.setHostnameVerifier { _, _ -> true } // identity = pinned certificate, not a hostname
        }
        return conn
    }

    private fun open(c: Context, id: Int, url: String, from: Long, plain: Boolean, fast: Boolean): HttpURLConnection {
        val conn = connect(c, url, plain)
        conn.connectTimeout = if (fast) 4000 else 15000
        conn.readTimeout = 30000
        if (from > 0) conn.setRequestProperty("Range", "bytes=$from-")
        conns[id] = conn
        return conn
    }

    private suspend fun run(c: Context, id: Int, url: String, name: String, want: String?, plain: Boolean) {
        val nid = Notifs.num("dl:$id:$url")
        val b = NotificationCompat.Builder(c, Notifs.CH_DOWNLOADS)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(name)
            .setContentText("Downloading…")
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .setProgress(100, 0, true)
        Notifs.post(c, nid, b)

        val cr = c.contentResolver
        var item: Uri? = null
        val md = MessageDigest.getInstance("SHA-256")
        var done = 0L
        var total = -1L
        var mime = mimeFor(name, null)
        var folder = DOWNLOADS
        var tries = 0
        val shut = HashSet<String>() // fast ways that did not answer (a firewall): not again for this file
        var lastUi = 0L
        var lastBytes = 0L
        var lastT = System.currentTimeMillis()
        try {
            while (true) {
                if (cancelled[id] == true) throw CancelledException()
                if (paused[id] == true) {
                    event(id, name, "paused", done, total)
                    b.setContentText("Paused${if (total > 0) " · ${pct(done, total)}% saved" else ""}")
                    Notifs.post(c, nid, b)
                    while (paused[id] == true && cancelled[id] != true) delay(200)
                    tries = 0; lastBytes = done; lastT = System.currentTimeMillis()
                    continue
                }
                var way: String? = null // the fast way being tried, until it answers
                try {
                    way = if (plain) null else routes(c, url).firstOrNull { URL(it).host !in shut }
                    val conn = open(c, id, way ?: url, done, plain, way != null)
                    val code = conn.responseCode
                    way = null
                    if (done > 0 && code == 200) {
                        // The PC ignored the range: start over rather than append a second copy.
                        done = 0; md.reset()
                        item?.let { runCatching { cr.delete(it, null, null) } }; item = null
                    } else if (code != 200 && code != 206) {
                        if (code in 400..499) throw FatalException(if (code == 404 || code == 410) "This file is no longer on the PC" else "PC answered $code")
                        throw IOException("PC answered $code")
                    }
                    if (total < 0) {
                        val len = conn.contentLengthLong
                        total = if (code == 206) conn.getHeaderField("Content-Range")?.substringAfterLast('/')?.toLongOrNull() ?: -1 else len
                        mime = mimeFor(name, conn.contentType)
                    }
                    if (item == null) {
                        fun place(as_: String) = runCatching { cr.insert(collection(as_), ContentValues().apply {
                            put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                            put(MediaStore.MediaColumns.MIME_TYPE, mime)
                            put(MediaStore.MediaColumns.RELATIVE_PATH, as_)
                            put(MediaStore.MediaColumns.IS_PENDING, 1)
                        }) }.onFailure { Log.w(TAG, "no place in $as_", it) }.getOrNull()
                        folder = if (plain) DOWNLOADS else MediaSaver.folderFor(mime)
                        item = place(folder)
                        // (a kind of picture or video this phone's gallery doesn't take)
                        if (item == null && folder != DOWNLOADS) { folder = DOWNLOADS; item = place(folder) }
                        if (item == null) throw FatalException("Couldn't create the file on this phone")
                    }
                    event(id, name, "active", done, total)
                    conn.inputStream.use { input ->
                        (cr.openOutputStream(item!!, if (done > 0) "wa" else "w") ?: throw FatalException("Couldn't write to Downloads")).use { out ->
                            val buf = ByteArray(1 shl 16)
                            while (true) {
                                if (cancelled[id] == true) throw CancelledException()
                                if (paused[id] == true) throw IOException("Paused")
                                val n = input.read(buf)
                                if (n <= 0) break
                                out.write(buf, 0, n)
                                md.update(buf, 0, n)
                                done += n
                                tries = 0
                                val now = System.currentTimeMillis()
                                if (now - lastUi > 400) {
                                    val bps = (done - lastBytes) * 1000 / maxOf(1, now - lastT)
                                    lastUi = now; lastBytes = done; lastT = now
                                    if (total > 0) b.setProgress(100, (done * 100 / total).toInt(), false).setContentText("${pct(done, total)}% · ${size(bps)}/s")
                                    Notifs.post(c, nid, b)
                                    event(id, name, "active", done, total) { put("bps", bps) }
                                }
                            }
                        }
                    }
                    if (total > 0 && done < total) throw IOException("Connection closed at $done of $total")
                    break
                } catch (e: IOException) {
                    if (cancelled[id] == true) throw CancelledException()
                    if (paused[id] == true) continue // waits at the top, then asks for the rest
                    if (way != null) { shut.add(URL(way).host); continue } // the next way, at once
                    if (++tries > TRIES) throw FatalException("The connection to the PC dropped")
                    Log.w(TAG, "download $name: ${e.message}; resuming at $done (try $tries)")
                    event(id, name, "reconnecting", done, total)
                    b.setContentText("Reconnecting… ${if (total > 0) "${pct(done, total)}% saved" else ""}")
                    Notifs.post(c, nid, b)
                    delay(minOf(8000L, 600L * tries))
                } finally {
                    conns.remove(id)?.disconnect()
                }
            }

            val got = md.digest().joinToString("") { "%02x".format(it) }
            if (want != null && got != want) throw FatalException("The file arrived damaged (checksum didn't match). Try again.")
            cr.update(item!!, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
            val verified = want != null
            event(id, name, "done", done, done) { put("verified", verified); put("uri", item.toString()); put("folder", folder); put("sha256", got) }

            val view = Intent(Intent.ACTION_VIEW).setDataAndType(item, mime)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            val openIt = PendingIntent.getActivity(c, nid, view, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            Notifs.post(c, nid, NotificationCompat.Builder(c, Notifs.CH_DOWNLOADS)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle(name)
                .setContentText(if (verified) "Saved to $folder · checked" else "Saved to $folder")
                .setContentIntent(openIt)
                .setAutoCancel(true))
            Log.i(TAG, "downloaded $name ($done bytes, verified=$verified)")
        } catch (e: Exception) {
            val stopped = e is CancelledException
            if (!stopped) Log.w(TAG, "download failed: $name", e)
            item?.let { runCatching { cr.delete(it, null, null) } }
            event(id, name, if (stopped) "cancelled" else "failed", done, total) { put("error", if (stopped) "Cancelled" else (e.message ?: "Download failed")) }
            if (stopped) androidx.core.app.NotificationManagerCompat.from(c).cancel(nid)
            else Notifs.post(c, nid, NotificationCompat.Builder(c, Notifs.CH_DOWNLOADS)
                .setSmallIcon(android.R.drawable.stat_notify_error)
                .setContentTitle(name)
                .setContentText("Download failed: ${e.message}")
                .setAutoCancel(true))
        } finally {
            cancelled.remove(id)
            paused.remove(id)
        }
    }

    private const val DOWNLOADS = "Download/DropWave"
    private val FOLDERS = listOf(DOWNLOADS, "Pictures/DropWave", "Movies/DropWave", "Music/DropWave")
    // Go live and the camera save their own recordings in Movies/DropWave: those were not received.
    private val OWN = Regex("^(Live|DropWave) \\d{4}-\\d\\d-\\d\\d \\d\\d-\\d\\d-\\d\\d.*\\.mp4$")

    private fun collection(folder: String): Uri = when (folder.substringBefore('/')) {
        "Pictures" -> MediaStore.Images.Media.EXTERNAL_CONTENT_URI
        "Movies" -> MediaStore.Video.Media.EXTERNAL_CONTENT_URI
        "Music" -> MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
        else -> MediaStore.Downloads.EXTERNAL_CONTENT_URI
    }

    /** The files this app received and saved, newest first (for "Received" on the phone). */
    fun listSaved(c: Context, limit: Int = 300): JSArray {
        val all = ArrayList<JSObject>()
        val cols = arrayOf(MediaStore.MediaColumns._ID, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.SIZE,
            MediaStore.MediaColumns.MIME_TYPE, MediaStore.MediaColumns.DATE_ADDED)
        val sel = "${MediaStore.MediaColumns.RELATIVE_PATH} LIKE ? AND ${MediaStore.MediaColumns.IS_PENDING} = 0"
        for (folder in FOLDERS) runCatching {
            val from = collection(folder)
            var n = 0
            c.contentResolver.query(from, cols, sel, arrayOf("$folder/%"), "${MediaStore.MediaColumns.DATE_ADDED} DESC")?.use { cur ->
                while (cur.moveToNext() && n < limit) {
                    val name = cur.getString(1) ?: ""
                    if (OWN.matches(name)) continue
                    n++
                    all.add(JSObject().put("uri", ContentUris.withAppendedId(from, cur.getLong(0)).toString()).put("name", name).put("folder", folder)
                        .put("size", cur.getLong(2)).put("type", cur.getString(3) ?: "").put("at", cur.getLong(4) * 1000))
                }
            }
        }.onFailure { Log.w(TAG, "listSaved $folder failed", it) }
        val out = JSArray()
        all.sortedByDescending { it.optLong("at") }.take(limit).forEach { out.put(it) }
        return out
    }

    /** Whether this address is one of the files listSaved can name (never any other content address). */
    fun isSaved(c: Context, u: Uri): Boolean {
        if (FOLDERS.none { u.toString().startsWith("${collection(it)}/") }) return false
        return runCatching {
            c.contentResolver.query(u, arrayOf(MediaStore.MediaColumns.RELATIVE_PATH), null, null, null)?.use { cur ->
                cur.moveToFirst() && FOLDERS.any { (cur.getString(0) ?: "").startsWith("$it/") }
            } ?: false
        }.getOrDefault(false)
    }

    private fun pct(done: Long, total: Long) = if (total > 0) (done * 100 / total).toInt() else 0
    private fun size(b: Long): String = when {
        b >= 1 shl 30 -> "%.1f GB".format(b / 1073741824.0)
        b >= 1 shl 20 -> "%.1f MB".format(b / 1048576.0)
        b >= 1 shl 10 -> "${b shr 10} KB"
        else -> "$b B"
    }

    private class CancelledException : Exception("Cancelled")
    private class FatalException(msg: String) : Exception(msg)

    private fun mimeFor(name: String, header: String?): String {
        if (!header.isNullOrEmpty() && !header.startsWith("application/octet-stream")) return header.substringBefore(';').trim()
        val ext = name.substringAfterLast('.', "").lowercase()
        return MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
    }
}
