package com.dropwave.app

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * "My documents" (Exam forms): Aadhaar, marksheets, certificates kept on this phone only.
 *  - Files and the list (names, thumbnails) are encrypted with AES-GCM; the key lives in the Android
 *    Keystore and never leaves it. They sit in noBackupFilesDir, so they are not in cloud backups.
 *  - Nothing can be read until the user unlocks with the fingerprint (or face / the phone's screen
 *    lock). An unlock lasts while the user keeps using it, and ends after 3 idle minutes, when the
 *    page locks it, or when the app goes to the background. Copies made for Open / Share are
 *    removed after 15 minutes.
 *  - Nothing here sends anything anywhere: a document leaves only through Share / Open / Send to PC.
 */
object MyDocs {
    private const val ALIAS = "dropwave_mydocs_v1"
    private const val IDLE_MS = 3 * 60 * 1000L
    private const val MAX_BYTES = 25 * 1024 * 1024
    @Volatile private var openUntil = 0L

    private fun dir(ctx: Context) = File(ctx.noBackupFilesDir, "mydocs").apply { mkdirs() }
    private fun indexFile(ctx: Context) = File(dir(ctx), "index.bin")
    private fun shareDir(ctx: Context) = File(ctx.cacheDir, "mydocs-out")

    fun unlocked(): Boolean {
        val ok = System.currentTimeMillis() < openUntil
        if (ok) openUntil = System.currentTimeMillis() + IDLE_MS
        return ok
    }
    private fun need() { if (!unlocked()) throw IllegalStateException("My documents is locked") }

    fun lock(ctx: Context) {
        openUntil = 0L
        purge(ctx, 15 * 60 * 1000L)
    }

    /** Decrypted copies made for Open / Share: kept a little while (the other app reads them after we go to the background). */
    private fun purge(ctx: Context, olderThan: Long) {
        val now = System.currentTimeMillis()
        shareDir(ctx).listFiles()?.forEach { if (now - it.lastModified() > olderThan) it.delete() }
    }

    /** Does the phone have a screen lock (needed to protect anything)? */
    fun secure(ctx: Context) = (ctx.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).isDeviceSecure

    /** Fingerprint / face / screen lock prompt. done(null) on success, done(message) otherwise. */
    fun unlock(activity: Activity, title: String, subtitle: String, done: (String?) -> Unit) {
        if (!secure(activity)) return done("Set a screen lock (fingerprint or PIN) on this phone first")
        val b = BiometricPrompt.Builder(activity).setTitle(title).setSubtitle(subtitle)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            b.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL)
        } else {
            @Suppress("DEPRECATION") b.setDeviceCredentialAllowed(true)
        }
        val cb = object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult?) {
                openUntil = System.currentTimeMillis() + IDLE_MS
                done(null)
            }
            override fun onAuthenticationError(code: Int, msg: CharSequence?) {
                done(if (code == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED || code == BiometricPrompt.BIOMETRIC_ERROR_CANCELED) "Cancelled" else (msg?.toString() ?: "Couldn’t unlock"))
            }
        }
        activity.runOnUiThread {
            try { b.build().authenticate(CancellationSignal(), ContextCompat.getMainExecutor(activity), cb) }
            catch (e: Exception) { done(e.message ?: "Couldn’t unlock") }
        }
    }

    // ---- crypto ----

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        g.init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
        return g.generateKey()
    }
    private fun seal(plain: ByteArray): ByteArray {
        val c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.ENCRYPT_MODE, key())
        return c.iv + c.doFinal(plain) // 12-byte IV first
    }
    private fun open(sealed: ByteArray): ByteArray {
        val c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, sealed, 0, 12))
        return c.doFinal(sealed, 12, sealed.size - 12)
    }

    // ---- the list ----

    private fun readIndex(ctx: Context): JSONArray {
        val f = indexFile(ctx)
        if (!f.exists()) return JSONArray()
        return try { JSONArray(String(open(f.readBytes()), Charsets.UTF_8)) } catch (_: Exception) { JSONArray() }
    }
    private fun writeIndex(ctx: Context, a: JSONArray) {
        val tmp = File(dir(ctx), "index.tmp")
        tmp.writeBytes(seal(a.toString().toByteArray(Charsets.UTF_8)))
        tmp.renameTo(indexFile(ctx))
    }
    private fun find(a: JSONArray, id: String): Int { for (i in 0 until a.length()) if (a.getJSONObject(i).optString("id") == id) return i; return -1 }
    private fun cleanName(s: String) = s.replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]"), " ").trim().take(60).ifBlank { "Document" }

    fun list(ctx: Context): JSONArray { need(); return readIndex(ctx) }

    fun add(ctx: Context, name: String, type: String, b64: String, thumb: String): JSONObject {
        need()
        val bytes = Base64.decode(b64, Base64.DEFAULT)
        if (bytes.isEmpty() || bytes.size > MAX_BYTES) throw IllegalArgumentException("That file is too big (over 25 MB)")
        val id = ByteArray(9).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
        File(dir(ctx), "$id.bin").writeBytes(seal(bytes))
        val item = JSONObject().put("id", id).put("name", cleanName(name)).put("type", type.take(80)).put("size", bytes.size)
            .put("at", System.currentTimeMillis()).put("thumb", if (thumb.startsWith("data:image/jpeg;base64,") && thumb.length < 200_000) thumb else "")
        val a = readIndex(ctx)
        val out = JSONArray().put(item)
        for (i in 0 until a.length()) out.put(a.get(i))
        writeIndex(ctx, out)
        return item
    }

    fun get(ctx: Context, id: String): Pair<JSONObject, ByteArray> {
        need()
        val a = readIndex(ctx)
        val i = find(a, id); if (i < 0) throw IllegalArgumentException("That document is gone")
        return a.getJSONObject(i) to open(File(dir(ctx), "${id.filter { it.isLetterOrDigit() }}.bin").readBytes())
    }

    fun rename(ctx: Context, id: String, name: String) {
        need()
        val a = readIndex(ctx)
        val i = find(a, id); if (i < 0) throw IllegalArgumentException("That document is gone")
        a.getJSONObject(i).put("name", cleanName(name))
        writeIndex(ctx, a)
    }

    fun delete(ctx: Context, id: String) {
        need()
        val a = readIndex(ctx)
        val i = find(a, id); if (i < 0) return
        a.remove(i)
        writeIndex(ctx, a)
        File(dir(ctx), "${id.filter { it.isLetterOrDigit() }}.bin").delete()
    }

    /** A decrypted copy in the app cache, for another app to open or for the share sheet. Deleted on lock. */
    private fun tempCopy(ctx: Context, id: String): Pair<JSONObject, File> {
        val (item, bytes) = get(ctx, id)
        purge(ctx, 15 * 60 * 1000L)
        val type = item.optString("type")
        val ext = when { type.contains("pdf") -> ".pdf"; type.contains("png") -> ".png"; type.contains("jpeg") || type.contains("jpg") -> ".jpg"; else -> "" }
        val base = cleanName(item.optString("name"))
        val f = File(shareDir(ctx).apply { mkdirs() }, if (ext.isNotEmpty() && !base.lowercase().endsWith(ext)) base + ext else base)
        f.writeBytes(bytes)
        return item to f
    }

    fun openWith(activity: Activity, id: String) {
        val (item, f) = tempCopy(activity, id)
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", f)
        val i = Intent(Intent.ACTION_VIEW).setDataAndType(uri, item.optString("type", "*/*")).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        activity.startActivity(Intent.createChooser(i, item.optString("name")))
    }

    fun share(activity: Activity, id: String) {
        val (item, f) = tempCopy(activity, id)
        shareFile(activity, f, item.optString("type", "*/*"), item.optString("name"))
    }

    fun shareFile(activity: Activity, f: File, type: String, title: String) {
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", f)
        val i = Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        activity.startActivity(Intent.createChooser(i, title))
    }
}
