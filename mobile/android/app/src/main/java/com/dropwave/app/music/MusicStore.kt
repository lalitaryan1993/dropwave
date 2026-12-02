package com.dropwave.app.music

import android.content.Context
import java.io.File

/**
 * DropWave's own music data, kept in the app's private storage (`filesDir/music/`), never in
 * MediaStore: playlists, favourites, recently played, the player's last queue and the equalizer.
 * Other apps can't change it, and it survives restarts and reboots.
 *
 * Each file is written to a temp file first and then renamed, so a crash mid-write never leaves a
 * half-written playlist behind.
 */
object MusicStore {
    /** The files the page may read and write. Anything else is refused. */
    val PAGE_FILES = setOf("playlists", "favourites")

    private fun dir(ctx: Context) = File(ctx.filesDir, "music").apply { mkdirs() }

    @Synchronized
    fun read(ctx: Context, name: String): String? {
        val f = File(dir(ctx), "$name.json")
        return try { if (f.exists()) f.readText() else null } catch (_: Throwable) { null }
    }

    @Synchronized
    fun write(ctx: Context, name: String, json: String) {
        val d = dir(ctx)
        val tmp = File(d, "$name.json.tmp")
        tmp.writeText(json)
        val dest = File(d, "$name.json")
        if (!tmp.renameTo(dest)) {
            dest.delete()
            tmp.renameTo(dest)
        }
    }
}
