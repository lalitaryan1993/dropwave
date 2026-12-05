package com.dropwave.app

import android.app.Activity
import com.getcapacitor.JSObject

/**
 * GitHub build: not installed from Google Play, so there's no Play update screen. The page checks
 * GitHub Releases itself and downloads the new APK (Android then asks to install it).
 */
object StoreUpdate {
    fun check(a: Activity, cb: (JSObject) -> Unit) { cb(JSObject().put("source", "github")) }
    fun start(a: Activity, immediate: Boolean, cb: (JSObject) -> Unit) { cb(JSObject().put("ok", false).put("error", "Use the GitHub download")) }
    fun complete(a: Activity) {}
}
