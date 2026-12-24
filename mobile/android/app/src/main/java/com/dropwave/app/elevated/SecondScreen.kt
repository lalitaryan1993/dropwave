package com.dropwave.app.elevated

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.util.Base64
import android.view.InputDevice
import android.view.InputEvent
import android.view.KeyCharacterMap
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.Surface
import android.webkit.MimeTypeMap
import com.dropwave.app.Payment
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.nio.ByteBuffer
import kotlin.concurrent.thread

/**
 * The phone's second screen: an extra display of the phone that lives in a window on the PC, the way a
 * monitor extends a laptop. Its apps run beside whatever the phone itself is showing. Like AppWindowServer
 * it runs as Android's shell user through adb, and streams in the same frame format; frames of type 7 are
 * JSON messages (apps, icons, what is open, copied text).
 *
 *   app_process / com.dropwave.app.elevated.SecondScreen <base> <key> <token> <from> <w> <h> <dpi> [phone]
 *
 * With "phone" it shows the phone's own screen instead (the broken-screen kit): same stream, touches go to display 0.
 */
object SecondScreen {
    private data class Size(val w: Int, val h: Int, val dpi: Int)
    @Volatile private var stopping = false
    @Volatile private var size = Size(1280, 720, 160)
    @Volatile private var redraw = true
    private var displayId = -1
    private var phone = false // the phone's own screen, not an extra one
    private lateinit var ctx: Context
    private lateinit var out: DataOutputStream

    private fun frame(type: Int, pts: Long, data: ByteArray, len: Int = data.size) = synchronized(out) {
        out.writeInt(len); out.writeByte(type); out.writeLong(pts); out.write(data, 0, len); out.flush()
    }
    private fun tell(o: JSONObject) { runCatching { frame(7, 0, o.toString().toByteArray()) } }
    private fun note(kind: String, app: String = "") = tell(JSONObject().put("note", kind).put("app", app))

    private fun sizeOf(w: Int, h: Int, dpi: Int) = Size(w.coerceIn(480, 1920) / 8 * 8, h.coerceIn(320, 1920) / 8 * 8, dpi.coerceIn(100, 480))

    @JvmStatic
    fun main(args: Array<String>) {
        if (args.size < 7) { System.err.println("usage: <base> <key> <token> <from> <w> <h> <dpi>"); return }
        val (base, key, token, from) = args
        phone = args.getOrNull(7) == "phone"
        size = sizeOf(args[4].toInt(), args[5].toInt(), args[6].toInt())
        Looper.prepareMainLooper()
        ctx = FakeContext.create()

        val enc = { s: String -> URLEncoder.encode(s, "UTF-8") }
        val conn = URL("$base/api/mirror?token=${enc(token)}&from=${enc(from)}").openConnection() as HttpURLConnection
        conn.requestMethod = "POST"; conn.doOutput = true; conn.connectTimeout = 10000
        conn.setChunkedStreamingMode(64 * 1024)
        conn.setRequestProperty("X-DropWave-Key", key)
        conn.setRequestProperty("Content-Type", "application/octet-stream")
        out = DataOutputStream(conn.outputStream.buffered(256 * 1024))

        val dm = DisplayManager::class.java.getDeclaredConstructor(Context::class.java).newInstance(ctx)
        var vd: VirtualDisplay? = null
        if (!phone) thread(name = "dw-screen-watch", isDaemon = true) { watch() }
        try {
            // One turn per picture size: a new window size means a new encoder, on the same display, so apps stay open.
            while (!stopping) {
                val s = size
                val codec = encoder(s)
                val surface = codec.createInputSurface()
                codec.start()
                frame(3, 0, ByteBuffer.allocate(8).putInt(s.w).putInt(s.h).array())
                val v = vd
                if (v == null) {
                    vd = if (phone) copyOfPhone(s, surface) else dm.createVirtualDisplay("DropWave screen", s.w, s.h, s.dpi, surface, FLAGS)
                    displayId = if (phone) 0 else vd.display.displayId
                    if (phone) tell(JSONObject().put("open", JSONArray()).put("phone", true)) else prepare()
                    println("display $displayId"); System.out.flush()
                    thread(name = "dw-screen-input") { input(base, key, token, from) }
                    if (!phone) thread(name = "dw-screen-apps", isDaemon = true) { sendApps() }
                } else { v.resize(s.w, s.h, s.dpi); v.surface = surface }
                pump(codec, vd!!, surface, s)
                runCatching { vd.surface = null }
                runCatching { codec.stop() }; runCatching { codec.release() }; runCatching { surface.release() }
            }
        } catch (e: Exception) {
            System.err.println("stream ended: ${e.message}") // the PC closed the window
        } finally {
            stopping = true
            runCatching { vd?.release() }
            runCatching { conn.disconnect() }
        }
        Process.killProcess(Process.myPid())
    }

    // Public (apps may start on it), trusted, own focus, touch, no lock screen. Unlike an app window it does not
    // turn with its app: a monitor stays the way it stands.
    private val FLAGS = DisplayManager.VIRTUAL_DISPLAY_FLAG_PUBLIC or DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY or
        (1 shl 6) /* SUPPORTS_TOUCH */ or (1 shl 8) /* DESTROY_CONTENT_ON_REMOVAL */ or
        (if (Build.VERSION.SDK_INT >= 33) (1 shl 10) or (1 shl 11) or (1 shl 12) or (1 shl 13) else 0) /* TRUSTED, OWN_DISPLAY_GROUP, ALWAYS_UNLOCKED, TOUCH_FEEDBACK_DISABLED */ or
        (if (Build.VERSION.SDK_INT >= 34) (1 shl 14) else 0) /* OWN_FOCUS */

    /** A picture of display 0. Android keeps this for its shell user (screen recording over adb works the same way). */
    private fun copyOfPhone(s: Size, surface: Surface): VirtualDisplay {
        val i = Int::class.javaPrimitiveType
        return DisplayManager::class.java.getMethod("createVirtualDisplay", String::class.java, i, i, i, Surface::class.java)
            .invoke(null, "DropWave phone", s.w, s.h, 0, surface) as VirtualDisplay
    }

    private fun prepare() {
        tell(JSONObject().put("can", JSONArray().put("files"))) // the PC may paste files here
        // Apps that insist on being upright get a fair share of the wide screen instead of turning it.
        sh("cmd window set-ignore-orientation-request -d $displayId true")
        // You type with the PC's keyboard: the phone's own keyboard must not pop up, here or on the phone.
        runCatching {
            val wm = service("window", "android.view.IWindowManager")
            wm.javaClass.getMethod("setDisplayImePolicy", Int::class.javaPrimitiveType, Int::class.javaPrimitiveType).invoke(wm, displayId, 2 /* HIDE */)
        }.onFailure { println("ime ${it.cause ?: it}") }
    }

    // ---------- picture ----------

    private fun encoder(s: Size): MediaCodec {
        fun format(level: Boolean) = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, s.w, s.h).apply {
            setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
            setInteger(MediaFormat.KEY_BIT_RATE, (s.w * s.h * 6L).coerceIn(4_000_000, 14_000_000).toInt())
            setInteger(MediaFormat.KEY_FRAME_RATE, 60)
            setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 4)
            setLong(MediaFormat.KEY_REPEAT_PREVIOUS_FRAME_AFTER, 200_000)
            if (level) {
                setInteger(MediaFormat.KEY_PROFILE, MediaCodecInfo.CodecProfileLevel.AVCProfileBaseline)
                setInteger(MediaFormat.KEY_LEVEL, MediaCodecInfo.CodecProfileLevel.AVCLevel42)
            }
            if (Build.VERSION.SDK_INT >= 30) setInteger(MediaFormat.KEY_LOW_LATENCY, 1)
        }
        val c = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
        return try { c.apply { configure(format(true), null, null, MediaCodec.CONFIGURE_FLAG_ENCODE) } } catch (e: Exception) {
            runCatching { c.release() } // an encoder that refuses the level: let it choose
            MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC).apply { configure(format(false), null, null, MediaCodec.CONFIGURE_FLAG_ENCODE) }
        }
    }

    private fun pump(codec: MediaCodec, vd: VirtualDisplay, surface: Surface, s: Size) {
        val info = MediaCodec.BufferInfo()
        var buf = ByteArray(256 * 1024)
        val began = SystemClock.uptimeMillis()
        var wanted = 0L // since when the PC waits for a key frame
        // Apps draw themselves again after a new size: ask for that picture instead of waiting for the next change.
        val again = ArrayDeque(listOf(250L, 700L, 1400L).map { began + it })
        while (!stopping && size == s) {
            if (again.isNotEmpty() && SystemClock.uptimeMillis() > again.first()) { again.removeFirst(); redraw = true }
            if (redraw) {
                redraw = false; if (wanted == 0L) wanted = SystemClock.uptimeMillis()
                runCatching { codec.setParameters(android.os.Bundle().apply { putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0) }) }
            }
            // Taking the surface away for a moment makes the display draw again, but it also shows as a black flash:
            // only when the key frame doesn't come by itself (a still screen, on an encoder that repeats nothing).
            if (wanted != 0L && SystemClock.uptimeMillis() - wanted > 700) {
                wanted = 0L
                runCatching { vd.surface = null; vd.surface = surface }
            }
            val i = codec.dequeueOutputBuffer(info, 20_000)
            if (i == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                val of = codec.outputFormat
                val csd = listOfNotNull(of.getByteBuffer("csd-0"), of.getByteBuffer("csd-1")).fold(ByteArray(0)) { acc, b -> acc + ByteArray(b.remaining()).also { b.duplicate().get(it) } }
                if (csd.isNotEmpty()) frame(1, 0, csd)
                continue
            }
            if (i < 0) continue
            if (info.flags and MediaCodec.BUFFER_FLAG_KEY_FRAME != 0) wanted = 0L
            if (info.size > 0) {
                val bb = codec.getOutputBuffer(i)!!
                if (buf.size < info.size) buf = ByteArray(info.size * 2)
                bb.position(info.offset); bb.get(buf, 0, info.size)
                frame(when { info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG != 0 -> 1; info.flags and MediaCodec.BUFFER_FLAG_KEY_FRAME != 0 -> 2; else -> 0 }, info.presentationTimeUs, buf, info.size)
            }
            codec.releaseOutputBuffer(i, false)
        }
    }

    // ---------- apps ----------

    private fun service(name: String, iface: String): Any {
        val b = Class.forName("android.os.ServiceManager").getMethod("getService", String::class.java).invoke(null, name) as IBinder
        return Class.forName("$iface\$Stub").getMethod("asInterface", IBinder::class.java).invoke(null, b)!!
    }
    private val atm by lazy { service("activity_task", "android.app.IActivityTaskManager") }
    private fun sh(cmd: String): String = runCatching {
        val p = Runtime.getRuntime().exec(arrayOf("sh", "-c", "$cmd 2>&1"))
        p.inputStream.bufferedReader().readText().also { p.waitFor() }
    }.getOrDefault("")

    /** The apps with an icon in the phone's launcher, then their icons in small groups. */
    private fun sendApps() {
        val pm = ctx.packageManager
        @Suppress("DEPRECATION")
        val all = runCatching { pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0) }.getOrElse { println("apps $it"); emptyList() }
            .distinctBy { it.activityInfo.packageName }.filter { it.activityInfo.packageName != "com.dropwave.app" }
        val named = all.map { it to runCatching { it.loadLabel(pm).toString() }.getOrDefault(it.activityInfo.packageName) }.sortedBy { it.second.lowercase() }
        tell(JSONObject().put("apps", JSONArray().apply { named.forEach { (r, n) -> put(JSONObject().put("pkg", r.activityInfo.packageName).put("name", n).put("locked", Payment.isPaymentApp(r.activityInfo.packageName))) } }))
        var said = false
        for (part in named.chunked(12)) {
            if (stopping) return
            val o = JSONObject()
            for ((r, _) in part) runCatching {
                val b = Bitmap.createBitmap(96, 96, Bitmap.Config.ARGB_8888)
                r.loadIcon(pm).apply { setBounds(0, 0, 96, 96); draw(Canvas(b)) }
                val bytes = ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray(); b.recycle()
                o.put(r.activityInfo.packageName, "data:image/png;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP))
            }.onFailure { if (!said) { said = true; println("icon ${it.stackTraceToString().take(900)}"); System.out.flush() } }
            tell(JSONObject().put("icons", o))
        }
    }

    private data class Task(val id: Int, val pkg: String, val display: Int, val standard: Boolean)

    /** Running tasks, front one first. */
    private fun tasks(): List<Task> {
        val m = atm.javaClass.methods.filter { it.name == "getTasks" }.maxByOrNull { it.parameterCount } ?: return emptyList()
        val a = m.parameterTypes.mapIndexed { i, t -> when { t == Boolean::class.javaPrimitiveType -> false; i == 0 -> 100; else -> -1 } }.toTypedArray<Any>()
        val list = m.invoke(atm, *a) as? List<*> ?: return emptyList()
        return list.mapNotNull { x ->
            runCatching {
                val t = x as android.app.ActivityManager.RunningTaskInfo
                val c = Class.forName("android.app.TaskInfo")
                val type = runCatching { c.getMethod("getActivityType").invoke(t) as Int }.getOrDefault(1)
                Task(c.getField("taskId").getInt(t), (t.baseActivity ?: t.topActivity)!!.packageName, c.getField("displayId").getInt(t), type <= 1)
            }.getOrNull()
        }
    }

    /** Tells the PC what is open here, whenever it changes. */
    private fun watch() {
        var before = ""; var failed = false
        while (!stopping) {
            Thread.sleep(500)
            if (displayId < 0) continue
            val here = runCatching { tasks().filter { it.display == displayId } }.onFailure { if (!failed) { failed = true; println("tasks ${it.cause ?: it}"); System.out.flush() } }.getOrNull() ?: continue
            // A payment app that another app opened here goes to the phone's own screen: it is never shown on the PC.
            here.filter { Payment.isPaymentApp(it.pkg) }.forEach { move(it, 0); note("payment", it.pkg) }
            val now = JSONObject().put("open", JSONArray().apply { here.filterNot { Payment.isPaymentApp(it.pkg) || it.pkg == "android" }.forEach { put(JSONObject().put("id", it.id).put("pkg", it.pkg)) } })
            if (now.toString() != before) { before = now.toString(); tell(now) }
        }
    }

    private fun move(t: Task, display: Int) = sh("am display move-stack ${t.id} $display")

    private fun open(pkg: String) {
        if (!Regex("[\\w.]+").matches(pkg)) return
        if (Payment.isPaymentApp(pkg)) return note("payment", pkg)
        tasks().firstOrNull { it.display == displayId && it.pkg == pkg }?.let { return front(it.id) }
        val comp = sh("cmd package resolve-activity --brief -c android.intent.category.LAUNCHER $pkg").lines().lastOrNull { it.contains('/') }?.trim() ?: return note("cant", pkg)
        // Not -W: am may wait forever for an app that is already open on the phone.
        thread { val r = sh("am start --display $displayId -f 0x10000000 -n '$comp'"); if (r.contains("Error") || r.contains("Exception")) note("cant", pkg) }
    }
    private fun front(id: Int) { runCatching { atm.javaClass.getMethod("setFocusedTask", Int::class.javaPrimitiveType).invoke(atm, id) }.onFailure { println("front ${it.cause ?: it}") } }

    // ---------- mouse and keyboard ----------

    private val im: Any? by lazy {
        runCatching { Class.forName("android.hardware.input.InputManagerGlobal").getMethod("getInstance").invoke(null) }.getOrNull()
            ?: runCatching { Class.forName("android.hardware.input.InputManager").getMethod("getInstance").invoke(null) }.getOrNull()
    }
    private val injectM by lazy { im?.javaClass?.getMethod("injectInputEvent", InputEvent::class.java, Int::class.javaPrimitiveType) }
    private val setDisplay by lazy { InputEvent::class.java.getMethod("setDisplayId", Int::class.javaPrimitiveType) }
    private fun inject(e: InputEvent) {
        // Without a display it would land on the phone's own screen: rather nothing at all.
        if (displayId < 0 || (displayId == 0 && !phone) || runCatching { setDisplay.invoke(e, displayId) }.isFailure) return
        runCatching { injectM?.invoke(im, e, 0 /* async */) }
    }

    private var downAt = 0L
    private var held = false
    @Synchronized private fun pointer(action: Int, x: Float, y: Float, source: Int) {
        val mouse = source == InputDevice.SOURCE_MOUSE
        val p = MotionEvent.PointerProperties().apply { id = 0; toolType = if (mouse) MotionEvent.TOOL_TYPE_MOUSE else MotionEvent.TOOL_TYPE_FINGER }
        val c = MotionEvent.PointerCoords().apply { this.x = x; this.y = y; pressure = if (action == MotionEvent.ACTION_UP || mouse) 0f else 1f; this.size = 1f }
        val now = SystemClock.uptimeMillis()
        val e = MotionEvent.obtain(if (mouse) now else downAt, now, action, 1, arrayOf(p), arrayOf(c), 0, 0, 1f, 1f, 0, 0, source, 0)
        inject(e); e.recycle()
    }

    /**
     * The mouse wheel as a finger: many phone apps know no mouse wheel (or drop a touchpad's small steps), but every
     * app knows a swipe. The finger follows the wheel, and lifts while still moving a little, so pages that turn
     * one by one turn, and lists only glide on a short way.
     */
    private val swipe = object {
        private var left = 0f; private var across = false
        private var ax = 0f; private var ay = 0f // where the mouse is
        private var fx = 0f; private var fy = 0f // where the finger is
        private var last = 0L; private var running = false
        @Volatile var on = false; private set

        @Synchronized fun wheel(x: Float, y: Float, dx: Float, dy: Float) {
            if (dx == 0f && dy == 0f) return
            val side = if (on && maxOf(kotlin.math.abs(dx), kotlin.math.abs(dy)) < .5f) across else kotlin.math.abs(dx) > kotlin.math.abs(dy)
            if (side != across) { lift(); left = 0f; across = side }
            val d = (if (across) -dx else dy) * NOTCH * size.dpi / 160f
            if (left * d < 0) left = 0f // turned round
            left += d; ax = x; ay = y; last = SystemClock.uptimeMillis()
            if (!running) { running = true; thread(name = "dw-screen-wheel", isDaemon = true) { while (!stopping && tick()) Thread.sleep(8) } }
        }
        @Synchronized fun stop() { left = 0f; lift() }

        private fun lift() { if (on) { pointer(MotionEvent.ACTION_UP, fx, fy, InputDevice.SOURCE_TOUCHSCREEN); on = false } }
        @Synchronized private fun tick(): Boolean {
            val dp = size.dpi / 160f; val far = (if (across) size.w else size.h).toFloat()
            if (left == 0f) {
                if (SystemClock.uptimeMillis() - last < 24) return true // a touchpad's next step is on its way
                lift(); running = false; return false
            }
            if (!on) {
                fx = ax; fy = ay
                // Room to move: a swipe that starts at the edge would leave the screen (or be the system's own gesture).
                val from = (if (across) ax else ay).coerceIn(if (left < 0) far * .3f else far * .08f, if (left > 0) far * .7f else far * .92f)
                if (across) fx = from else fy = from
                downAt = SystemClock.uptimeMillis(); on = true
                pointer(MotionEvent.ACTION_DOWN, fx, fy, InputDevice.SOURCE_TOUCHSCREEN)
                // At once far enough to be a swipe: whatever comes next, letting go can never count as a tap.
                val first = Math.signum(left) * (SLOP * dp + 1)
                if (across) fx += first else fy += first
                pointer(MotionEvent.ACTION_MOVE, fx, fy, InputDevice.SOURCE_TOUCHSCREEN)
                return true
            }
            val step = Math.signum(left) * minOf(kotlin.math.abs(left), maxOf(kotlin.math.abs(left) * .22f, 3.2f * dp))
            left -= step
            if (across) fx += step else fy += step
            pointer(MotionEvent.ACTION_MOVE, fx, fy, InputDevice.SOURCE_TOUCHSCREEN)
            val at = if (across) fx else fy
            if (left != 0f && (at < far * .05f || at > far * .95f)) lift() // out of room: take hold again
            return true
        }
    }
    private const val NOTCH = 110f // dp for one step of a mouse wheel
    private const val SLOP = 8f // dp

    private fun key(code: Int, meta: Int = 0) {
        val now = SystemClock.uptimeMillis()
        for (a in intArrayOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) inject(KeyEvent(now, now, a, code, 0, meta, KeyCharacterMap.VIRTUAL_KEYBOARD, 0, 0, InputDevice.SOURCE_KEYBOARD))
    }

    private val clip by lazy { ClipboardManager::class.java.getDeclaredConstructor(Context::class.java, Handler::class.java).apply { isAccessible = true }.newInstance(ctx, Handler(Looper.getMainLooper())) }
    private fun paste(s: String) {
        runCatching { clip.setPrimaryClip(ClipData.newPlainText("DropWave", s)) }.onFailure { println("clip ${it.cause ?: it}"); return }
        Thread.sleep(60); key(KeyEvent.KEYCODE_PASTE)
    }

    // ---------- files from the PC ----------

    private val BOX = java.io.File("/storage/emulated/0/Download/DropWave")
    private class Given(val uris: List<Uri>, val type: String)
    private val given = object : LinkedHashMap<String, Given>() { override fun removeEldestEntry(e: MutableMap.MutableEntry<String, Given>?) = size > 10 }

    // Apps for posting photos and videos take no paste at all: a file for them opens their own "new post" straight away.
    private val POSTING = setOf("com.instagram.android", "com.instagram.barcelona", "com.google.android.youtube", "com.facebook.katana", "com.facebook.lite",
        "com.snapchat.android", "com.zhiliaoapp.musically", "com.ss.android.ugc.trill", "com.pinterest", "com.sharechat", "in.mohalla.sharechat", "in.mohalla.video", "com.linkedin.android")

    /** The app you see here (Android's own "Open with" window is not one). */
    private fun inFront() = tasks().firstOrNull { it.display == displayId && it.pkg != "android" }?.pkg

    /** Runs a program with these exact arguments (no shell in between, so a file's name is only ever a name). */
    private fun run(vararg cmd: String): String = runCatching {
        val p = ProcessBuilder(*cmd).redirectErrorStream(true).start()
        p.inputStream.bufferedReader().readText().also { p.waitFor() }
    }.getOrDefault("")

    private fun typeOf(name: String) = runCatching { MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase()) }.getOrNull()
        ?: java.net.URLConnection.guessContentTypeFromName(name) ?: "application/octet-stream"

    /** The phone's own address for a file (the gallery's), which other apps can be allowed to read. */
    private fun addressOf(f: java.io.File): Uri? {
        val said = run("content", "call", "--uri", "content://media", "--method", "scan_file", "--arg", f.path)
        Regex("content://media/[\\w/]+/\\d+").find(said)?.let { return Uri.parse(it.value) }
        val row = run("content", "query", "--uri", "content://media/external/file", "--projection", "_id", "--where", "_data='${f.path.replace("'", "''")}'")
        val id = Regex("_id=(\\d+)").find(row)?.groupValues?.get(1) ?: return null.also { println("no address: ${said.take(300)} / ${row.take(300)}"); System.out.flush() }
        val kind = when (typeOf(f.name).substringBefore('/')) { "image" -> "images/media"; "video" -> "video/media"; "audio" -> "audio/media"; else -> "file" }
        return Uri.parse("content://media/external/$kind/$id")
    }

    /** Files the PC has put in our box: give them their names, then paste them into the app that is open here. */
    private fun files(id: String, names: List<String>) {
        if (!Regex("\\w+").matches(id)) return
        val from = java.io.File(BOX, ".dw-$id")
        val put = names.mapIndexed { i, n ->
            val clean = n.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_").trimStart('.').ifBlank { "file" }
            val ext = clean.substringAfterLast('.', "").let { if (it.isEmpty() || it.length > 10) "" else ".$it" }
            val stem = clean.removeSuffix(ext).take(100)
            var to = java.io.File(BOX, stem + ext); var k = 2
            while (to.exists()) to = java.io.File(BOX, "$stem ($k)$ext").also { k++ }
            if (java.io.File(from, "$i").renameTo(to)) to else null
        }
        from.deleteRecursively()
        val uris = put.mapNotNull { f -> f?.let { addressOf(it) } }
        val answer = JSONObject().put("id", id)
        if (uris.isEmpty() || uris.size < names.size) return tell(JSONObject().put("files", answer.put("error", true)))
        val types = put.map { typeOf(it!!.name) }.distinct()
        given[id] = Given(uris, types.singleOrNull() ?: types.map { it.substringBefore('/') }.distinct().singleOrNull()?.let { "$it/*" } ?: "*/*")
        val app = inFront() ?: ""
        // Chats take one pasted photo or video, but not documents, and of several only the first: those go through Share.
        if ((app in POSTING || uris.size > 1 || !types.all { it.startsWith("image/") || it.startsWith("video/") }) && share(id))
            return tell(JSONObject().put("files", answer.put("app", app).put("shared", true)))
        val ok = app != "" && !Payment.isPaymentApp(app) && runCatching {
            clip.setPrimaryClip(ClipData(ClipDescription("DropWave", types.toTypedArray()), ClipData.Item(uris[0])).apply { uris.drop(1).forEach { addItem(ClipData.Item(it)) } })
            Thread.sleep(80); key(KeyEvent.KEYCODE_PASTE)
        }.onFailure { println("file clip ${it.cause ?: it}"); System.out.flush() }.isSuccess
        tell(JSONObject().put("files", answer.put("app", app).put("pasted", ok)))
    }

    /** For apps that take no pasted files: the same files through Android's own Share, straight to that app. */
    private fun share(id: String, say: Boolean = false): Boolean {
        val g = given[id] ?: return false
        val app = inFront() ?: return false
        if (Payment.isPaymentApp(app)) { note("payment", app); return false }
        val i = Intent(if (g.uris.size > 1) Intent.ACTION_SEND_MULTIPLE else Intent.ACTION_SEND).setType(g.type).setPackage(app)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        if (g.uris.size > 1) i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(g.uris)) else i.putExtra(Intent.EXTRA_STREAM, g.uris[0])
        i.clipData = ClipData(ClipDescription("DropWave", arrayOf(g.type)), ClipData.Item(g.uris[0])).apply { g.uris.drop(1).forEach { addItem(ClipData.Item(it)) } }
        val r = runCatching {
            val am = service("activity", "android.app.IActivityManager")
            val m = am.javaClass.methods.first { it.name == "startActivityAsUser" && it.parameterCount == 11 }
            val opts = android.app.ActivityOptions.makeBasic().setLaunchDisplayId(displayId).toBundle()
            m.invoke(am, null, "com.android.shell", i, g.type, null, null, 0, 0, null, opts, -2 /* the user in front */) as Int
        }.onFailure { println("share ${it.cause ?: it}"); System.out.flush() }.getOrDefault(-1)
        if (r < 0 && say) note("noshare", app)
        return r >= 0
    }

    private fun copied() = runCatching { clip.primaryClip?.getItemAt(0)?.text?.toString() }.getOrNull()

    private fun handle(ev: JSONObject) {
        val s = size
        val x = (ev.optDouble("x", 0.0).coerceIn(0.0, 1.0) * (s.w - 1)).toFloat(); val y = (ev.optDouble("y", 0.0).coerceIn(0.0, 1.0) * (s.h - 1)).toFloat()
        val touch = InputDevice.SOURCE_TOUCHSCREEN
        when (ev.optString("t")) {
            "down" -> { swipe.stop(); if (held) pointer(MotionEvent.ACTION_CANCEL, x, y, touch); held = true; downAt = SystemClock.uptimeMillis(); pointer(MotionEvent.ACTION_DOWN, x, y, touch) }
            "move" -> if (held) pointer(MotionEvent.ACTION_MOVE, x, y, touch)
            "up" -> if (held) { held = false; pointer(MotionEvent.ACTION_UP, x, y, touch) }
            "hover" -> if (!swipe.on) pointer(MotionEvent.ACTION_HOVER_MOVE, x, y, InputDevice.SOURCE_MOUSE)
            "wheel" -> if (!held) swipe.wheel(x, y, ev.optDouble("dx", 0.0).toFloat(), ev.optDouble("dy", 0.0).toFloat())
            "key" -> key(ev.optInt("c"), ev.optInt("m"))
            "back" -> key(KeyEvent.KEYCODE_BACK)
            "home" -> key(KeyEvent.KEYCODE_HOME)
            "recent" -> key(KeyEvent.KEYCODE_APP_SWITCH)
            "text" -> {
                val str = ev.optString("s")
                // Letters the virtual keyboard has no key for (Hindi, emoji) go in by pasting.
                KeyCharacterMap.load(KeyCharacterMap.VIRTUAL_KEYBOARD).getEvents(str.toCharArray())?.forEach { inject(it) } ?: paste(str)
            }
            "paste" -> paste(ev.optString("s"))
            "files" -> { val n = ev.optJSONArray("names") ?: return; thread { runCatching { files(ev.optString("id"), List(n.length()) { n.optString(it) }) }.onFailure { println("files $it"); System.out.flush(); tell(JSONObject().put("files", JSONObject().put("id", ev.optString("id")).put("error", true))) } } }
            "share" -> share(ev.optString("id"), true)
            "copy", "cut" -> { val old = copied(); key(if (ev.optString("t") == "copy") KeyEvent.KEYCODE_COPY else KeyEvent.KEYCODE_CUT); for (i in 1..8) { Thread.sleep(60); val c = copied(); if (c != null && c != old) { tell(JSONObject().put("copied", c.take(200_000))); break } } }
            "open" -> open(ev.optString("pkg"))
            "front" -> front(ev.optInt("id"))
            "close" -> tasks().firstOrNull { it.id == ev.optInt("id") && it.display == displayId }?.let { t -> sh("am stack remove ${t.id}") }
            // Carry an app across, with what you were doing in it: from here to the phone, or from the phone to here.
            "give" -> tasks().firstOrNull { it.id == ev.optInt("id") && it.display == displayId }?.let { move(it, 0) }
            "take" -> tasks().firstOrNull { it.display == 0 }.let { t -> when { t == null || !t.standard || t.pkg == "com.dropwave.app" -> note("nothing"); Payment.isPaymentApp(t.pkg) -> note("payment", t.pkg); else -> move(t, displayId) } }
            "size" -> size = sizeOf(ev.optInt("w"), ev.optInt("h"), ev.optInt("dpi"))
            "refresh" -> redraw = true
        }
    }

    private fun input(base: String, key: String, token: String, from: String) {
        val enc = { s: String -> URLEncoder.encode(s, "UTF-8") }
        var tries = 0
        while (!stopping && tries < 30) {
            try {
                val c = URL("$base/api/mirror-input?token=${enc(token)}&from=${enc(from)}").openConnection() as HttpURLConnection
                c.connectTimeout = 10000; c.readTimeout = 40000
                c.setRequestProperty("X-DropWave-Key", key)
                if (c.responseCode == 403) { Thread.sleep(300); tries++; continue }
                c.inputStream.bufferedReader().useLines { lines ->
                    for (line in lines) {
                        if (stopping) break
                        tries = 0
                        val ev = runCatching { JSONObject(line) }.getOrNull() ?: continue
                        if (ev.optString("t") in setOf("hello", "ping")) continue
                        runCatching { handle(ev) }.onFailure { println("input ${ev.optString("t")} ${it.cause ?: it}"); System.out.flush() }
                    }
                }
            } catch (_: Exception) { Thread.sleep(500); tries++ }
        }
        stopping = true // the PC is gone
    }
}
