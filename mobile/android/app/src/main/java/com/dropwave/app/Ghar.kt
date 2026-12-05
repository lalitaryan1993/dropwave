package com.dropwave.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.ToneGenerator
import android.os.Handler
import android.os.Looper
import android.util.Base64
import android.util.Log
import android.widget.Toast
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.io.File

/**
 * "Ghar" (home) intercom when the DropWave page isn't on screen:
 *  - on a phone: a high-priority notification ("📢 Mummy's phone: खाना तैयार है") and the voice clip;
 *  - on a TV with another app in front: a toast over it, a short tone and the voice clip, so the
 *    film keeps playing. The family board is kept here for the TV page to show when it opens.
 * Nothing is read from or sent to anywhere else.
 */
object Ghar {
    private const val CH = "ghar"
    private const val NOTIF_ID = 7720
    private const val PREFS = "ghar"
    private val main = Handler(Looper.getMainLooper())
    private var player: MediaPlayer? = null

    private fun channel(c: Context) {
        val nm = c.getSystemService(NotificationManager::class.java) ?: return
        if (nm.getNotificationChannel(CH) != null) return
        nm.createNotificationChannel(NotificationChannel(CH, "Ghar intercom", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Announcements from your family on the home Wi-Fi (“Khana tayyar hai”)"
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 120, 80, 120)
        })
    }

    /** An announcement for this phone while its page is asleep. a = { from:{name}, text, alt, voice } */
    fun notifyPhone(c: Context, a: JSONObject) {
        runCatching {
            channel(c)
            val from = a.optJSONObject("from")?.optString("name").orEmpty().ifBlank { "Someone at home" }.take(40)
            val text = a.optString("text").ifBlank { "Voice message" }.take(140)
            val alt = a.optString("alt").take(140)
            Notifs.post(c, NOTIF_ID, NotificationCompat.Builder(c, CH)
                .setSmallIcon(R.drawable.ic_stat_dropwave)
                .setContentTitle("📢 $from")
                .setContentText(text)
                .setStyle(NotificationCompat.BigTextStyle().bigText(if (alt.isNotBlank()) "$text\n$alt" else text))
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(Notifs.openApp(c)))
            a.optString("voice").takeIf { it.startsWith("data:audio/") }?.let { play(c, it) }
        }.onFailure { Log.w(TAG, "ghar notify: ${it.message}") }
    }

    /** On a TV with another app in front: say it over that app. */
    fun showOnTv(c: Context, a: JSONObject) {
        val from = a.optString("from").ifBlank { "Someone at home" }.take(40)
        val text = a.optString("text").ifBlank { "Voice message" }.take(140)
        main.post {
            runCatching {
                // Two long toasts ≈ 7 s on screen: long enough to read from the sofa.
                Toast.makeText(c.applicationContext, "📢 $from\n$text", Toast.LENGTH_LONG).show()
                main.postDelayed({ runCatching { Toast.makeText(c.applicationContext, "📢 $from\n$text", Toast.LENGTH_LONG).show() } }, 3600)
            }
        }
        runCatching {
            val tg = ToneGenerator(AudioManager.STREAM_NOTIFICATION, 80)
            tg.startTone(ToneGenerator.TONE_PROP_ACK, 400)
            main.postDelayed({ runCatching { tg.release() } }, 1200)
        }
        a.optString("voice").takeIf { it.startsWith("data:audio/") }?.let { v -> main.postDelayed({ play(c, v) }, 900) }
    }

    /** Plays a "data:audio/…;base64," clip once. */
    fun play(c: Context, dataUrl: String) {
        runCatching {
            val comma = dataUrl.indexOf(',')
            if (comma < 0 || dataUrl.length > 1_200_000) return
            val bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT)
            val ext = if (dataUrl.startsWith("data:audio/mp4") || dataUrl.startsWith("data:audio/x-m4a") || dataUrl.startsWith("data:audio/aac")) "m4a" else if (dataUrl.startsWith("data:audio/ogg")) "ogg" else "webm"
            val f = File(c.cacheDir, "ghar-voice.$ext")
            f.writeBytes(bytes)
            main.post {
                runCatching {
                    player?.release()
                    player = MediaPlayer().apply {
                        setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                        setDataSource(f.absolutePath)
                        setOnCompletionListener { it.release(); if (player === it) player = null }
                        prepare(); start()
                    }
                }.onFailure { Log.w(TAG, "ghar voice: ${it.message}") }
            }
        }
    }

    /** The family board the PC last sent (JSON text), for the TV page. */
    fun saveBoard(c: Context, json: String) { c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("board", json).apply() }
    fun board(c: Context): String? = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("board", null)
}
