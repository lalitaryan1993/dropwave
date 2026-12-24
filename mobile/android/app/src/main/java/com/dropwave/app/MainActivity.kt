package com.dropwave.app

import android.os.Bundle
import com.getcapacitor.BridgeActivity
import com.dropwave.app.music.MusicPlugin

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(DropWavePlugin::class.java) // must be registered before the bridge starts
        registerPlugin(MusicPlugin::class.java) // Music section: the phone's own library
        super.onCreate(savedInstanceState)
        // HTTPS to paired PCs: accept their pinned self-signed certificates, nothing else.
        bridge.webViewClient = PinningWebViewClient(bridge)
        // Keep the page's renderer as important as the app (which runs a foreground service), so it
        // keeps answering the PC while the phone is locked or another app is on screen.
        bridge.webView.setRendererPriorityPolicy(android.webkit.WebView.RENDERER_PRIORITY_IMPORTANT, false)
        // On a TV, a screen that arrives plays with its sound straight away.
        bridge.webView.settings.mediaPlaybackRequiresUserGesture = false
        // On a TV, open the TV screen straight away. (index.html also sends a TV there, but only
        // after building the whole phone page, which a slow TV shows for several seconds.)
        if (isTv()) {
            if (android.os.Build.VERSION.SDK_INT >= 27) setTurnScreenOn(true) // a screen or announcement arrives while the screensaver is on
            bridge.webView.setBackgroundColor(0xFF07080D.toInt()) // dark while it loads, not a white flash
            bridge.webView.loadUrl(bridge.localUrl.trimEnd('/') + "/tvhome.html")
        }
        notifTapped(intent)
        openTapped(intent)
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        notifTapped(intent)
        openTapped(intent)
    }

    /** The Scan code tile or shortcut: open the scanner in the page. */
    private fun openTapped(i: android.content.Intent?) {
        if (i?.getStringExtra("open") == "music") {
            // The music notification: show the Music page (unless it's already open).
            i.removeExtra("open")
            bridge?.webView?.post { bridge.webView.evaluateJavascript("if(!/music[.]html/.test(location.pathname)) location.href='music.html'", null) }
            return
        }
        if (i?.getStringExtra("open") != "codes") return
        i.removeExtra("open")
        android.util.Log.i(TAG, "open: code scanner")
        DropWavePlugin.openCodes()
    }

    /** "Answer" on the ringing call notification opened the app: tell the page to answer. */
    private fun notifTapped(i: android.content.Intent?) {
        val id = i?.getStringExtra("notifId") ?: return
        val action = i.getStringExtra("notifAction") ?: return
        i.removeExtra("notifId"); i.removeExtra("notifAction") // only once, not again on rotation
        Notifs.cancel(this, id)
        DropWavePlugin.fireAction(id, action)
    }

    private fun isTv(): Boolean {
        val ui = getSystemService(android.content.Context.UI_MODE_SERVICE) as android.app.UiModeManager
        return ui.currentModeType == android.content.res.Configuration.UI_MODE_TYPE_TELEVISION ||
            packageManager.hasSystemFeature("android.software.leanback")
    }

    // DropWave TV: knows when it's on screen, to come forward when a screen arrives.
    override fun onResume() {
        super.onResume(); TvHost.visible = true
        // Coming back from Android's own screens (a permission box, "All files access", Settings) doesn't
        // hide the page, so the page never hears "visible" and keeps showing "not allowed" until it's
        // reopened. Tell every page once more, unless the WebView just said it itself.
        bridge?.webView?.postDelayed({ bridge?.webView?.evaluateJavascript(RESUMED_JS, null) }, 450)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        bridge?.webView?.postDelayed({ bridge?.webView?.evaluateJavascript(RESUMED_JS, null) }, 150)
    }

    companion object {
        private const val RESUMED_JS = "(function(){var d=document;if(!window.__dwVis){window.__dwVis=1;d.addEventListener('visibilitychange',function(e){if(e.isTrusted)window.__dwVisAt=Date.now()},true)}" +
            "if(d.hidden||Date.now()-(window.__dwVisAt||0)<700)return;window.__dwVisAt=Date.now();d.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('dwresume'))})()"
    }
    override fun onPause() { TvHost.visible = false; super.onPause() }
    override fun onDestroy() { TvHost.pageReady = false; super.onDestroy() }
}
