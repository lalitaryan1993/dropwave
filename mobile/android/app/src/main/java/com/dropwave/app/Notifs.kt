package com.dropwave.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

internal const val TAG = "DropWave"

/** System notifications: files offered by a PC (with Download / Decline) and chat messages. */
object Notifs {
    /** Phone to phone: someone wants to send files (answered in DropWave). */
    fun askToReceive(c: Context, from: String, count: Int, see: Boolean = false) {
        runCatching {
            post(c, 7710, androidx.core.app.NotificationCompat.Builder(c, CH_DOWNLOADS)
                .setSmallIcon(R.drawable.ic_stat_dropwave)
                .setContentTitle(if (see) "$from wants to see what you’re sharing" else "$from wants to send you ${if (count == 1) "a file" else "$count files"}")
                .setContentText(if (see) "Open DropWave to allow or decline" else "Open DropWave to accept or decline")
                .setContentIntent(openApp(c))
                .setAutoCancel(true)
                .setPriority(androidx.core.app.NotificationCompat.PRIORITY_HIGH))
        }
    }

    const val CH_CALLS = "calls"
    const val CH_TRANSFERS = "transfers"
    const val CH_STATUS = "status"
    const val CH_DOWNLOADS = "downloads"
    const val STATUS_ID = 1
    private const val ACCENT = 0xFF6366F1.toInt()

    fun ensureChannels(c: Context) {
        val nm = c.getSystemService(NotificationManager::class.java) ?: return
        nm.createNotificationChannel(NotificationChannel(CH_TRANSFERS, "Files and messages", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Files and messages sent to this phone"
        })
        // Calls from a PC: the phone's ringtone, like a normal call (follows silent / vibrate mode).
        nm.createNotificationChannel(NotificationChannel(CH_CALLS, "Calls", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Voice and video calls and screen requests from your PC"
            setSound(android.media.RingtoneManager.getDefaultUri(android.media.RingtoneManager.TYPE_RINGTONE),
                android.media.AudioAttributes.Builder()
                    .setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 800, 600, 800, 600)
            lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
        })
        nm.createNotificationChannel(NotificationChannel(CH_STATUS, "Connection", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Shown while DropWave stays connected to your PC in the background"
            setShowBadge(false)
        })
        nm.createNotificationChannel(NotificationChannel(CH_DOWNLOADS, "Downloads", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Progress of files being saved from your PC"
            setShowBadge(false)
        })
    }

    /** Stable int id for a string id; never collides with the status notification. */
    fun num(id: String?): Int {
        val n = (id?.hashCode() ?: 0) and 0x7fffffff
        return if (n == STATUS_ID) 2 else n
    }

    fun openApp(c: Context): PendingIntent {
        val i = Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun action(c: Context, id: String, act: String): PendingIntent {
        val i = Intent(c, NotifActionReceiver::class.java)
            .setAction("com.dropwave.app.NOTIF_$act")
            .putExtra("id", id)
            .putExtra("action", act)
        return PendingIntent.getBroadcast(c, (id + act).hashCode(), i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    /**
     * A PC is calling (or asking for the screen): rings with the phone's ringtone until answered,
     * declined or 60 s pass, and shows full screen over the lock screen where Android allows it.
     */
    private fun ringing(c: Context, id: String, title: String, body: String) {
        val answer = PendingIntent.getActivity(c, (id + "accept").hashCode(),
            Intent(c, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                .putExtra("notifId", id).putExtra("notifAction", "accept"),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val b = NotificationCompat.Builder(c, CH_CALLS)
            .setSmallIcon(R.drawable.ic_stat_dropwave)
            .setColor(ACCENT)
            .setContentTitle(title)
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(true)
            .setTimeoutAfter(60_000)
            .setContentIntent(openApp(c))
            .setFullScreenIntent(openApp(c), true)
            .addAction(0, "Decline", action(c, id, "decline"))
            .addAction(0, "Answer", answer)
        try {
            val n = b.build()
            n.flags = n.flags or android.app.Notification.FLAG_INSISTENT // keep ringing, like a call
            NotificationManagerCompat.from(c).notify(num(id), n)
        } catch (e: SecurityException) {
            Log.w(TAG, "notifications not allowed")
        }
    }

    fun show(c: Context, id: String, kind: String, title: String, body: String) {
        if (kind == "call") return ringing(c, id, title, body)
        val b = NotificationCompat.Builder(c, CH_TRANSFERS)
            .setSmallIcon(R.drawable.ic_stat_dropwave)
            .setColor(ACCENT)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(if (kind == "offer") NotificationCompat.CATEGORY_EVENT else NotificationCompat.CATEGORY_MESSAGE)
            .setAutoCancel(true)
            .setContentIntent(openApp(c))
        if (kind == "offer") {
            b.addAction(0, "Download", action(c, id, "accept"))
            b.addAction(0, "Decline", action(c, id, "decline"))
        }
        post(c, num(id), b)
    }

    /** Notify, ignoring a missing notification permission (the feature still works without it). */
    fun post(c: Context, id: Int, b: NotificationCompat.Builder) {
        try {
            NotificationManagerCompat.from(c).notify(id, b.build())
        } catch (e: SecurityException) {
            Log.w(TAG, "notifications not allowed")
        }
    }

    fun cancel(c: Context, id: String) = NotificationManagerCompat.from(c).cancel(num(id))

    /** Clears file/message notifications (keeps the connection and download ones). */
    fun cancelAll(c: Context) {
        val nm = c.getSystemService(NotificationManager::class.java) ?: return
        nm.activeNotifications.filter { it.notification.channelId == CH_TRANSFERS }.forEach { nm.cancel(it.id) }
    }
}
