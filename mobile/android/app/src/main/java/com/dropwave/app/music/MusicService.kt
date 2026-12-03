package com.dropwave.app.music

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioManager
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.util.Log
import androidx.annotation.OptIn
import androidx.core.content.ContextCompat
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.BitmapLoader
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import com.dropwave.app.MainActivity
import com.dropwave.app.R
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

/**
 * DropWave's music player: one ExoPlayer inside a Media3 MediaSessionService. Media3 gives the
 * media notification, lock-screen and Bluetooth/headset buttons, and audio focus (a call pauses the
 * music and it resumes afterwards). Unplugging headphones pauses it.
 *
 * The queue is always a plain list. "Shuffle" reorders that list (and remembers the original order
 * to put it back), so what the page shows as "Up next" is exactly what plays next.
 *
 * Everything here runs on the main thread; the page talks to it through [MusicPlugin].
 */
@OptIn(UnstableApi::class)
class MusicService : MediaSessionService() {
    lateinit var player: ExoPlayer; private set
    private var session: MediaSession? = null
    lateinit var eq: EqualizerFx; private set
    private val main = Handler(Looper.getMainLooper())

    /** Where the queue came from: { type: library|playlist|album|artist|folder|favourites|recent, id, name }. */
    var from: JSONObject? = null; private set
    /** The queue's order before shuffle, to restore it; null when shuffle is off. */
    private var original: MutableList<Long>? = null
    /** Bumped whenever the queue's content or order changes: the page refetches it then. */
    private var queueVersion = 0
    var sleepAt = 0L; private set
    var sleepEnd = false; private set
    private var notice: JSObject? = null
    private var errorsInARow = 0

    override fun onCreate() {
        super.onCreate()
        eq = EqualizerFx(this)
        player = ExoPlayer.Builder(this)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(), true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_LOCAL)
            .build()
        try {
            val id = getSystemService(AudioManager::class.java).generateAudioSessionId()
            if (id > 0) { player.audioSessionId = id; eq.attach(id) }
        } catch (e: Throwable) { Log.w(TAG, "audio session: ${e.message}") }
        player.addListener(listener)

        val open = Intent(this, MainActivity::class.java).putExtra("open", "music")
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
        val pi = PendingIntent.getActivity(this, 4711, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        session = MediaSession.Builder(this, player)
            .setId("dropwave-music")
            .setSessionActivity(pi)
            .setBitmapLoader(ArtLoader(this))
            .build()
        setMediaNotificationProvider(
            DefaultMediaNotificationProvider.Builder(this).setChannelName(R.string.music_channel).build()
                .apply { setSmallIcon(R.drawable.ic_stat_dropwave) },
        )
        ContextCompat.registerReceiver(this, noisy, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED)
        instance = this
        restore()
        main.postDelayed(autosave, 20_000)
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = session

    /** Swiped away from recents: keep playing music, but don't linger when nothing plays. */
    override fun onTaskRemoved(rootIntent: Intent?) {
        if (!player.playWhenReady || player.mediaItemCount == 0) {
            savePlayer()
            stopSelf()
        }
    }

    override fun onDestroy() {
        savePlayer()
        instance = null
        main.removeCallbacksAndMessages(null)
        runCatching { unregisterReceiver(noisy) }
        session?.release(); session = null
        player.removeListener(listener)
        player.release()
        eq.release()
        changed()
        super.onDestroy()
    }

    // ---------------------------------------------------------------- state for the page

    fun snapshot(withQueue: Boolean): JSObject {
        val p = player
        val o = JSObject()
            .put("ready", true)
            .put("count", p.mediaItemCount)
            .put("index", p.currentMediaItemIndex)
            .put("playing", p.isPlaying || (p.playWhenReady && p.playbackState == Player.STATE_BUFFERING))
            .put("buffering", p.playbackState == Player.STATE_BUFFERING)
            .put("pos", p.currentPosition.coerceAtLeast(0))
            .put("at", System.currentTimeMillis())
            .put("shuffle", original != null)
            .put("repeat", when (p.repeatMode) { Player.REPEAT_MODE_ONE -> "one"; Player.REPEAT_MODE_ALL -> "all"; else -> "off" })
            .put("qv", queueVersion)
            .put("sleepAt", sleepAt)
            .put("sleepEnd", sleepEnd)
            .put("eq", eq.supported)
        val item = p.currentMediaItem
        if (item != null) {
            val t = trackJson(item)
            val d = p.duration
            o.put("dur", if (d != C.TIME_UNSET && d > 0) d else t.optLong("durationMs"))
            o.put("track", t)
        }
        from?.let { o.put("from", JSObject(it.toString())) }
        notice?.let { o.put("notice", it) }
        if (withQueue) o.put("ids", JSArray().also { a -> ids().forEach { a.put(it) } })
        return o
    }

    private fun trackJson(item: MediaItem): JSObject {
        val m = item.mediaMetadata
        return JSObject()
            .put("id", item.mediaId.toLongOrNull() ?: 0L)
            .put("title", m.title?.toString() ?: "")
            .put("artist", m.artist?.toString() ?: "")
            .put("album", m.albumTitle?.toString() ?: "")
            .put("albumId", m.extras?.getLong("albumId") ?: 0L)
            .put("durationMs", m.extras?.getLong("dur") ?: 0L)
    }

    private fun ids(): List<Long> = (0 until player.mediaItemCount).map { player.getMediaItemAt(it).mediaId.toLongOrNull() ?: 0L }

    private fun changed() { main.removeCallbacks(push); main.postDelayed(push, 60) }
    private val push = Runnable { listeners.forEach { runCatching { it() } } }

    private fun notice(kind: String, title: String) {
        notice = JSObject().put("kind", kind).put("title", title).put("at", System.currentTimeMillis())
        noticeListeners.forEach { runCatching { it(notice!!) } }
        changed()
    }

    // ---------------------------------------------------------------- commands from the page

    /** Replace the queue and play. [shuffle] plays the list in random order, starting at [start] if given. */
    fun playList(tracks: List<Track>, start: Int, shuffle: Boolean, source: JSONObject?) {
        if (tracks.isEmpty()) return
        var list = tracks
        var index = start.coerceIn(0, tracks.size - 1)
        original = null
        if (shuffle) {
            original = tracks.map { it.id }.toMutableList()
            val first = if (start >= 0) tracks[index] else tracks.random()
            list = listOf(first) + (tracks - first).shuffled()
            index = 0
        }
        from = source
        notice = null
        errorsInARow = 0
        player.setMediaItems(list.map { item(it) }, index, 0)
        player.prepare()
        player.play()
        queueVersion++
        savePlayer()
        changed()
    }

    fun control(action: String, value: Double) {
        when (action) {
            "toggle" -> if (player.isPlaying || player.playWhenReady && player.playbackState == Player.STATE_BUFFERING) player.pause() else resume()
            "play" -> resume()
            "pause" -> player.pause()
            "next" -> if (player.hasNextMediaItem()) player.seekToNextMediaItem() else if (player.repeatMode == Player.REPEAT_MODE_ALL) player.seekTo(0, 0)
            "prev" -> player.seekToPrevious()
            "seek" -> player.seekTo(value.toLong().coerceAtLeast(0))
            "jump" -> { val i = value.toInt(); if (i in 0 until player.mediaItemCount) { player.seekTo(i, 0); resume() } }
            "repeat" -> player.repeatMode = when (value.toInt()) { 1 -> Player.REPEAT_MODE_ALL; 2 -> Player.REPEAT_MODE_ONE; else -> Player.REPEAT_MODE_OFF }
            "shuffle" -> setShuffle(value > 0)
        }
        changed()
    }

    private fun resume() {
        notice = null
        if (player.playbackState == Player.STATE_IDLE) player.prepare()
        if (player.playbackState == Player.STATE_ENDED) player.seekTo(0, 0)
        player.play()
    }

    private fun setShuffle(on: Boolean) {
        val n = player.mediaItemCount
        if (n == 0) return
        val cur = player.currentMediaItemIndex
        val snapshot = (0 until n).map { player.getMediaItemAt(it) }
        if (on && original == null) {
            original = ids().toMutableList()
            val rest = (0 until n).filter { it != cur }.shuffled()
            keepOnly(cur, n)
            player.addMediaItems(1, rest.map { snapshot[it] })
        } else if (!on && original != null) {
            val orig = original!!
            original = null
            val used = BooleanArray(n)
            val order = ArrayList<Int>(n)
            for (id in orig) {
                val i = (0 until n).firstOrNull { !used[it] && snapshot[it].mediaId == id.toString() } ?: continue
                used[i] = true; order += i
            }
            for (i in 0 until n) if (!used[i]) order += i // songs added after shuffle went on
            val at = order.indexOf(cur)
            keepOnly(cur, n)
            player.addMediaItems(0, order.subList(0, at).map { snapshot[it] })
            player.addMediaItems(order.subList(at + 1, order.size).map { snapshot[it] })
        }
        queueVersion++
        savePlayer()
    }

    /** Drop everything but the playing song, without interrupting it. */
    private fun keepOnly(cur: Int, n: Int) {
        if (cur + 1 < n) player.removeMediaItems(cur + 1, n)
        if (cur > 0) player.removeMediaItems(0, cur)
    }

    fun queueAdd(tracks: List<Track>, next: Boolean) {
        if (tracks.isEmpty()) return
        val items = tracks.map { item(it) }
        if (player.mediaItemCount == 0) {
            playList(tracks, 0, false, null)
            return
        }
        if (next) player.addMediaItems(player.currentMediaItemIndex + 1, items) else player.addMediaItems(items)
        original?.addAll(tracks.map { it.id })
        queueVersion++
        savePlayer()
        changed()
    }

    fun queueMove(fromIndex: Int, toIndex: Int) {
        val n = player.mediaItemCount
        if (fromIndex !in 0 until n || toIndex !in 0 until n || fromIndex == toIndex) return
        player.moveMediaItem(fromIndex, toIndex)
        queueVersion++
        savePlayer()
        changed()
    }

    fun queueRemove(index: Int) {
        if (index !in 0 until player.mediaItemCount) return
        val id = player.getMediaItemAt(index).mediaId.toLongOrNull()
        player.removeMediaItem(index)
        if (id != null) original?.remove(id)
        queueVersion++
        savePlayer()
        changed()
    }

    // ---------------------------------------------------------------- sleep timer

    /** [minutes] > 0 counts down and fades out over the last 20 s; [endOfTrack] stops after this song; neither cancels. */
    fun sleep(minutes: Int, endOfTrack: Boolean) {
        main.removeCallbacks(sleepTick)
        player.volume = 1f
        player.pauseAtEndOfMediaItems = false
        sleepAt = 0L
        sleepEnd = false
        if (endOfTrack) {
            sleepEnd = true
            player.pauseAtEndOfMediaItems = true
        } else if (minutes > 0) {
            sleepAt = System.currentTimeMillis() + minutes * 60_000L
            main.post(sleepTick)
        }
        changed()
    }

    private val sleepTick = object : Runnable {
        override fun run() {
            if (sleepAt == 0L) return
            val left = sleepAt - System.currentTimeMillis()
            if (left <= 0) {
                player.pause()
                player.volume = 1f
                sleepAt = 0L
                notice("sleep", "")
                return
            }
            player.volume = if (left < FADE_MS) (left.toFloat() / FADE_MS).coerceIn(0.02f, 1f) else 1f
            main.postDelayed(this, if (left < FADE_MS + 1500) 200L else 1000L)
        }
    }

    // ---------------------------------------------------------------- player events

    private val listener = object : Player.Listener {
        override fun onEvents(p: Player, events: Player.Events) {
            if (events.contains(Player.EVENT_TIMELINE_CHANGED)) queueVersion++
            changed()
        }

        override fun onMediaItemTransition(item: MediaItem?, reason: Int) {
            if (item != null && player.playWhenReady) recordRecent(item)
            if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO) errorsInARow = 0
            savePlayer()
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            if (isPlaying) player.currentMediaItem?.let { recordRecent(it) } else savePlayer()
        }

        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM && sleepEnd) {
                sleepEnd = false
                player.pauseAtEndOfMediaItems = false
                notice("sleep", "")
            }
        }

        /** A song that was deleted, or is on a removed SD card: tell the page, drop it, play on. */
        override fun onPlayerError(error: PlaybackException) {
            val idx = player.currentMediaItemIndex
            val item = player.currentMediaItem
            val title = item?.mediaMetadata?.title?.toString() ?: ""
            Log.w(TAG, "can't play '$title': ${error.errorCodeName}")
            notice("missing", title)
            errorsInARow++
            if (item == null || errorsInARow > 8) { player.stop(); return }
            val wasPlaying = player.playWhenReady
            queueRemove(idx)
            if (player.mediaItemCount > 0) {
                player.prepare()
                if (wasPlaying) player.play()
            }
        }
    }

    private val noisy = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) {
            // ExoPlayer pauses on its own; the page explains why the music stopped.
            if (player.isPlaying) notice("noisy", player.currentMediaItem?.mediaMetadata?.title?.toString() ?: "")
        }
    }

    // ---------------------------------------------------------------- recently played

    private fun recordRecent(item: MediaItem) {
        val id = item.mediaId.toLongOrNull() ?: return
        val now = System.currentTimeMillis()
        val old = MusicStore.read(this, "recent")?.let { runCatching { JSONObject(it).optJSONArray("items") }.getOrNull() } ?: JSONArray()
        if (old.length() > 0 && old.optJSONObject(0)?.optLong("id") == id) return
        val out = JSONArray().put(JSONObject().put("id", id).put("at", now))
        for (i in 0 until old.length()) {
            val o = old.optJSONObject(i) ?: continue
            if (o.optLong("id") != id && out.length() < RECENT_MAX) out.put(o)
        }
        MusicStore.write(this, "recent", JSONObject().put("items", out).toString())
        recentListeners.forEach { runCatching { it() } }
    }

    // ---------------------------------------------------------------- persistence

    private val autosave = object : Runnable {
        override fun run() {
            if (player.isPlaying) savePlayer()
            main.postDelayed(this, 20_000)
        }
    }

    private fun savePlayer() {
        if (!::player.isInitialized) return
        try {
            val o = JSONObject()
                .put("ids", JSONArray(ids()))
                .put("index", player.currentMediaItemIndex)
                .put("pos", player.currentPosition.coerceAtLeast(0))
                .put("repeat", player.repeatMode)
            from?.let { o.put("from", it) }
            original?.let { o.put("original", JSONArray(it)) }
            player.currentMediaItem?.let { o.put("track", trackJson(it)) }
            MusicStore.write(this, "player", o.toString())
        } catch (e: Throwable) { Log.w(TAG, "save: ${e.message}") }
    }

    /** The last queue, paused where it stopped, so the mini player can resume after a restart. */
    private fun restore() {
        val saved = MusicStore.read(this, "player")?.let { runCatching { JSONObject(it) }.getOrNull() } ?: return
        if (!MusicLibrary.hasPermission(this)) return
        val a = saved.optJSONArray("ids") ?: return
        val ids = (0 until a.length()).map { a.optLong(it) }
        if (ids.isEmpty()) return
        val savedIndex = saved.optInt("index")
        val savedId = ids.getOrNull(savedIndex)
        Executors.newSingleThreadExecutor().execute {
            val tracks = try { MusicLibrary.byIds(this, ids) } catch (_: Throwable) { emptyList() }
            main.post {
                if (instance !== this || player.mediaItemCount > 0 || tracks.isEmpty()) return@post
                val index = tracks.indexOfFirst { it.id == savedId }
                player.repeatMode = saved.optInt("repeat", Player.REPEAT_MODE_OFF)
                from = saved.optJSONObject("from")
                original = saved.optJSONArray("original")?.let { o -> (0 until o.length()).map { o.optLong(it) }.toMutableList() }
                player.setMediaItems(tracks.map { item(it) }, index.coerceAtLeast(0), if (index >= 0) saved.optLong("pos") else 0)
                player.prepare()
                queueVersion++
                changed()
            }
        }
    }

    companion object {
        private const val TAG = "DropWaveMusic"
        private const val FADE_MS = 20_000L
        private const val RECENT_MAX = 60

        @Volatile var instance: MusicService? = null
            private set
        val listeners = mutableSetOf<() -> Unit>()
        val noticeListeners = mutableSetOf<(JSObject) -> Unit>()
        val recentListeners = mutableSetOf<() -> Unit>()

        fun item(t: Track): MediaItem = MediaItem.Builder()
            .setMediaId(t.id.toString())
            .setUri(ContentUris.withAppendedId(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, t.id))
            .setMediaMetadata(
                MediaMetadata.Builder()
                    .setTitle(t.title)
                    .setArtist(t.artist)
                    .setAlbumTitle(t.album)
                    .setArtworkUri(if (t.albumId > 0) Uri.parse("dwart://album/${t.albumId}") else null)
                    .setExtras(Bundle().apply { putLong("albumId", t.albumId); putLong("dur", t.durationMs) })
                    .build(),
            )
            .build()
    }

    /** Covers for the notification and lock screen, from the same cache the page uses. */
    private class ArtLoader(private val ctx: Context) : BitmapLoader {
        private val exec = MoreExecutors.listeningDecorator(Executors.newSingleThreadExecutor())
        override fun supportsMimeType(mimeType: String) = true
        override fun decodeBitmap(data: ByteArray): ListenableFuture<Bitmap> = exec.submit<Bitmap> {
            BitmapFactory.decodeByteArray(data, 0, data.size) ?: throw IllegalArgumentException("not an image")
        }
        override fun loadBitmap(uri: Uri): ListenableFuture<Bitmap> = exec.submit<Bitmap> {
            val albumId = if (uri.scheme == "dwart") uri.lastPathSegment?.toLongOrNull() ?: 0L else 0L
            val path = MusicLibrary.albumArt(ctx, albumId) ?: throw IllegalStateException("no cover")
            BitmapFactory.decodeFile(File(path).absolutePath) ?: throw IllegalStateException("no cover")
        }
    }
}
