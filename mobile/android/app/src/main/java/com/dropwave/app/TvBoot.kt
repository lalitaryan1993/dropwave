package com.dropwave.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** On an Android TV: be ready as DropWave TV as soon as the TV is switched on. */
class TvBoot : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        if (i.action != Intent.ACTION_BOOT_COMPLETED && i.action != "android.intent.action.QUICKBOOT_POWERON") return
        if (!c.packageManager.hasSystemFeature("android.software.leanback")) return
        runCatching { c.startForegroundService(Intent(c, KeepAliveService::class.java).putExtra("tvhost", true)) }
    }
}
