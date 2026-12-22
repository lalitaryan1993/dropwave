package com.dropwave.app.live

import java.net.URI
import java.net.URLDecoder

/** The rules of Go live that need no phone: addresses, bitrates, chat pages. (LiveLogicTest) */
object LiveLogic {
    const val MAX_TARGETS = 4
    private val SCHEMES = setOf("rtmp", "rtmps", "srt")

    /** Null when the address is fine, else what to tell the user. [encrypted]: over the internet only rtmps (the Play build promises it). */
    fun problem(url: String, key: String, encrypted: Boolean = false): String? {
        val u = runCatching { URI(url.trim()) }.getOrNull()
        if (u == null || u.scheme?.lowercase() !in SCHEMES || u.host.isNullOrBlank()) return "The server address starts with rtmps://, rtmp:// or srt://"
        if (encrypted && u.scheme.lowercase() != "rtmps" && !atHome(u.host)) return "This address is not encrypted. Use one that starts with rtmps://"
        if (u.scheme.lowercase() == "srt") return if (u.port <= 0) "An SRT address needs a port, like srt://host:9000" else null
        if (key.isBlank()) return "Paste the stream key"
        if (key.any { it.isWhitespace() }) return "The stream key has a space in it. Copy it again."
        if (u.path.isNullOrBlank() || u.path == "/") return "The server address is not complete. Copy it again."
        return null
    }

    /** An address on the user's own network. Only literal addresses and .local names: anything else could be on the internet. */
    fun atHome(host: String): Boolean {
        val h = host.lowercase()
        if (h == "localhost" || h.endsWith(".local")) return true
        val p = h.split('.').map { it.toIntOrNull() ?: return false }
        if (p.size != 4 || p.any { it !in 0..255 }) return false
        return p[0] == 10 || p[0] == 127 || (p[0] == 192 && p[1] == 168) || (p[0] == 172 && p[1] in 16..31) || (p[0] == 169 && p[1] == 254)
    }

    fun isSrt(url: String) = url.trim().startsWith("srt:", true)

    /** The full address to publish to. */
    fun endpoint(url: String, key: String): String {
        val base = url.trim()
        if (key.isBlank()) return base
        return base.trimEnd('/') + "/" + key.trim().trimStart('/')
    }

    /** What the page may show of a key. */
    fun masked(key: String) = if (key.length < 8) "••••" else "••••" + key.takeLast(4)

    /** Suggested video bitrate (kbit/s): about what YouTube and Twitch ask for with H.264. */
    fun suggested(height: Int, fps: Int): Int = when {
        height >= 1080 -> if (fps > 30) 6000 else 4500
        height >= 720 -> if (fps > 30) 4000 else 2500
        else -> 1200
    }

    /** Down fast when the network chokes, up again slowly once it has been calm for a while. */
    fun nextBitrate(now: Int, max: Int, congested: Boolean, calmSeconds: Int): Int {
        val floor = minOf(max, 400_000)
        return when {
            congested -> maxOf(floor, (now * 0.7).toInt())
            calmSeconds >= 8 && now < max -> minOf(max, (now * 1.15).toInt())
            else -> now
        }
    }

    /** The public chat page for a live link, or null. Never carries a stream key. */
    fun chatPage(link: String): String? {
        val u = runCatching { URI(link.trim().let { if (it.contains("://")) it else "https://$it" }) }.getOrNull() ?: return null
        val host = u.host?.lowercase()?.removePrefix("www.")?.removePrefix("m.") ?: return null
        val parts = (u.path ?: "").split('/').filter { it.isNotBlank() }
        val id = Regex("^[A-Za-z0-9_-]{6,20}$"); val name = Regex("^[A-Za-z0-9_-]{2,40}$")
        val video = when (host) {
            "youtu.be" -> parts.firstOrNull()
            "youtube.com", "studio.youtube.com" -> if (parts.firstOrNull() in setOf("live", "shorts", "video")) parts.getOrNull(1)
                else (u.rawQuery ?: "").split('&').firstOrNull { it.startsWith("v=") }?.drop(2)?.let { URLDecoder.decode(it, "UTF-8") }
            else -> null
        }
        if (video != null) return if (id.matches(video)) "https://www.youtube.com/live_chat?is_popout=1&v=$video" else null
        val who = parts.firstOrNull()?.takeIf { name.matches(it) } ?: return null
        return when (host) {
            "twitch.tv" -> "https://www.twitch.tv/popout/$who/chat?popout="
            "kick.com" -> "https://kick.com/popout/$who/chat"
            else -> null
        }
    }

    fun clock(seconds: Long): String {
        val h = seconds / 3600; val m = seconds % 3600 / 60; val s = seconds % 60
        return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
    }
}
