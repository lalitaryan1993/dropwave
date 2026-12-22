package com.dropwave.app

import android.Manifest
import android.app.PendingIntent
import android.content.ContentResolver
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.os.StatFs
import android.provider.MediaStore
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import java.io.FileInputStream
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

/**
 * Storage rescue: what fills this phone (photos and videos), and freeing it once the PC has a copy.
 * An item can only be deleted after verify(): the PC reads its copy back from its disk, and the
 * SHA-256 of that has to match the original here. Android then asks the user itself before anything goes.
 */
object Rescue {
    private const val PER_GROUP = 300
    private const val BIG_VIDEO = 10L * 1024 * 1024
    private const val OLD_MS = 365L * 24 * 3600 * 1000

    /** Items whose copy on the PC was checked, with what the original looked like then. */
    private val checked = ConcurrentHashMap<String, Stamp>()
    data class Stamp(val size: Long, val modified: Long)

    fun permissions(): Array<String> = PhotoLibrary.permissions() + Manifest.permission.ACCESS_MEDIA_LOCATION

    /** Without this Android blanks out where a photo was taken, and the copy would lose it for good. */
    fun wholeFiles(ctx: Context) = ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_MEDIA_LOCATION) == PackageManager.PERMISSION_GRANTED

    fun space(): JSObject {
        val s = StatFs(Environment.getDataDirectory().path)
        return JSObject().put("total", s.totalBytes).put("free", s.availableBytes)
    }

    /** Each item belongs to one group only, so the sizes add up. */
    fun groupOf(video: Boolean, path: String, name: String, size: Long, date: Long, now: Long): String? = when {
        path.contains("whatsapp", true) || path.contains("telegram", true) -> "chats"
        path.contains("screenshot", true) || path.contains("screen record", true) || path.contains("screenrecord", true) || name.startsWith("Screenshot", true) -> "screens"
        video -> if (size >= BIG_VIDEO) "videos" else null
        now - date > OLD_MS -> "old"
        else -> null
    }

    private class Group { var count = 0; var bytes = 0L; val items = JSArray() }

    /** Biggest first. Only this phone's own storage: clearing an SD card wouldn't help the phone. */
    fun scan(ctx: Context): JSObject {
        val fc = MediaStore.Files.FileColumns.MEDIA_TYPE
        val groups = linkedMapOf("videos" to Group(), "chats" to Group(), "screens" to Group(), "old" to Group())
        val cols = arrayOf(MediaStore.Files.FileColumns._ID, fc, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.SIZE,
            MediaStore.MediaColumns.DATE_TAKEN, MediaStore.MediaColumns.DATE_ADDED, MediaStore.MediaColumns.RELATIVE_PATH, MediaStore.MediaColumns.DURATION)
        val now = System.currentTimeMillis()
        ctx.contentResolver.query(MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), cols, "$fc IN (?, ?)",
            arrayOf("${MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE}", "${MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO}"), "${MediaStore.MediaColumns.SIZE} DESC")?.use { c ->
            while (c.moveToNext()) {
                val size = c.getLong(3)
                if (size <= 0) continue
                val video = c.getInt(1) == MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO
                val name = c.getString(2) ?: ""
                val date = c.getLong(4).takeIf { it > 0 } ?: (c.getLong(5) * 1000)
                val g = groups[groupOf(video, c.getString(6) ?: "", name, size, date, now) ?: continue]!!
                g.count++; g.bytes += size
                if (g.items.length() >= PER_GROUP) continue
                val o = JSObject().put("id", (if (video) "v" else "i") + c.getLong(0)).put("name", name).put("size", size).put("date", date).put("video", video)
                if (video) o.put("dur", c.getLong(7) / 1000.0)
                g.items.put(o)
            }
        }
        val out = JSArray()
        for ((id, g) in groups) out.put(JSObject().put("id", id).put("count", g.count).put("bytes", g.bytes).put("items", g.items))
        return JSObject().put("groups", out).put("space", space()).put("canDelete", Build.VERSION.SDK_INT >= 30).put("asks", asks(ctx))
    }

    /** The untouched original, with its location data. */
    fun open(ctx: Context, id: String): ParcelFileDescriptor? {
        val uri = PhotoLibrary.uriOf(id) ?: return null
        return ctx.contentResolver.openFileDescriptor(MediaStore.setRequireOriginal(uri), "r")
    }

    fun describe(cr: ContentResolver, id: String): JSObject? {
        val uri = PhotoLibrary.uriOf(id) ?: return null
        return cr.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.MIME_TYPE, MediaStore.MediaColumns.DATE_TAKEN, MediaStore.MediaColumns.DATE_MODIFIED), null, null, null)?.use { c ->
            if (!c.moveToFirst()) return null
            JSObject().put("id", id).put("name", c.getString(0) ?: "file").put("type", c.getString(1) ?: "")
                .put("mtime", c.getLong(2).takeIf { it > 0 } ?: (c.getLong(3) * 1000))
        }
    }

    private fun stamp(cr: ContentResolver, uri: Uri): Stamp? =
        cr.query(uri, arrayOf(MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.DATE_MODIFIED), null, null, null)?.use { c ->
            if (c.moveToFirst()) Stamp(c.getLong(0), c.getLong(1)) else null
        }

    /** Reads the original again and compares it with what the PC read back from its own disk. */
    fun verify(ctx: Context, id: String, sha: String): Boolean {
        checked.remove(id)
        val uri = PhotoLibrary.uriOf(id) ?: return false
        if (sha.length != 64) return false
        val before = stamp(ctx.contentResolver, uri) ?: return false
        val md = MessageDigest.getInstance("SHA-256")
        val fd = open(ctx, id) ?: return false
        fd.use { FileInputStream(it.fileDescriptor).use { input ->
            val buf = ByteArray(1 shl 18)
            while (true) { val n = input.read(buf); if (n < 0) break; md.update(buf, 0, n) }
        } }
        val same = md.digest().joinToString("") { "%02x".format(it) }.equals(sha, true)
        if (!same || stamp(ctx.contentResolver, uri) != before) return false
        checked[id] = before
        return true
    }

    /** Of these, the ones that were checked and haven't changed since. */
    fun deletable(ctx: Context, ids: List<String>): List<String> = ids.distinct().filter { id ->
        val was = checked[id] ?: return@filter false
        val uri = PhotoLibrary.uriOf(id) ?: return@filter false
        stamp(ctx.contentResolver, uri) == was
    }

    /**
     * Will Android show its own question before a delete? Not to an app with "All files access" (or
     * media management): there the request is granted by itself, so the page has to ask.
     */
    fun asks(ctx: Context): Boolean = when {
        Build.VERSION.SDK_INT < 30 || Environment.isExternalStorageManager() -> false
        Build.VERSION.SDK_INT >= 31 && MediaStore.canManageMedia(ctx) -> false
        else -> true
    }

    /** Android's own "Allow DropWave to delete…?" question (see [asks]). */
    fun deleteRequest(ctx: Context, ids: List<String>): PendingIntent? =
        if (Build.VERSION.SDK_INT >= 30 && ids.isNotEmpty()) MediaStore.createDeleteRequest(ctx.contentResolver, ids.mapNotNull { PhotoLibrary.uriOf(it) }) else null

    /** Which of these are really gone now. */
    fun gone(ctx: Context, ids: List<String>): List<String> = ids.filter { id ->
        val uri = PhotoLibrary.uriOf(id) ?: return@filter false
        (stamp(ctx.contentResolver, uri) == null).also { if (it) checked.remove(id) }
    }
}
