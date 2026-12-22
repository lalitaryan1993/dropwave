package com.dropwave.app.live

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.dropwave.app.BuildConfig
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * What Go live remembers on this phone. Stream keys are sealed with a key that never leaves Android's
 * keystore; the page only ever gets their last 4 characters.
 */
class LiveStore(private val ctx: Context) {
    data class Target(val id: String, val kind: String, val name: String, val url: String, val key: String, val on: Boolean)

    private val prefs = ctx.getSharedPreferences("live", Context.MODE_PRIVATE)
    private val logoFile = File(ctx.filesDir, "live-logo.png")

    // ---------- settings ----------

    fun settings(): JSONObject {
        val saved = runCatching { JSONObject(prefs.getString("settings", "{}")!!) }.getOrDefault(JSONObject())
        val o = JSONObject(DEFAULTS)
        for (k in o.keys().asSequence().toList()) if (saved.has(k)) o.put(k, saved.get(k))
        return o.put("logo", logoFile.exists())
    }

    /** Only known settings, only sane values. */
    fun change(patch: JSONObject): JSONObject {
        val now = settings()
        for (k in patch.keys()) {
            if (!now.has(k) || k == "logo") continue
            val v = patch.get(k)
            when (k) {
                "height" -> (v as? Number)?.toInt()?.takeIf { it in listOf(480, 720, 1080) }?.let { now.put(k, it) }
                "fps" -> (v as? Number)?.toInt()?.takeIf { it == 30 || it == 60 }?.let { now.put(k, it) }
                "kbps" -> (v as? Number)?.toInt()?.let { now.put(k, it.coerceIn(500, 12000)) }
                "micGain", "gameGain" -> (v as? Number)?.toDouble()?.let { now.put(k, it.coerceIn(0.0, 2.0)) }
                "wait" -> (v as? Number)?.toInt()?.let { now.put(k, it.coerceIn(0, 60)) }
                else -> if (v is Boolean == now.get(k) is Boolean) now.put(k, if (v is String) v.take(200) else v)
            }
        }
        prefs.edit().putString("settings", now.toString()).apply()
        return now
    }

    fun logo(): Bitmap? = if (logoFile.exists()) BitmapFactory.decodeFile(logoFile.path) else null
    fun setLogo(b: Bitmap?) { if (b == null) logoFile.delete() else logoFile.outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) } }

    // ---------- platforms ----------

    fun targets(): List<Target> {
        val a = runCatching { JSONArray(prefs.getString("targets", "[]")) }.getOrDefault(JSONArray())
        return (0 until a.length()).map { a.getJSONObject(it) }.map {
            val url = it.getString("url").let { u -> if (u == "rtmp://live.twitch.tv/app") TWITCH else u } // (test versions saved the unencrypted one)
            Target(it.getString("id"), it.getString("kind"), it.getString("name"), url, open(it.optString("key")), it.optBoolean("on", true) && allowed(url))
        }
    }
    /** The Play build streams over the internet only encrypted. */
    private fun allowed(url: String) = LiveLogic.problem(url, "x", BuildConfig.PLAY) == null
    private fun save(list: List<Target>) {
        val a = JSONArray()
        for (t in list) a.put(JSONObject().put("id", t.id).put("kind", t.kind).put("name", t.name).put("url", t.url).put("key", seal(t.key)).put("on", t.on))
        prefs.edit().putString("targets", a.toString()).apply()
    }

    /** Adds or changes one. An empty key keeps the saved one. Throws with words for the user. */
    fun put(o: JSONObject) {
        val list = targets().toMutableList()
        val i = list.indexOfFirst { it.id == o.optString("id") }
        val old = list.getOrNull(i)
        val url = o.optString("url").trim()
        val typed = o.optString("key").trim()
        // A saved key goes only to the server it was saved for.
        val key = typed.ifEmpty { if (old != null && old.url == url) old.key else "" }
        LiveLogic.problem(url, key, BuildConfig.PLAY)?.let { throw IllegalArgumentException(it) }
        val t = Target(old?.id ?: UUID.randomUUID().toString(), o.optString("kind", "custom").take(20), o.optString("name").trim().take(40).ifEmpty { "My server" }, url, key, true)
        if (i >= 0) list[i] = t else {
            if (list.size >= 12) throw IllegalArgumentException("That’s a lot of platforms. Remove one first.")
            list += if (list.count { it.on } >= LiveLogic.MAX_TARGETS) t.copy(on = false) else t
        }
        save(list)
    }
    fun remove(id: String) = save(targets().filter { it.id != id })
    fun turn(id: String, on: Boolean) {
        val list = targets()
        if (on) list.find { it.id == id }?.let { t -> LiveLogic.problem(t.url, "x", BuildConfig.PLAY)?.let { throw IllegalArgumentException(it) } }
        if (on && list.count { it.on && it.id != id } >= LiveLogic.MAX_TARGETS) throw IllegalArgumentException("Up to ${LiveLogic.MAX_TARGETS} at the same time")
        save(list.map { if (it.id == id) it.copy(on = on) else it })
    }

    // ---------- sealing ----------

    private fun secret(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
        }.generateKey()
    }
    private fun seal(s: String): String {
        if (s.isEmpty()) return ""
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, secret()) }
        return Base64.encodeToString(c.iv + c.doFinal(s.toByteArray()), Base64.NO_WRAP)
    }
    private fun open(s: String): String = if (s.isEmpty()) "" else runCatching {
        val b = Base64.decode(s, Base64.NO_WRAP)
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, secret(), GCMParameterSpec(128, b, 0, 12)) }
        String(c.doFinal(b, 12, b.size - 12))
    }.getOrDefault("") // (restored to another phone: the key has to be pasted again)

    companion object {
        private const val TWITCH = "rtmps://ingest.global-contribute.live-video.net:443/app"
        private const val ALIAS = "dropwave-live"
        private const val DEFAULTS = """{"portrait":true,"height":720,"fps":30,"kbps":2500,"auto":true,"record":true,"look":"none","steady":true,
            "title":"","sub":"","corner":"bottom","micGain":1.0,"gameGain":1.0,"link":"","chat":false,"wait":5,"bubble":false,"logo":false}"""
    }
}
