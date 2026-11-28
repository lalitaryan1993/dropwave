package com.dropwave.app

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.mediarouter.media.MediaRouteSelector
import androidx.mediarouter.media.MediaRouter
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.google.android.gms.cast.CastMediaControlIntent
import com.google.android.gms.cast.MediaInfo
import com.google.android.gms.cast.MediaLoadRequestData
import com.google.android.gms.cast.MediaMetadata
import com.google.android.gms.cast.MediaSeekOptions
import com.google.android.gms.cast.MediaStatus
import com.google.android.gms.cast.framework.CastContext
import com.google.android.gms.cast.framework.CastOptions
import com.google.android.gms.cast.framework.CastSession
import com.google.android.gms.cast.framework.OptionsProvider
import com.google.android.gms.cast.framework.SessionManagerListener
import com.google.android.gms.cast.framework.SessionProvider
import com.google.android.gms.cast.framework.media.RemoteMediaClient

/** Cast settings: Google's built-in media receiver on the TV, so no TV app is needed. */
class DwCastOptions : OptionsProvider {
    override fun getCastOptions(context: Context): CastOptions =
        CastOptions.Builder().setReceiverApplicationId(CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID).setResumeSavedSession(false).build()
    override fun getAdditionalSessionProviders(context: Context): List<SessionProvider>? = null
}

/**
 * "Show on TV": finds TVs with Chromecast built-in (most Android TV / Google TV, Chromecast,
 * Mi TV Stick…), connects, and plays photos and videos served by [CastServer]. Everything runs on
 * the main thread, as the Cast SDK requires. Events go to the page as "cast".
 */
object Cast {
    private val main = Handler(Looper.getMainLooper())
    private var router: MediaRouter? = null
    private val selector by lazy {
        MediaRouteSelector.Builder().addControlCategory(CastMediaControlIntent.categoryForCast(CastMediaControlIntent.DEFAULT_MEDIA_RECEIVER_APPLICATION_ID)).build()
    }
    private var listening = false
    private var current = 0

    private fun emit(o: JSObject) = DropWavePlugin.emitOnly("cast", o)

    private val routeCb = object : MediaRouter.Callback() {
        override fun onRouteAdded(r: MediaRouter, route: MediaRouter.RouteInfo) = emitRoutes()
        override fun onRouteRemoved(r: MediaRouter, route: MediaRouter.RouteInfo) = emitRoutes()
        override fun onRouteChanged(r: MediaRouter, route: MediaRouter.RouteInfo) = emitRoutes()
    }

    private val mediaCb = object : RemoteMediaClient.Callback() {
        override fun onStatusUpdated() = emitStatus()
    }

    private val sessionCb = object : SessionManagerListener<CastSession> {
        override fun onSessionStarted(s: CastSession, id: String) { s.remoteMediaClient?.registerCallback(mediaCb); emit(JSObject().put("type", "session").put("on", true).put("tv", s.castDevice?.friendlyName)) }
        override fun onSessionResumed(s: CastSession, wasSuspended: Boolean) { s.remoteMediaClient?.registerCallback(mediaCb); emit(JSObject().put("type", "session").put("on", true).put("tv", s.castDevice?.friendlyName)) }
        override fun onSessionEnded(s: CastSession, error: Int) = emit(JSObject().put("type", "session").put("on", false))
        override fun onSessionStartFailed(s: CastSession, error: Int) = emit(JSObject().put("type", "session").put("on", false).put("error", "Couldn’t connect to the TV"))
        override fun onSessionSuspended(s: CastSession, reason: Int) = emit(JSObject().put("type", "session").put("on", false).put("suspended", true))
        override fun onSessionStarting(s: CastSession) = emit(JSObject().put("type", "session").put("starting", true))
        override fun onSessionEnding(s: CastSession) {}
        override fun onSessionResuming(s: CastSession, id: String) {}
        override fun onSessionResumeFailed(s: CastSession, error: Int) {}
    }

    private fun session(ctx: Context): CastSession? = CastContext.getSharedInstance(ctx).sessionManager.currentCastSession
    private fun client(ctx: Context): RemoteMediaClient? = session(ctx)?.remoteMediaClient

    private var appCtx: Context? = null

    /** Starts looking for TVs; the list comes as {type:'routes'} events. */
    fun find(ctx: Context, done: (JSObject) -> Unit) = main.post {
        try {
            appCtx = ctx.applicationContext
            val cc = CastContext.getSharedInstance(ctx.applicationContext)
            if (!listening) {
                cc.sessionManager.addSessionManagerListener(sessionCb, CastSession::class.java)
                router = MediaRouter.getInstance(ctx.applicationContext)
                router?.addCallback(selector, routeCb, MediaRouter.CALLBACK_FLAG_PERFORM_ACTIVE_SCAN)
                listening = true
            }
            session(ctx)?.remoteMediaClient?.registerCallback(mediaCb)
            done(JSObject().put("ok", true).put("routes", routes()).put("tv", session(ctx)?.castDevice?.friendlyName))
        } catch (e: Exception) {
            done(JSObject().put("ok", false).put("error", "Google Play services can’t cast on this phone"))
        }
    }

    fun stopFind() = main.post { if (listening) { router?.removeCallback(routeCb); listening = false } }

    private fun routes(): JSArray {
        val a = JSArray()
        val r = router ?: return a
        for (route in r.routes) {
            if (route.isDefaultOrBluetooth || !route.matchesSelector(selector) || !route.isEnabled) continue
            a.put(JSObject().put("id", route.id).put("name", route.name).put("desc", route.description ?: "").put("selected", route.isSelected))
        }
        return a
    }

    private fun emitRoutes() = emit(JSObject().put("type", "routes").put("routes", routes()))

    fun connect(id: String, done: (Boolean) -> Unit) = main.post {
        val r = router; val route = r?.routes?.firstOrNull { it.id == id }
        if (r == null || route == null) return@post done(false)
        r.selectRoute(route)
        done(true)
    }

    fun disconnect(ctx: Context) = main.post { runCatching { CastContext.getSharedInstance(ctx.applicationContext).sessionManager.endCurrentSession(true) } }

    /** Shows one photo or video on the TV. */
    fun show(ctx: Context, id: Int, done: (String?) -> Unit) {
        val it = CastServer.get(id) ?: return done("That file is gone")
        val url = CastServer.url(ctx, id) ?: return done("Connect the phone to the TV’s Wi-Fi")
        main.post {
            val c = client(ctx) ?: return@post done("Pick a TV first")
            current = id
            val meta = MediaMetadata(if (it.photo) MediaMetadata.MEDIA_TYPE_PHOTO else MediaMetadata.MEDIA_TYPE_MOVIE).apply { putString(MediaMetadata.KEY_TITLE, it.name) }
            val info = MediaInfo.Builder(url).setContentType(CastServer.mimeFor(it))
                .setStreamType(MediaInfo.STREAM_TYPE_BUFFERED).setMetadata(meta).build()
            c.load(MediaLoadRequestData.Builder().setMediaInfo(info).setAutoplay(true).build())
                .setResultCallback { r -> done(if (r.status.isSuccess) null else "The TV couldn’t open ${it.name}") }
        }
    }

    fun control(ctx: Context, action: String, value: Double) = main.post {
        val c = client(ctx) ?: return@post
        when (action) {
            "play" -> c.play()
            "pause" -> c.pause()
            "toggle" -> c.togglePlayback()
            "seek" -> c.seek(MediaSeekOptions.Builder().setPosition((value * 1000).toLong()).build())
            "stop" -> c.stop()
            "volume" -> runCatching { session(ctx)?.volume = value.coerceIn(0.0, 1.0) }
        }
    }

    private fun emitStatus() {
        val ctx = appCtx ?: return
        val c = client(ctx) ?: return
        val st = c.mediaStatus
        val state = when (st?.playerState) {
            MediaStatus.PLAYER_STATE_PLAYING -> "playing"
            MediaStatus.PLAYER_STATE_PAUSED -> "paused"
            MediaStatus.PLAYER_STATE_BUFFERING, MediaStatus.PLAYER_STATE_LOADING -> "loading"
            else -> "idle"
        }
        val ended = st?.playerState == MediaStatus.PLAYER_STATE_IDLE && st.idleReason == MediaStatus.IDLE_REASON_FINISHED
        emit(JSObject().put("type", "status").put("state", state).put("ended", ended).put("id", current)
            .put("pos", c.approximateStreamPosition / 1000.0).put("dur", c.streamDuration / 1000.0)
            .put("error", st?.idleReason == MediaStatus.IDLE_REASON_ERROR))
    }

    fun status(ctx: Context) = main.post { emitStatus() }
}
