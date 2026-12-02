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

    // DropWave TV: knows when it's on screen, to come forward when a screen arrives.
    override fun onResume() { super.onResume(); TvHost.visible = true }
    override fun onPause() { TvHost.visible = false; super.onPause() }
    override fun onDestroy() { TvHost.pageReady = false; super.onDestroy() }
}
