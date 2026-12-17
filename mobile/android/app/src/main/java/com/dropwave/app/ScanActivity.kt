package com.dropwave.app

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffXfermode
import android.graphics.RectF
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.util.Size
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.ScaleGestureDetector
import android.view.View
import android.widget.FrameLayout
import android.widget.TextView
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.OptIn
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import com.google.mlkit.vision.barcode.BarcodeScanner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import java.util.concurrent.Executors
import kotlin.math.hypot

/**
 * DropWave's own code scanner. The reader is inside the app, so it works with no internet from the very
 * first time and on phones without Google Play services (Google's ready-made scanner is a download).
 */
class ScanActivity : AppCompatActivity() {
    companion object {
        private var pending: ((Barcode?, String?) -> Unit)? = null

        /** done(code, null), or done(null, "cancelled" / what went wrong). */
        fun scan(activity: Activity, qrOnly: Boolean, hindi: Boolean, done: (Barcode?, String?) -> Unit) {
            pending?.invoke(null, "cancelled")
            pending = done
            try { activity.startActivity(Intent(activity, ScanActivity::class.java).putExtra("qr", qrOnly).putExtra("hi", hindi)) }
            catch (e: Exception) { pending = null; done(null, e.message ?: "Couldn’t open the scanner") }
        }
    }

    private val worker = Executors.newSingleThreadExecutor()
    private lateinit var reader: BarcodeScanner
    private lateinit var view: PreviewView
    private lateinit var light: TextView
    private var camera: Camera? = null
    private var hindi = false
    private var over = false
    private val ask = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) start() else finishWith(null, t("Allow the camera for DropWave in the phone’s settings to scan codes.", "कोड स्कैन करने के लिए फ़ोन की सेटिंग में DropWave को कैमरे की अनुमति दें।"))
    }

    private fun t(en: String, hi: String) = if (hindi) hi else en
    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = false
        hindi = intent.getBooleanExtra("hi", false)
        val formats = BarcodeScannerOptions.Builder().setBarcodeFormats(if (intent.getBooleanExtra("qr", false)) Barcode.FORMAT_QR_CODE else Barcode.FORMAT_ALL_FORMATS)
        reader = BarcodeScanning.getClient(formats.build())

        val root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        view = PreviewView(this)
        root.addView(view, FrameLayout.LayoutParams(-1, -1))
        root.addView(Frame(this), FrameLayout.LayoutParams(-1, -1))
        val bar = FrameLayout(this)
        bar.addView(button(t("Close", "बंद करें")) { finishWith(null, "cancelled") }, FrameLayout.LayoutParams(-2, dp(48), Gravity.START or Gravity.TOP))
        light = button(t("Light", "लाइट")) {
            val on = camera?.cameraInfo?.torchState?.value != 1
            camera?.cameraControl?.enableTorch(on)
            light.isSelected = on
            light.background = pill(if (on) Color.WHITE else 0x66000000); light.setTextColor(if (on) Color.BLACK else Color.WHITE)
        }.apply { visibility = View.GONE }
        bar.addView(light, FrameLayout.LayoutParams(-2, dp(48), Gravity.END or Gravity.TOP))
        bar.addView(TextView(this).apply {
            text = t("Point the camera at the code", "कैमरा कोड पर रखें")
            setTextColor(Color.WHITE); textSize = 17f; gravity = Gravity.CENTER
            setShadowLayer(8f, 0f, 1f, Color.BLACK)
        }, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM).apply { bottomMargin = dp(64) })
        root.addView(bar, FrameLayout.LayoutParams(-1, -1))
        ViewCompat.setOnApplyWindowInsetsListener(bar) { v, i ->
            val s = i.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(s.left + dp(16), s.top + dp(12), s.right + dp(16), s.bottom); i
        }
        // Pinch to zoom, for a code that is far away.
        val pinch = ScaleGestureDetector(this, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
            override fun onScale(d: ScaleGestureDetector): Boolean {
                val z = camera?.cameraInfo?.zoomState?.value ?: return false
                camera?.cameraControl?.setZoomRatio((z.zoomRatio * d.scaleFactor).coerceIn(z.minZoomRatio, z.maxZoomRatio)); return true
            }
        })
        view.setOnTouchListener { v, e -> pinch.onTouchEvent(e); if (e.action == android.view.MotionEvent.ACTION_UP) v.performClick(); true }
        setContentView(root)

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) start()
        else if (savedInstanceState == null) ask.launch(Manifest.permission.CAMERA)
    }

    private fun pill(color: Int) = GradientDrawable().apply { cornerRadius = dp(24).toFloat(); setColor(color) }
    private fun button(label: String, tap: () -> Unit) = TextView(this).apply {
        text = label; setTextColor(Color.WHITE); textSize = 15f; gravity = Gravity.CENTER
        setPadding(dp(20), 0, dp(20), 0); background = pill(0x66000000); isClickable = true; isFocusable = true
        accessibilityDelegate = object : View.AccessibilityDelegate() {
            override fun onInitializeAccessibilityNodeInfo(host: View, info: android.view.accessibility.AccessibilityNodeInfo) { super.onInitializeAccessibilityNodeInfo(host, info); info.className = "android.widget.Button" }
        }
        setOnClickListener { tap() }
    }

    @OptIn(ExperimentalGetImage::class)
    private fun start() {
        val wait = ProcessCameraProvider.getInstance(this)
        wait.addListener({
            try {
                val p = wait.get()
                val preview = Preview.Builder().build().also { it.surfaceProvider = view.surfaceProvider }
                val size = ResolutionSelector.Builder().setResolutionStrategy(ResolutionStrategy(Size(1920, 1080), ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER)).build()
                val look = ImageAnalysis.Builder().setResolutionSelector(size).setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build()
                look.setAnalyzer(worker) { f ->
                    val img = f.image
                    if (img == null || over) { f.close(); return@setAnalyzer }
                    val turn = f.imageInfo.rotationDegrees
                    val w = if (turn % 180 == 0) f.width else f.height; val h = if (turn % 180 == 0) f.height else f.width
                    reader.process(InputImage.fromMediaImage(img, turn)).addOnSuccessListener { found ->
                        // Two codes in view (the PC shows two side by side): the one in the middle is meant.
                        val b = found.filter { !it.rawValue.isNullOrEmpty() }.minByOrNull { c -> c.boundingBox?.let { r -> hypot(r.exactCenterX() - w / 2f, r.exactCenterY() - h / 2f) } ?: Float.MAX_VALUE }
                        if (b != null) { view.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY); finishWith(b, null) }
                    }.addOnCompleteListener { f.close() }
                }
                p.unbindAll()
                val side = if (p.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA)) CameraSelector.DEFAULT_BACK_CAMERA else CameraSelector.DEFAULT_FRONT_CAMERA
                camera = p.bindToLifecycle(this, side, preview, look)
                light.visibility = if (camera?.cameraInfo?.hasFlashUnit() == true) View.VISIBLE else View.GONE
            } catch (e: Exception) { finishWith(null, t("Couldn’t open the camera. Close other camera apps and try again.", "कैमरा नहीं खुला। दूसरे कैमरा ऐप बंद करके फिर कोशिश करें।")) }
        }, ContextCompat.getMainExecutor(this))
    }

    private fun finishWith(b: Barcode?, err: String?) {
        if (over) return
        over = true
        val d = pending; pending = null
        finish()
        d?.invoke(b, err)
    }

    override fun onDestroy() {
        if (isFinishing && !over) finishWith(null, "cancelled") // Back
        worker.shutdown()
        reader.close()
        super.onDestroy()
    }

    /** Dark around a clear square, with its corners marked. */
    private class Frame(c: Context) : View(c) {
        private val d = resources.displayMetrics.density
        private val clear = Paint(Paint.ANTI_ALIAS_FLAG).apply { xfermode = PorterDuffXfermode(PorterDuff.Mode.CLEAR) }
        private val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; style = Paint.Style.STROKE; strokeWidth = 4 * d; strokeCap = Paint.Cap.ROUND }
        init { setLayerType(LAYER_TYPE_HARDWARE, null) }
        override fun onDraw(c: Canvas) {
            c.drawColor(0x80000000.toInt())
            val s = minOf(width, height) * 0.68f; val x = (width - s) / 2; val y = (height - s) / 2; val r = 28 * d
            val box = RectF(x, y, x + s, y + s)
            c.drawRoundRect(box, r, r, clear)
            for (i in 0..3) { c.save(); c.rotate(90f * i, box.centerX(), box.centerY()); c.drawArc(RectF(x, y, x + 2 * r, y + 2 * r), 180f, 90f, false, line); c.drawLine(x, y + r, x, y + r + 18 * d, line); c.drawLine(x + r, y, x + r + 18 * d, y, line); c.restore() }
        }
    }
}
