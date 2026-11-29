package com.dropwave.app

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.net.wifi.WifiNetworkSuggestion
import android.os.Build
import android.provider.CalendarContract
import android.provider.ContactsContract
import android.provider.Settings
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import com.google.mlkit.vision.common.InputImage
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar

/** QR / barcode scanner: camera (Google's scanner), a picked photo, and acting on what was read. */
object CodeScan {
    private val SCHEMES = setOf("http", "https", "tel", "smsto", "sms", "mailto", "geo", "upi", "market")

    /** Google's scanner with every format (no camera permission needed). */
    fun scan(activity: Activity, done: (JSObject?, String?) -> Unit) {
        val opts = GmsBarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_ALL_FORMATS)
            .enableAutoZoom()
            .allowManualInput()
            .build()
        GmsBarcodeScanning.getClient(activity, opts).startScan()
            .addOnSuccessListener { done(toJson(it), null) }
            .addOnCanceledListener { done(null, "cancelled") }
            .addOnFailureListener { done(null, it.message ?: "Couldn’t open the scanner") }
    }

    /** Every code found in a picked image. */
    fun scanImage(context: Context, uri: Uri, done: (JSArray?, String?) -> Unit) {
        val image = try { InputImage.fromFilePath(context, uri) } catch (e: Exception) {
            return done(null, "Couldn’t read that photo")
        }
        val client = BarcodeScanning.getClient()
        client.process(image)
            .addOnSuccessListener { list ->
                val arr = JSArray()
                list.forEach { arr.put(toJson(it)) }
                client.close()
                done(arr, null)
            }
            .addOnFailureListener { client.close(); done(null, it.message ?: "Couldn’t read that photo") }
    }

    fun toJson(b: Barcode): JSObject {
        val o = JSObject()
        val raw = b.rawValue ?: ""
        o.put("raw", raw)
        o.put("display", b.displayValue ?: raw)
        o.put("format", formatName(b.format))
        o.put("type", typeName(b.valueType))
        b.url?.let { o.put("url", JSObject().put("title", it.title ?: "").put("url", it.url ?: "")) }
        b.wifi?.let {
            val sec = when (it.encryptionType) { Barcode.WiFi.TYPE_WPA -> "wpa"; Barcode.WiFi.TYPE_WEP -> "wep"; else -> "open" }
            o.put("wifi", JSObject().put("ssid", it.ssid ?: "").put("password", it.password ?: "").put("security", sec))
        }
        b.contactInfo?.let { c ->
            val j = JSObject()
            j.put("name", c.name?.formattedName ?: "")
            j.put("org", c.organization ?: "")
            j.put("title", c.title ?: "")
            j.put("phones", JSArray().also { a -> c.phones.forEach { p -> p.number?.let { a.put(it) } } })
            j.put("emails", JSArray().also { a -> c.emails.forEach { e -> e.address?.let { a.put(it) } } })
            j.put("urls", JSArray().also { a -> c.urls.forEach { a.put(it) } })
            j.put("addresses", JSArray().also { a -> c.addresses.forEach { ad -> a.put(ad.addressLines.joinToString(", ")) } })
            o.put("contact", j)
        }
        b.phone?.let { o.put("phone", JSObject().put("number", it.number ?: "")) }
        b.sms?.let { o.put("sms", JSObject().put("number", it.phoneNumber ?: "").put("message", it.message ?: "")) }
        b.email?.let { o.put("email", JSObject().put("address", it.address ?: "").put("subject", it.subject ?: "").put("body", it.body ?: "")) }
        b.geoPoint?.let { o.put("geo", JSObject().put("lat", it.lat).put("lng", it.lng)) }
        b.calendarEvent?.let {
            o.put("event", JSObject()
                .put("summary", it.summary ?: "").put("description", it.description ?: "").put("location", it.location ?: "")
                .put("start", dt(it.start)).put("end", dt(it.end)))
        }
        if (raw.startsWith("upi://pay", true)) {
            val u = Uri.parse(raw)
            fun q(k: String) = u.getQueryParameter(k) ?: ""
            o.put("upi", JSObject().put("pa", q("pa")).put("pn", q("pn")).put("am", q("am")).put("cu", q("cu")).put("tn", q("tn")))
            o.put("isUpi", true)
        }
        return o
    }

    private fun dt(d: Barcode.CalendarDateTime?): Any {
        d ?: return JSONObject.NULL
        return "%04d-%02d-%02dT%02d:%02d".format(d.year, d.month, d.day, d.hours, d.minutes)
    }

    private fun formatName(f: Int) = when (f) {
        Barcode.FORMAT_QR_CODE -> "qr"
        Barcode.FORMAT_EAN_13 -> "ean13"
        Barcode.FORMAT_EAN_8 -> "ean8"
        Barcode.FORMAT_UPC_A -> "upca"
        Barcode.FORMAT_UPC_E -> "upce"
        Barcode.FORMAT_CODE_128 -> "code128"
        Barcode.FORMAT_CODE_39 -> "code39"
        Barcode.FORMAT_CODE_93 -> "code93"
        Barcode.FORMAT_CODABAR -> "codabar"
        Barcode.FORMAT_ITF -> "itf"
        Barcode.FORMAT_DATA_MATRIX -> "datamatrix"
        Barcode.FORMAT_PDF417 -> "pdf417"
        Barcode.FORMAT_AZTEC -> "aztec"
        else -> "unknown"
    }

    private fun typeName(t: Int) = when (t) {
        Barcode.TYPE_URL -> "url"
        Barcode.TYPE_WIFI -> "wifi"
        Barcode.TYPE_CONTACT_INFO -> "contact"
        Barcode.TYPE_PHONE -> "phone"
        Barcode.TYPE_SMS -> "sms"
        Barcode.TYPE_EMAIL -> "email"
        Barcode.TYPE_GEO -> "geo"
        Barcode.TYPE_CALENDAR_EVENT -> "event"
        Barcode.TYPE_PRODUCT -> "product"
        Barcode.TYPE_ISBN -> "isbn"
        Barcode.TYPE_DRIVER_LICENSE -> "driver"
        Barcode.TYPE_TEXT -> "text"
        else -> "unknown"
    }

    /** Adds a Wi-Fi network. Returns null on success, or a message to show. */
    fun addWifi(activity: Activity, ssid: String, password: String, security: String): String? {
        try {
            if (Build.VERSION.SDK_INT >= 30 && security != "wep") {
                val b = WifiNetworkSuggestion.Builder().setSsid(ssid)
                if (security == "wpa" && password.isNotEmpty()) b.setWpa2Passphrase(password)
                val list = arrayListOf(b.build())
                val i = Intent(Settings.ACTION_WIFI_ADD_NETWORKS).putParcelableArrayListExtra(Settings.EXTRA_WIFI_NETWORK_LIST, list)
                activity.startActivity(i)
                return null
            }
            if (password.isNotEmpty()) {
                val cm = activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("Wi-Fi password", password))
            }
            val i = if (Build.VERSION.SDK_INT == 29) Intent(Settings.Panel.ACTION_WIFI) else Intent(Settings.ACTION_WIFI_SETTINGS)
            activity.startActivity(i)
            return if (password.isNotEmpty()) "Password copied: pick the network and paste it" else "Pick the network"
        } catch (e: Exception) {
            return "Couldn’t open Wi-Fi settings"
        }
    }

    private fun first(a: JSONArray?): String? = if (a != null && a.length() > 0) a.optString(0).ifEmpty { null } else null

    fun addContact(activity: Activity, c: JSObject): String? {
        return try {
            val i = Intent(ContactsContract.Intents.Insert.ACTION).apply {
                type = ContactsContract.RawContacts.CONTENT_TYPE
                putExtra(ContactsContract.Intents.Insert.NAME, c.optString("name"))
                first(c.optJSONArray("phones"))?.let { putExtra(ContactsContract.Intents.Insert.PHONE, it) }
                first(c.optJSONArray("emails"))?.let { putExtra(ContactsContract.Intents.Insert.EMAIL, it) }
                c.optString("org").takeIf { it.isNotEmpty() }?.let { putExtra(ContactsContract.Intents.Insert.COMPANY, it) }
                c.optString("title").takeIf { it.isNotEmpty() }?.let { putExtra(ContactsContract.Intents.Insert.JOB_TITLE, it) }
                first(c.optJSONArray("urls"))?.let { putExtra(ContactsContract.Intents.Insert.NOTES, it) }
            }
            activity.startActivity(i); null
        } catch (e: ActivityNotFoundException) { "No contacts app found" } catch (e: Exception) { "Couldn’t add the contact" }
    }

    private fun millis(s: String?): Long? {
        val m = Regex("""(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})""").find(s ?: "") ?: return null
        val (y, mo, d, h, mi) = m.destructured
        return Calendar.getInstance().apply { clear(); set(y.toInt(), mo.toInt() - 1, d.toInt(), h.toInt(), mi.toInt()) }.timeInMillis
    }

    fun addEvent(activity: Activity, e: JSObject): String? {
        return try {
            val i = Intent(Intent.ACTION_INSERT, CalendarContract.Events.CONTENT_URI).apply {
                putExtra(CalendarContract.Events.TITLE, e.optString("summary"))
                putExtra(CalendarContract.Events.DESCRIPTION, e.optString("description"))
                putExtra(CalendarContract.Events.EVENT_LOCATION, e.optString("location"))
                millis(e.optString("start"))?.let { putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, it) }
                millis(e.optString("end"))?.let { putExtra(CalendarContract.EXTRA_EVENT_END_TIME, it) }
            }
            activity.startActivity(i); null
        } catch (x: ActivityNotFoundException) { "No calendar app found" } catch (x: Exception) { "Couldn’t add the event" }
    }

    fun open(activity: Activity, uri: String): String? {
        val u = Uri.parse(uri.trim())
        if (u.scheme?.lowercase() !in SCHEMES) return "Can’t open this kind of link"
        return try {
            val i = Intent(Intent.ACTION_VIEW, u)
            activity.startActivity(if (u.scheme.equals("upi", true)) Intent.createChooser(i, "Pay with") else i)
            null
        } catch (e: ActivityNotFoundException) { "No app can open this" } catch (e: Exception) { "Couldn’t open this" }
    }
}
