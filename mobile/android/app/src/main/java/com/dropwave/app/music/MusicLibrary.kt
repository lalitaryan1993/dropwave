package com.dropwave.app.music

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Size
import androidx.core.content.ContextCompat
import java.io.File
import java.io.FileOutputStream

/** One song, in the shape the page expects. Kept deliberately small: the page derives albums, artists and folders. */
data class Track(
    val id: Long,
    val title: String,
    val artist: String,
    val album: String,
    val albumId: Long,
    val durationMs: Long,
    val addedAt: Long,
    val path: String,
    val mime: String,
    val size: Long,
    val year: Int,
    val trackNo: Int,
)

/**
 * Reads the phone's music library through MediaStore. No network, no cloud: everything comes from
 * the files already on this phone, and the page never sends it anywhere.
 */
object MusicLibrary {
    /** Android 13 replaced "all files" with per-type access; the app only ever needs audio. */
    val permission: String =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) Manifest.permission.READ_MEDIA_AUDIO
        else Manifest.permission.READ_EXTERNAL_STORAGE

    fun hasPermission(ctx: Context): Boolean =
        ContextCompat.checkSelfPermission(ctx, permission) == PackageManager.PERMISSION_GRANTED

    private val columns = arrayOf(
        MediaStore.Audio.Media._ID,
        MediaStore.Audio.Media.TITLE,
        MediaStore.Audio.Media.ARTIST,
        MediaStore.Audio.Media.ALBUM,
        MediaStore.Audio.Media.ALBUM_ID,
        MediaStore.Audio.Media.DURATION,
        MediaStore.Audio.Media.DATE_ADDED,
        MediaStore.Audio.Media.DATA,
        MediaStore.Audio.Media.MIME_TYPE,
        MediaStore.Audio.Media.SIZE,
        MediaStore.Audio.Media.YEAR,
        MediaStore.Audio.Media.TRACK,
    )

    /** Every playable music file on the phone, newest added first is decided by the page. */
    fun tracks(ctx: Context): List<Track> {
        val out = ArrayList<Track>(1024)
        val selection = "${MediaStore.Audio.Media.IS_MUSIC} != 0"
        ctx.contentResolver.query(
            MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
            columns,
            selection,
            null,
            "${MediaStore.Audio.Media.TITLE} COLLATE NOCASE ASC",
        )?.use { c ->
            val idCol = c.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
            val titleCol = c.getColumnIndexOrThrow(MediaStore.Audio.Media.TITLE)
            val artistCol = c.getColumnIndexOrThrow(MediaStore.Audio.Media.ARTIST)
            val albumCol = c.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM)
            val albumIdCol = c.getColumnIndexOrThrow(MediaStore.Audio.Media.ALBUM_ID)
            val durCol = c.getColumnIndexOrThrow(MediaStore.Audio.Media.DURATION)
            val addedCol = c.getColumnIndexOrThrow(MediaStore.Audio.Media.DATE_ADDED)
            val pathCol = c.getColumnIndexOrThrow(MediaStore.Audio.Media.DATA)
            val mimeCol = c.getColumnIndexOrThrow(MediaStore.Audio.Media.MIME_TYPE)
            val sizeCol = c.getColumnIndexOrThrow(MediaStore.Audio.Media.SIZE)
            val yearCol = c.getColumnIndexOrThrow(MediaStore.Audio.Media.YEAR)
            val trackCol = c.getColumnIndexOrThrow(MediaStore.Audio.Media.TRACK)
            while (c.moveToNext()) {
                val mime = c.getString(mimeCol) ?: ""
                val path = c.getString(pathCol) ?: ""
                if (mime.isNotEmpty() && !mime.startsWith("audio/")) continue
                if (path.isEmpty()) continue
                out.add(
                    Track(
                        id = c.getLong(idCol),
                        title = c.getString(titleCol)?.trim().orEmpty().ifEmpty { "Unknown" },
                        artist = cleanArtist(c.getString(artistCol)),
                        album = c.getString(albumCol)?.trim().orEmpty().ifEmpty { "Unknown album" },
                        albumId = c.getLong(albumIdCol),
                        durationMs = c.getLong(durCol),
                        addedAt = c.getLong(addedCol) * 1000L,
                        path = path,
                        mime = mime,
                        size = c.getLong(sizeCol),
                        year = c.getInt(yearCol),
                        trackNo = c.getInt(trackCol),
                    )
                )
            }
        }
        cache = out.associateBy { it.id }
        return out
    }

    /** The last full read, by id: the player looks songs up here instead of querying again. */
    @Volatile private var cache: Map<Long, Track>? = null

    /**
     * Songs for these ids, in the same order. Ids that are no longer on the phone (deleted, SD card
     * out) are dropped, so the player never queues a file it can't open.
     */
    fun byIds(ctx: Context, ids: List<Long>): List<Track> {
        var map = cache
        if (map == null || ids.any { it !in map!! }) map = tracks(ctx).associateBy { it.id }
        return ids.mapNotNull { map[it] }
    }

    /** MediaStore writes "<unknown>" for files with no artist tag; the page shows a friendlier label. */
    private fun cleanArtist(raw: String?): String {
        val a = raw?.trim().orEmpty()
        return if (a.isEmpty() || a.equals("<unknown>", true)) "Unknown artist" else a
    }

    /**
     * Album art as a file in the app cache (the WebView can display files, not content:// URIs).
     * Cached per album id, so a long list decodes each cover once.
     */
    fun albumArt(ctx: Context, albumId: Long): String? {
        if (albumId <= 0) return null
        val dir = File(ctx.cacheDir, "music-art").apply { mkdirs() }
        val file = File(dir, "album-$albumId.jpg")
        if (file.exists() && file.length() > 0) return file.absolutePath
        return try {
            val uri: Uri = ContentUris.withAppendedId(
                Uri.parse("content://media/external/audio/albumart"),
                albumId,
            )
            val bmp: Bitmap = ctx.contentResolver.loadThumbnail(uri, Size(512, 512), null)
            FileOutputStream(file).use { out -> bmp.compress(Bitmap.CompressFormat.JPEG, 88, out) }
            bmp.recycle()
            file.absolutePath
        } catch (_: Throwable) {
            null // no cover, a bad tag or an OEM quirk: the page shows initials instead
        }
    }
}
