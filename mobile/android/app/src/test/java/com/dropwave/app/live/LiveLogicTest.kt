package com.dropwave.app.live

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LiveLogicTest {
    @Test fun addresses() {
        assertNull(LiveLogic.problem("rtmps://a.rtmps.youtube.com/live2", "abcd-efgh"))
        assertNull(LiveLogic.problem("srt://host.example:9000", ""))
        for ((u, k) in listOf("https://youtube.com" to "k", "rtmp://" to "k", "rtmps://a.rtmps.youtube.com/live2" to "", "rtmps://a.rtmps.youtube.com/live2" to "ab cd", "rtmp://host" to "k", "srt://host" to "")) assertNotNull("$u $k", LiveLogic.problem(u, k))
        assertEquals("rtmps://a.rtmps.youtube.com/live2/abcd", LiveLogic.endpoint(" rtmps://a.rtmps.youtube.com/live2/ ", " abcd "))
        assertEquals("rtmps://live-api-s.facebook.com:443/rtmp/FB-1?s_bl=1&a=b", LiveLogic.endpoint("rtmps://live-api-s.facebook.com:443/rtmp/", "FB-1?s_bl=1&a=b"))
        assertEquals("srt://h:9000", LiveLogic.endpoint("srt://h:9000", ""))
    }
    /** What the streaming library makes of our addresses is what the platform receives. */
    @Test fun platformsGetTheRightAppAndKey() {
        for ((url, key, app) in listOf(Triple("rtmps://a.rtmps.youtube.com/live2", "ab12-cd34", "live2"), Triple("rtmp://live.twitch.tv/app", "live_1_x", "app"), Triple("rtmps://live-api-s.facebook.com:443/rtmp/", "FB-1-0-Ab?s_bl=1&s_sw=0", "rtmp"))) {
            val p = com.pedro.common.UrlParser.parse(LiveLogic.endpoint(url, key), arrayOf("rtmp", "rtmps"))
            assertEquals(app, p.getAppName()); assertEquals(key, p.getStreamName())
        }
    }
    @Test fun keysStayHidden() { assertEquals("••••wxyz", LiveLogic.masked("abcd-efgh-wxyz")); assertEquals("••••", LiveLogic.masked("abc")) }
    @Test fun bitrateFallsFastAndRisesSlowly() {
        var b = 4_000_000
        b = LiveLogic.nextBitrate(b, 4_000_000, true, 0); assertEquals(2_800_000, b)
        assertEquals(b, LiveLogic.nextBitrate(b, 4_000_000, false, 3))
        repeat(20) { b = LiveLogic.nextBitrate(b, 4_000_000, true, 0) }; assertEquals(400_000, b)
        repeat(40) { b = LiveLogic.nextBitrate(b, 4_000_000, false, 8) }; assertEquals(4_000_000, b)
    }
    @Test fun chat() {
        val yt = "https://www.youtube.com/live_chat?is_popout=1&v=dQw4w9WgXcQ"
        for (l in listOf("https://youtube.com/watch?v=dQw4w9WgXcQ&t=1", "youtu.be/dQw4w9WgXcQ?si=x", "https://www.youtube.com/live/dQw4w9WgXcQ", "https://studio.youtube.com/video/dQw4w9WgXcQ/livestreaming")) assertEquals(l, yt, LiveLogic.chatPage(l))
        assertEquals("https://www.twitch.tv/popout/asha_plays/chat?popout=", LiveLogic.chatPage("twitch.tv/asha_plays"))
        assertEquals("https://kick.com/popout/asha/chat", LiveLogic.chatPage("https://kick.com/asha"))
        for (l in listOf("", "https://evil.example/watch?v=dQw4w9WgXcQ", "https://youtube.com.evil.example/live/dQw4w9WgXcQ", "javascript:alert(1)", "https://youtube.com/watch?v=<script>")) assertNull(l, LiveLogic.chatPage(l))
    }
    @Test fun clock() { assertEquals("0:05", LiveLogic.clock(5)); assertEquals("1:01:01", LiveLogic.clock(3661)); assertTrue(LiveLogic.suggested(1080, 60) > LiveLogic.suggested(720, 30)) }
}
