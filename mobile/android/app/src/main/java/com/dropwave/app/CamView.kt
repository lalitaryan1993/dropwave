package com.dropwave.app

import android.content.Context
import android.graphics.SurfaceTexture
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLExt
import android.opengl.GLES11Ext
import android.opengl.GLES20
import android.os.Handler
import android.os.HandlerThread
import android.util.Log
import android.view.Surface
import org.tensorflow.lite.Interpreter
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/** What the home camera looks at: zoom 1 = the whole room, x and y = the middle of the view (0..1, as seen upright). */
data class CamAim(val z: Float = 1f, val x: Float = .5f, val y: Float = .5f)
/** Somebody in the picture (0..1, as seen upright). */
data class CamBox(val l: Float, val t: Float, val r: Float, val b: Float, val score: Float = 1f)

/** Where to look. Only sums, so that they can be tested. */
object Framing {
    const val MAX = 8f
    /** Never past the edge of the picture. */
    fun fit(a: CamAim): CamAim {
        val z = if (a.z.isFinite()) a.z.coerceIn(1f, MAX) else 1f; val h = .5f / z
        fun c(v: Float) = if (v.isFinite()) v.coerceIn(h, 1 - h) else .5f
        return CamAim(z, c(a.x), c(a.y))
    }
    /** A point of the upright picture, on the sensor (which lies turned by [turn]). */
    fun sensor(x: Float, y: Float, turn: Int): Pair<Float, Float> = when (turn) { 90 -> y to 1 - x; 180 -> 1 - x to 1 - y; 270 -> 1 - y to x; else -> x to y }

    /** The view that shows everybody well. Stays where it is while they are well inside, so that the picture is calm. */
    fun follow(now: CamAim, people: List<CamBox>): CamAim {
        if (people.isEmpty()) return now
        val l = people.minOf { it.l }; val t = people.minOf { it.t }; val r = people.maxOf { it.r }; val b = people.maxOf { it.b }
        val z = min(.62f / max(b - t, .05f), .5f / max(r - l, .05f)).coerceIn(1f, 4f)
        val want = fit(CamAim(z, (l + r) / 2, (t + b) / 2 - (b - t) * .04f))
        val half = .5f / now.z
        val inside = l > now.x - half * .92f && r < now.x + half * .92f && t > now.y - half * .96f && b < now.y + half * .96f
        val near = abs(want.x - now.x) < half * .3f && abs(want.y - now.y) < half * .3f && want.z / now.z in .75f..1.35f
        return if (inside && near) now else want
    }
    /** One step on the way, [dt] seconds long; [tau] is how slow. Zoom moves by ratio, as the eye sees it. */
    fun step(from: CamAim, to: CamAim, dt: Float, tau: Float): CamAim {
        val k = 1 - exp(-dt / tau)
        if (abs(from.z - to.z) < .004f && abs(from.x - to.x) < .0008f && abs(from.y - to.y) < .0008f) return to
        return fit(CamAim(from.z * (to.z / from.z).pow(k), from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k))
    }
}

/** Finds people in a small picture, on this phone alone (EfficientDet-Lite0, Apache 2.0). */
class PersonFinder(c: Context) {
    companion object { const val SIDE = 320 }
    private val net = c.assets.openFd("models/person.tflite").use { fd ->
        val map = fd.createInputStream().channel.map(java.nio.channels.FileChannel.MapMode.READ_ONLY, fd.startOffset, fd.declaredLength)
        Interpreter(map, Interpreter.Options().setNumThreads(2))
    }
    private val input = ByteBuffer.allocateDirect(SIDE * SIDE * 3).order(ByteOrder.nativeOrder())
    private val boxes = Array(1) { Array(25) { FloatArray(4) } }; private val kinds = Array(1) { FloatArray(25) }; private val scores = Array(1) { FloatArray(25) }; private val count = FloatArray(1)

    /** [rgba] is SIDE × SIDE; the picture fills its [w] × [h] upper left part (0..1). */
    fun find(rgba: ByteArray, w: Float, h: Float, least: Float): List<CamBox> {
        input.rewind()
        var i = 0; while (i < rgba.size) { input.put(rgba[i]); input.put(rgba[i + 1]); input.put(rgba[i + 2]); i += 4 }
        input.rewind()
        net.runForMultipleInputsOutputs(arrayOf(input), mapOf(0 to boxes, 1 to kinds, 2 to scores, 3 to count))
        return (0 until min(25, count[0].toInt())).filter { kinds[0][it].toInt() == 0 && scores[0][it] >= least }.map { n ->
            val b = boxes[0][n]; CamBox((b[1] / w).coerceIn(0f, 1f), (b[0] / h).coerceIn(0f, 1f), (b[3] / w).coerceIn(0f, 1f), (b[2] / h).coerceIn(0f, 1f), scores[0][n])
        }.filter { it.r - it.l > .01f && it.b - it.t > .02f }
    }
    fun close() = net.close()
}

/**
 * Between the camera and the encoder: cuts the wanted part out of the picture (phones can mostly zoom into the middle
 * only), makes it brighter, and gives a small copy of the whole room to [look] while people are looked for.
 */
class CamGl(private val out: Surface, srcW: Int, srcH: Int, private val outW: Int, private val outH: Int, @Volatile var fps: Int) {
    private val thread = HandlerThread("dw-homecam-gl").apply { start() }
    private val h = Handler(thread.looper)
    lateinit var input: Surface; private set
    private lateinit var st: SurfaceTexture
    private val srcRatio = srcW.toFloat() / srcH

    @Volatile var aim = CamAim()
    @Volatile var now = CamAim(); private set
    @Volatile var slow = .16f
    @Volatile var turn = 0
    @Volatile var bright = 0f
    /** Every [lookMs] (0 = never): the whole picture upright, RGBA, and which part of the square it fills. On this thread, be quick. */
    @Volatile var lookMs = 0L
    @Volatile var look: ((ByteArray, Float, Float) -> Unit)? = null

    private var dpy = EGL14.EGL_NO_DISPLAY; private var ctx = EGL14.EGL_NO_CONTEXT; private var win = EGL14.EGL_NO_SURFACE
    private var prog = 0; private var tex = 0; private var fbo = 0; private var small = 0
    private var aPos = 0; private var aTex = 0; private var uGamma = 0
    private val pos = floats(floatArrayOf(-1f, 1f, 1f, 1f, -1f, -1f, 1f, -1f)); private val uv = floats(FloatArray(8))
    private val m = FloatArray(16)
    private var drawn = 0L; private var looked = 0L; private var closed = false
    private val px = ByteBuffer.allocateDirect(PersonFinder.SIDE * PersonFinder.SIDE * 4).order(ByteOrder.nativeOrder())

    init {
        var bad: Throwable? = null; val ready = CountDownLatch(1)
        h.post { try { begin(srcW, srcH) } catch (e: Throwable) { bad = e }; ready.countDown() }
        if (!ready.await(5, TimeUnit.SECONDS)) throw Exception("The picture can’t be prepared"); bad?.let { throw it }
    }
    private fun floats(a: FloatArray): FloatBuffer = ByteBuffer.allocateDirect(a.size * 4).order(ByteOrder.nativeOrder()).asFloatBuffer().apply { put(a); rewind() }

    private fun begin(w: Int, hh: Int) {
        dpy = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY); val v = IntArray(2); check(EGL14.eglInitialize(dpy, v, 0, v, 1)) { "EGL" }
        val cfg = arrayOfNulls<EGLConfig>(1); val n = IntArray(1)
        EGL14.eglChooseConfig(dpy, intArrayOf(EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT, 0x3142 /* EGL_RECORDABLE_ANDROID */, 1, EGL14.EGL_NONE), 0, cfg, 0, 1, n, 0)
        check(n[0] > 0) { "EGL config" }
        ctx = EGL14.eglCreateContext(dpy, cfg[0], EGL14.EGL_NO_CONTEXT, intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE), 0)
        win = EGL14.eglCreateWindowSurface(dpy, cfg[0], out, intArrayOf(EGL14.EGL_NONE), 0)
        check(EGL14.eglMakeCurrent(dpy, win, win, ctx)) { "EGL surface" }
        fun part(kind: Int, src: String) = GLES20.glCreateShader(kind).also { GLES20.glShaderSource(it, src); GLES20.glCompileShader(it) }
        prog = GLES20.glCreateProgram()
        GLES20.glAttachShader(prog, part(GLES20.GL_VERTEX_SHADER, "attribute vec4 p; attribute vec2 t; varying vec2 v; void main() { gl_Position = p; v = t; }"))
        GLES20.glAttachShader(prog, part(GLES20.GL_FRAGMENT_SHADER, "#extension GL_OES_EGL_image_external : require\nprecision mediump float; varying highp vec2 v; uniform samplerExternalOES s; uniform float g; void main() { vec4 c = texture2D(s, v); gl_FragColor = vec4(pow(c.rgb, vec3(g)), 1.0); }"))
        GLES20.glLinkProgram(prog); val good = IntArray(1); GLES20.glGetProgramiv(prog, GLES20.GL_LINK_STATUS, good, 0); check(good[0] == GLES20.GL_TRUE) { GLES20.glGetProgramInfoLog(prog) }
        aPos = GLES20.glGetAttribLocation(prog, "p"); aTex = GLES20.glGetAttribLocation(prog, "t"); uGamma = GLES20.glGetUniformLocation(prog, "g")
        val id = IntArray(1); GLES20.glGenTextures(1, id, 0); tex = id[0]
        GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, tex)
        for ((k, x) in listOf(GLES20.GL_TEXTURE_MIN_FILTER to GLES20.GL_LINEAR, GLES20.GL_TEXTURE_MAG_FILTER to GLES20.GL_LINEAR, GLES20.GL_TEXTURE_WRAP_S to GLES20.GL_CLAMP_TO_EDGE, GLES20.GL_TEXTURE_WRAP_T to GLES20.GL_CLAMP_TO_EDGE)) GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, k, x)
        st = SurfaceTexture(tex).apply { setDefaultBufferSize(w, hh); setOnFrameAvailableListener({ frame() }, h) }
        input = Surface(st)
    }

    private fun frame() {
        if (closed) return
        try {
            st.updateTexImage(); val ts = st.timestamp
            if (drawn != 0L && ts > drawn && ts - drawn < 1_000_000_000L / fps * 8 / 10) return // the camera is faster than wanted
            val dt = if (drawn == 0L || ts < drawn) .05f else ((ts - drawn) / 1e9f).coerceAtMost(.3f); drawn = ts
            now = Framing.step(now, Framing.fit(aim), dt, slow)
            st.getTransformMatrix(m)
            // The buffer can be larger than the picture: the used part, whichever way the phone would turn it.
            val u0 = min(m[12], m[12] + m[0] + m[4]); val u1 = max(m[12], m[12] + m[0] + m[4]); val v0 = min(m[13], m[13] + m[1] + m[5]); val v1 = max(m[13], m[13] + m[1] + m[5])
            fun put(at: Int, u: Float, v: Float) { uv.put(at, u0 + (u1 - u0) * u); uv.put(at + 1, v0 + (v1 - v0) * v) }

            if (lookMs > 0 && (ts - looked > lookMs * 1_000_000 || ts < looked)) look?.let { cb ->
                looked = ts; if (fbo == 0) makeSmall()
                val s = PersonFinder.SIDE; val up = if (turn % 180 != 0) 1 / srcRatio else srcRatio
                val w = if (up >= 1) s else (s * up).toInt(); val hh = if (up >= 1) (s / up).toInt() else s
                GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, fbo); GLES20.glViewport(0, 0, s, s); GLES20.glClearColor(0f, 0f, 0f, 1f); GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT); GLES20.glViewport(0, 0, w, hh)
                // Rows are read from the bottom, so the top of the picture is drawn there.
                for ((i, c) in listOf(0f to 1f, 1f to 1f, 0f to 0f, 1f to 0f).withIndex()) { val (u, v) = Framing.sensor(c.first, c.second, turn); put(i * 2, u, v) }
                draw(); px.rewind(); GLES20.glReadPixels(0, 0, s, s, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, px); GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, 0)
                val a = ByteArray(s * s * 4); px.rewind(); px.get(a); cb(a, w / s.toFloat(), hh / s.toFloat())
            }

            GLES20.glViewport(0, 0, outW, outH)
            val (cu, cv) = Framing.sensor(now.x, now.y, turn); val half = .5f / now.z
            put(0, cu - half, cv - half); put(2, cu + half, cv - half); put(4, cu - half, cv + half); put(6, cu + half, cv + half)
            draw()
            EGLExt.eglPresentationTimeANDROID(dpy, win, ts); EGL14.eglSwapBuffers(dpy, win)
        } catch (e: Exception) { Log.w(HomeCam.TAG, "draw", e) }
    }
    private fun draw() {
        GLES20.glUseProgram(prog); GLES20.glActiveTexture(GLES20.GL_TEXTURE0); GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, tex)
        GLES20.glUniform1f(uGamma, if (bright > 0) 1 / (1 + bright * .7f) else 1f)
        GLES20.glEnableVertexAttribArray(aPos); GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 0, pos)
        GLES20.glEnableVertexAttribArray(aTex); GLES20.glVertexAttribPointer(aTex, 2, GLES20.GL_FLOAT, false, 0, uv)
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
    }
    private fun makeSmall() {
        val s = PersonFinder.SIDE; val id = IntArray(1)
        GLES20.glGenTextures(1, id, 0); small = id[0]; GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, small)
        GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, s, s, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null)
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR)
        GLES20.glGenFramebuffers(1, id, 0); fbo = id[0]; GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, fbo)
        GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, small, 0)
    }

    /** Straight there, without moving (another camera, another way up). */
    fun jump(a: CamAim) { aim = a; h.post { now = Framing.fit(a) } }

    fun close() {
        val done = CountDownLatch(1)
        h.post {
            closed = true
            runCatching { st.setOnFrameAvailableListener(null); input.release(); st.release() }
            runCatching { EGL14.eglMakeCurrent(dpy, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT); EGL14.eglDestroySurface(dpy, win); EGL14.eglDestroyContext(dpy, ctx); EGL14.eglReleaseThread() }
            done.countDown(); thread.quitSafely()
        }
        done.await(2, TimeUnit.SECONDS)
    }
}

/** Looks for people a few times a second and turns the view to them; back to the whole room when nobody is left. */
class CamFollow(private val ctx: Context, private val gl: CamGl, private val news: () -> Unit) {
    private val busy = AtomicBoolean(false)
    private val pool = java.util.concurrent.Executors.newSingleThreadExecutor { Thread(it, "dw-homecam-people").apply { priority = Thread.MIN_PRIORITY + 1 } }
    private var net: PersonFinder? = null
    @Volatile var people: List<CamBox> = emptyList(); private set
    @Volatile var ms = 0L; private set
    @Volatile var broken = false; private set
    @Volatile private var ended = false
    private var seen = 0L
    val on get() = gl.look != null

    fun set(yes: Boolean, warm: Boolean) {
        gl.lookMs = if (warm) 900 else 350
        if (yes == on) return
        if (!yes) { gl.look = null; people = emptyList(); gl.slow = .16f; return }
        seen = System.currentTimeMillis(); gl.slow = .75f
        gl.look = { a, w, h ->
            if (busy.compareAndSet(false, true)) pool.execute {
                try {
                    val t = System.nanoTime()
                    val f = (net ?: PersonFinder(ctx).also { net = it }).find(a, w, h, if (people.isEmpty()) .5f else .38f)
                    ms = (System.nanoTime() - t) / 1_000_000
                    if (gl.look != null) { people = f; aimAt(f); news() }
                } catch (e: Throwable) { if (!ended) { Log.w(HomeCam.TAG, "people", e); broken = true; gl.look = null; news() } } finally { busy.set(false) }
            }
        }
    }
    private fun aimAt(f: List<CamBox>) {
        val t = System.currentTimeMillis()
        if (f.isNotEmpty()) { seen = t; gl.aim = Framing.follow(gl.aim, f) } else if (t - seen > 4000) gl.aim = CamAim()
    }
    fun close() { ended = true; gl.look = null; pool.execute { runCatching { net?.close() }; net = null }; pool.shutdown() }
}
