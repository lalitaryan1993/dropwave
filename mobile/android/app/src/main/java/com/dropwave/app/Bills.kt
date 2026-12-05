package com.dropwave.app

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray
import org.json.JSONObject

/**
 * Bill and recharge reminders on this phone. The page (bills.js) works out the reminders from the
 * family's list on the PC and hands them here: { key, at, bid, title, text }. One alarm waits for the
 * next one, so they come at 9 in the morning even with the app closed and away from home Wi-Fi.
 * Nothing here reads SMS or mail; the reminders are only what the family added.
 */
object Bills {
    private const val CH = "bills"
    private const val PREFS = "bills"
    private const val STALE_MS = 18 * 3600_000L
    private const val NOTIF_BASE = 7800

    private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private fun items(c: Context): List<JSONObject> = runCatching {
        val a = JSONArray(prefs(c).getString("items", "[]"))
        (0 until a.length()).mapNotNull { a.optJSONObject(it) }
    }.getOrDefault(emptyList())
    private fun shown(c: Context): JSONObject = runCatching { JSONObject(prefs(c).getString("shown", "{}")!!) }.getOrDefault(JSONObject())
    private fun notifId(bid: String) = NOTIF_BASE + (bid.hashCode() and 0x7fffffff) % 150

    private fun channel(c: Context) {
        val nm = c.getSystemService(NotificationManager::class.java) ?: return
        if (nm.getNotificationChannel(CH) != null) return
        nm.createNotificationChannel(NotificationChannel(CH, "Bill reminders", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Electricity, recharges, rent and other bills your family added in DropWave"
        })
    }

    /** New reminders from the page (the whole list replaces the old one). */
    fun schedule(c: Context, list: JSONArray) {
        val now = System.currentTimeMillis()
        val keep = JSONArray()
        val dueNow = mutableSetOf<String>()
        for (i in 0 until minOf(list.length(), 400)) {
            val o = list.optJSONObject(i) ?: continue
            val at = o.optLong("at")
            if (at <= 0 || at < now - STALE_MS || o.optString("key").isEmpty()) continue
            keep.put(JSONObject().put("key", o.optString("key").take(80)).put("at", at).put("bid", o.optString("bid").take(30))
                .put("title", o.optString("title").take(120)).put("text", o.optString("text").take(160)))
            if (at <= now) dueNow.add(o.optString("bid"))
        }
        // A reminder already on screen for a bill that's now paid (or moved) goes away.
        val posted = prefs(c).getStringSet("posted", emptySet()).orEmpty()
        val nm = NotificationManagerCompat.from(c)
        for (bid in posted) if (bid !in dueNow) nm.cancel(notifId(bid))
        prefs(c).edit().putString("items", keep.toString()).putStringSet("posted", posted.filter { it in dueNow }.toSet()).apply()
        arm(c)
    }

    /** Sets the alarm for the next reminder (or shows what is due now). */
    fun arm(c: Context) {
        val now = System.currentTimeMillis()
        val seen = shown(c)
        val waiting = items(c).filter { !seen.has(it.optString("key")) && it.optLong("at") > now - STALE_MS }
        if (waiting.any { it.optLong("at") <= now }) { fire(c); return }
        val next = waiting.minOfOrNull { it.optLong("at") } ?: return
        runCatching {
            val am = c.getSystemService(AlarmManager::class.java) ?: return
            // Inexact is fine for "around 9 in the morning", and needs no special permission.
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pending(c))
        }.onFailure { Log.w(TAG, "bills alarm: ${it.message}") }
    }

    private fun pending(c: Context) = PendingIntent.getBroadcast(c, 7800, Intent(c, BillsAlarm::class.java).setAction("com.dropwave.app.BILLS"),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    /** Shows the reminders that are due: one per bill (the newest), each once. */
    fun fire(c: Context) {
        val now = System.currentTimeMillis()
        val seen = shown(c)
        val due = items(c).filter { it.optLong("at") <= now + 60_000 && it.optLong("at") > now - STALE_MS && !seen.has(it.optString("key")) }
        if (due.isNotEmpty()) {
            channel(c)
            val newest = due.groupBy { it.optString("bid") }.mapValues { (_, v) -> v.maxBy { it.optLong("at") } }
            val posted = prefs(c).getStringSet("posted", emptySet()).orEmpty().toMutableSet()
            for ((bid, a) in newest) {
                runCatching {
                    Notifs.post(c, notifId(bid), NotificationCompat.Builder(c, CH)
                        .setSmallIcon(R.drawable.ic_stat_dropwave)
                        .setContentTitle("🧾 ${a.optString("title")}")
                        .setContentText(a.optString("text"))
                        .setCategory(NotificationCompat.CATEGORY_REMINDER)
                        .setPriority(NotificationCompat.PRIORITY_HIGH)
                        .setAutoCancel(true)
                        .setContentIntent(Notifs.openApp(c)))
                    posted.add(bid)
                }
            }
            for (a in due) seen.put(a.optString("key"), now)
            // Forget keys older than two weeks.
            seen.keys().asSequence().toList().forEach { k -> if (now - seen.optLong(k) > 14 * 86_400_000L) seen.remove(k) }
            prefs(c).edit().putString("shown", seen.toString()).putStringSet("posted", posted).apply()
        }
        arm(c)
    }
}

/** The alarm, and a phone restart (alarms don't survive one). */
class BillsAlarm : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        when (i.action) {
            Intent.ACTION_BOOT_COMPLETED, "android.intent.action.QUICKBOOT_POWERON", Intent.ACTION_MY_PACKAGE_REPLACED -> Bills.arm(c)
            else -> Bills.fire(c)
        }
    }
}
