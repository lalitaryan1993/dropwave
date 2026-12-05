package com.dropwave.app

import android.app.Activity
import com.getcapacitor.JSObject
import com.google.android.play.core.appupdate.AppUpdateManager
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.InstallStateUpdatedListener
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.InstallStatus
import com.google.android.play.core.install.model.UpdateAvailability

/**
 * Google Play build: updates through Play's in-app update screen. "Flexible" downloads in the
 * background while the app is used, then asks to restart; "immediate" is Play's full-screen update.
 * Progress goes to the page as "appUpdate" events. (The GitHub build has its own StoreUpdate.)
 */
object StoreUpdate {
    private const val REQ = 4711
    private var mgr: AppUpdateManager? = null
    private var listening = false

    private fun manager(a: Activity) = mgr ?: AppUpdateManagerFactory.create(a.applicationContext).also { mgr = it }

    private val listener = InstallStateUpdatedListener { st ->
        val name = when (st.installStatus()) {
            InstallStatus.PENDING -> "pending"
            InstallStatus.DOWNLOADING -> "downloading"
            InstallStatus.DOWNLOADED -> "downloaded"
            InstallStatus.INSTALLING -> "installing"
            InstallStatus.INSTALLED -> "installed"
            InstallStatus.FAILED -> "failed"
            InstallStatus.CANCELED -> "cancelled"
            else -> "unknown"
        }
        DropWavePlugin.emitOnly("appUpdate", JSObject().put("status", name)
            .put("done", st.bytesDownloaded()).put("total", st.totalBytesToDownload()))
    }

    fun check(a: Activity, cb: (JSObject) -> Unit) {
        manager(a).appUpdateInfo
            .addOnSuccessListener { info ->
                val av = info.updateAvailability()
                cb(JSObject().put("source", "play")
                    .put("available", av == UpdateAvailability.UPDATE_AVAILABLE || av == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS)
                    .put("inProgress", av == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS)
                    .put("downloaded", info.installStatus() == InstallStatus.DOWNLOADED)
                    .put("versionCode", info.availableVersionCode())
                    .put("staleDays", info.clientVersionStalenessDays() ?: -1)
                    .put("priority", info.updatePriority())
                    .put("flexible", info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE))
                    .put("immediate", info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE)))
            }
            .addOnFailureListener { e ->
                // Installed from somewhere other than Play (adb, GitHub APK): Play can't update it.
                cb(JSObject().put("source", "play").put("available", false).put("error", e.message ?: "Google Play couldn't be reached"))
            }
    }

    fun start(a: Activity, immediate: Boolean, cb: (JSObject) -> Unit) {
        val m = manager(a)
        if (!listening) { m.registerListener(listener); listening = true }
        m.appUpdateInfo
            .addOnSuccessListener { info ->
                val type = if (immediate) AppUpdateType.IMMEDIATE else AppUpdateType.FLEXIBLE
                if (!info.isUpdateTypeAllowed(type)) { cb(JSObject().put("ok", false).put("error", "Google Play doesn't offer this update right now")); return@addOnSuccessListener }
                @Suppress("DEPRECATION")
                val started = m.startUpdateFlowForResult(info, a, AppUpdateOptions.newBuilder(type).build(), REQ)
                cb(JSObject().put("ok", started))
            }
            .addOnFailureListener { e -> cb(JSObject().put("ok", false).put("error", e.message ?: "Google Play couldn't be reached")) }
    }

    /** After a flexible download: install it now (the app restarts). */
    fun complete(a: Activity) { manager(a).completeUpdate() }
}
