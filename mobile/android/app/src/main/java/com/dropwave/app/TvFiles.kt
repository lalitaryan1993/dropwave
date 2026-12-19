package com.dropwave.app

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.os.storage.StorageManager
import android.provider.Settings
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import java.io.File

/**
 * DropWave TV's file manager and app manager: the TV's own storage and any pen drive in it.
 * Browse, play, look at photos, install an APK, delete; see which apps take the space and remove them.
 */
object TvFiles {
    private val VIDEO = setOf("mp4", "m4v", "mkv", "webm", "mov", "avi", "ts", "m2ts", "mpg", "mpeg", "wmv", "flv", "3gp")
    private val AUDIO = setOf("mp3", "m4a", "aac", "flac", "wav", "ogg", "opus", "wma")
    private val PHOTO = setOf("jpg", "jpeg", "png", "webp", "gif", "bmp", "heic")
    private val SUBS = setOf("srt", "vtt", "ass", "ssa")

    fun kind(f: File): String = if (f.isDirectory) "folder" else when (f.extension.lowercase()) {
        in VIDEO -> "video"; in AUDIO -> "audio"; in PHOTO -> "photo"; "apk" -> "apk"
        "pdf" -> "doc"; "zip", "rar", "7z" -> "zip"; else -> "file"
    }

    fun access(ctx: Context): String = when {
        Build.VERSION.SDK_INT >= 30 -> if (Environment.isExternalStorageManager()) "all" else "none"
        ContextCompat.checkSelfPermission(ctx, Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED -> "all"
        ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED -> "read"
        else -> "none"
    }
    val askPermissions = arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.WRITE_EXTERNAL_STORAGE)
    fun allFilesIntent(ctx: Context) = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:${ctx.packageName}"))

    /** The TV's storage and pen drives, with free space. */
    fun roots(ctx: Context): JSObject {
        val out = JSArray()
        fun add(dir: File, name: String, usb: Boolean) {
            if (!dir.exists()) return
            val st = runCatching { StatFs(dir.path) }.getOrNull()
            out.put(JSObject().put("path", dir.path).put("name", name).put("usb", usb)
                .put("total", st?.totalBytes ?: 0L).put("free", st?.availableBytes ?: 0L))
        }
        val main = Environment.getExternalStorageDirectory()
        add(main, "This TV", false)
        val sm = ctx.getSystemService(StorageManager::class.java)
        for (v in sm.storageVolumes) {
            if (v.isPrimary) continue
            val dir = if (Build.VERSION.SDK_INT >= 30) v.directory else runCatching { v.javaClass.getMethod("getPathFile").invoke(v) as File }.getOrNull()
            if (dir != null && v.state == Environment.MEDIA_MOUNTED) add(dir, v.getDescription(ctx) ?: "Pen drive", true)
        }
        return JSObject().put("roots", out).put("access", access(ctx))
    }

    private fun bases(ctx: Context): List<String> = roots(ctx).getJSONArray("roots").let { r -> (0 until r.length()).map { r.getJSONObject(it).getString("path") } }

    private fun allowed(ctx: Context, f: File): Boolean {
        val p = runCatching { f.canonicalPath }.getOrNull() ?: return false
        return bases(ctx).any { b -> val cb = File(b).canonicalPath; p == cb || p.startsWith("$cb/") }
    }

    fun list(ctx: Context, path: String): JSObject {
        val dir = File(path)
        if (!allowed(ctx, dir) || !dir.isDirectory) throw IllegalArgumentException("That folder isn’t there any more")
        val files = dir.listFiles() ?: throw IllegalStateException("DropWave TV isn’t allowed to open files yet")
        val out = JSArray()
        val rank = mapOf("folder" to 0, "video" to 1, "audio" to 2, "photo" to 3, "apk" to 4)
        files.filter { !it.name.startsWith(".") }
            .sortedWith(compareBy<File>({ rank[kind(it)] ?: 5 }, { it.name.lowercase() }))
            .forEach { f ->
                val k = kind(f)
                val o = JSObject().put("name", f.name).put("path", f.path).put("type", k).put("at", f.lastModified())
                if (k == "folder") o.put("count", f.list()?.count { !it.startsWith(".") } ?: 0) else o.put("size", f.length())
                if (k == "video") {
                    val stem = f.nameWithoutExtension.lowercase()
                    val subs = JSArray()
                    files.filter { it.extension.lowercase() in SUBS && it.name.lowercase().startsWith("$stem.") }.forEach { s ->
                        subs.put(JSObject().put("path", s.path).put("lang", s.name.substring(stem.length + 1).substringBeforeLast('.', "")))
                    }
                    if (subs.length() > 0) o.put("subs", subs)
                }
                out.put(o)
            }
        return JSObject().put("items", out)
    }

    /** Deletes files and folders (only inside the TV's storage and pen drives). Returns how many and how much space came back. */
    fun delete(ctx: Context, paths: List<String>): JSObject {
        var n = 0; var bytes = 0L
        for (p in paths) {
            val f = File(p)
            if (!allowed(ctx, f) || bases(ctx).contains(f.path)) continue // never a whole drive
            val size = f.walkBottomUp().filter { it.isFile }.sumOf { it.length() }
            if (f.deleteRecursively()) { n++; bytes += size }
        }
        return JSObject().put("deleted", n).put("freed", bytes)
    }

    /** Installs an APK: Android's own installer asks the person to confirm. */
    fun installIntent(ctx: Context, path: String): Intent {
        var f = File(path)
        if (!allowed(ctx, f)) throw IllegalArgumentException("Not found")
        // A pen drive isn't shared through our FileProvider: copy the APK to the cache first.
        if (!f.canonicalPath.startsWith(Environment.getExternalStorageDirectory().canonicalPath)) {
            val c = File(ctx.cacheDir, "install.apk"); f.copyTo(c, overwrite = true); f = c
        }
        val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", f)
        return Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
    }

    /** Apps on the TV (the ones with a TV or phone launcher icon), biggest first. */
    fun apps(ctx: Context): JSObject {
        val pm = ctx.packageManager
        val seen = HashSet<String>(); val out = JSArray()
        val intents = listOf(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LEANBACK_LAUNCHER), Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER))
        val rows = mutableListOf<JSObject>()
        for (it in intents) for (ri in pm.queryIntentActivities(it, 0)) {
            val pkg = ri.activityInfo.packageName
            if (pkg == ctx.packageName || !seen.add(pkg)) continue
            runCatching {
                val pi = pm.getPackageInfo(pkg, 0); val ai = pi.applicationInfo!!
                val system = ai.flags and ApplicationInfo.FLAG_SYSTEM != 0 && ai.flags and ApplicationInfo.FLAG_UPDATED_SYSTEM_APP == 0
                val size = File(ai.sourceDir).length() + (ai.splitSourceDirs?.sumOf { s -> File(s).length() } ?: 0L)
                // The TV banner (wide, made for TV launchers) when the app has one, else its icon.
                val banner = runCatching { pm.getApplicationBanner(ai) ?: ri.activityInfo.loadBanner(pm) }.getOrNull()
                val art = picture(banner ?: ri.loadIcon(pm), if (banner != null) 320 else 128, if (banner != null) 180 else 128)
                rows.add(JSObject().put("pkg", pkg).put("name", ri.loadLabel(pm).toString()).put("version", pi.versionName ?: "")
                    .put("art", art).put("banner", banner != null)
                    .put("system", system).put("size", size).put("updated", pi.lastUpdateTime))
            }
        }
        rows.sortedByDescending { it.getLong("size") }.forEach { out.put(it) }
        val st = StatFs(Environment.getDataDirectory().path)
        return JSObject().put("apps", out).put("total", st.totalBytes).put("free", st.availableBytes)
    }

    private fun picture(d: android.graphics.drawable.Drawable, w: Int, h: Int): String = runCatching {
        val bmp = android.graphics.Bitmap.createBitmap(w, h, android.graphics.Bitmap.Config.ARGB_8888)
        val c = android.graphics.Canvas(bmp); d.setBounds(0, 0, w, h); d.draw(c)
        val out = java.io.ByteArrayOutputStream(); bmp.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out)
        "data:image/png;base64," + android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP)
    }.getOrDefault("")

    fun appIntent(ctx: Context, pkg: String, what: String): Intent? = when (what) {
        "open" -> ctx.packageManager.getLeanbackLaunchIntentForPackage(pkg) ?: ctx.packageManager.getLaunchIntentForPackage(pkg)
        "uninstall" -> Intent(Intent.ACTION_DELETE, Uri.parse("package:$pkg"))
        else -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$pkg")) // storage, clear cache, force stop
    }?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
}
