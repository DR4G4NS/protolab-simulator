package com.protolab.simulator

import android.content.ClipData
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.Keep
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

@Keep
class ProtoLabBridge(private val activity: MainActivity) {
    private val io = Executors.newSingleThreadExecutor()
    private val haptics = HapticEngine(activity)
    private var page: WebView? = null
    private data class Request(val view: WebView, val id: String)
    private data class Save(val request: Request, val content: String, val encoding: String)
    private var saving: Save? = null
    private var opening: Request? = null
    private var choosing: ValueCallback<Array<Uri>>? = null

    private fun reply(request: Request, payload: JSONObject? = null, error: String? = null) {
        activity.runOnUiThread {
            if (page !== request.view) return@runOnUiThread
            val args = listOf(JSONObject.quote(request.id), (error == null).toString(),
                payload?.toString() ?: "null", error?.let(JSONObject::quote) ?: "null")
            request.view.evaluateJavascript("window.__protolabNativeCallback?.(${args.joinToString(",")})", null)
        }
    }

    private fun document(id: String, action: (Request) -> Unit) = activity.runOnUiThread {
        val request = Request(page ?: return@runOnUiThread, id)
        try { action(request) } catch (e: Exception) { reply(request, error = e.message ?: "Document unavailable") }
    }

    private val maxExportBytes = 16 * 1024 * 1024

    // Bound the bridge argument before retaining it in a UI or I/O runnable.
    private fun fitsExport(content: String, encoding: String): Boolean {
        if (content.length > maxExportBytes || encoding !in setOf("utf8", "base64")) return false
        var count = 0
        var index = 0
        while (index < content.length) {
            val cp = content.codePointAt(index)
            count += when { cp <= 0x7f -> 1; cp <= 0x7ff -> 2; cp <= 0xffff -> 3; else -> 4 }
            if (count > maxExportBytes) return false
            index += Character.charCount(cp)
        }
        return true
    }

    private fun pruneShares() {
        val cutoff = System.currentTimeMillis() - 3600000L
        val dir = File(activity.cacheDir, "shared")
        dir.listFiles()?.forEach { entry ->
            if (entry.isDirectory) {
                entry.listFiles()?.filter { it.isFile && it.lastModified() < cutoff }?.forEach { it.delete() }
                entry.delete() // succeeds only when empty
            } else if (entry.lastModified() < cutoff) entry.delete()
        }
    }

    init { io.execute { pruneShares() } }

    private fun bytes(content: String, encoding: String) = when (encoding) {
        "utf8" -> content.toByteArray(Charsets.UTF_8)
        "base64" -> Base64.decode(content, Base64.DEFAULT)
        else -> error("Unsupported encoding")
    }

    private fun safeName(name: String): String = name.replace(Regex("""[^\p{L}\p{N}._ -]"""), "_")
        .trim(' ', '.').take(120).ifEmpty { "document" }

    // CreateDocument fixes the MIME in its constructor. Delegate per launch while
    // keeping a single ActivityResult registration across the activity lifecycle.
    private val create = activity.registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val save = saving ?: return@registerForActivityResult
        saving = null
        val uri = result.data?.data
        if (result.resultCode != android.app.Activity.RESULT_OK || uri == null) reply(save.request, error = "cancelled")
        else io.execute {
            try {
                val data = bytes(save.content, save.encoding)
                requireNotNull(activity.contentResolver.openOutputStream(uri, "wt")).use { it.write(data) }
                reply(save.request)
            } catch (e: Exception) { reply(save.request, error = e.message ?: "Write failed") }
        }
    }

    private val open = activity.registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        val request = opening ?: return@registerForActivityResult
        opening = null
        if (uri == null) reply(request, error = "cancelled")
        else io.execute {
            try {
                val resolver = activity.contentResolver
                val name = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                    if (it.moveToFirst()) it.getString(0) else null
                } ?: "document.json"
                val content = requireNotNull(resolver.openInputStream(uri)).use { stream ->
                    val limit = 5 * 1024 * 1024
                    val buffer = ByteArray(8192)
                    val output = java.io.ByteArrayOutputStream()
                    while (true) {
                        val n = stream.read(buffer, 0, minOf(buffer.size, limit - output.size() + 1))
                        if (n < 0) break
                        require(n <= limit - output.size()) { "Documento demasiado grande (máx. 5 MB)" }
                        output.write(buffer, 0, n)
                    }
                    output.toString("UTF-8")
                }
                reply(request, JSONObject().put("name", name).put("content", content))
            } catch (e: Exception) { reply(request, error = e.message ?: "Read failed") }
        }
    }

    private val files = activity.registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val intent = result.data
        val clip = intent?.clipData
        val uris = if (result.resultCode != android.app.Activity.RESULT_OK) null
            else if (clip != null) Array(clip.itemCount) { clip.getItemAt(it).uri }
            else intent?.data?.let { arrayOf(it) }
        choosing?.onReceiveValue(uris?.filter { it.scheme == "content" && it.authority != "${activity.packageName}.fileprovider" }?.toTypedArray())
        choosing = null
    }

    fun choose(callback: ValueCallback<Array<Uri>>, params: WebChromeClient.FileChooserParams): Boolean {
        if (choosing != null) { callback.onReceiveValue(null); return true }
        choosing = callback
        try {
            files.launch(params.createIntent().putExtra(Intent.EXTRA_ALLOW_MULTIPLE,
                params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE))
        } catch (_: android.content.ActivityNotFoundException) { choosing = null; callback.onReceiveValue(null) }
        return true
    }

    fun bind(view: WebView?) { page = view }
    fun resetPendingRequests() {
        page = null
        saving = null
        opening = null
        choosing?.onReceiveValue(null)
        choosing = null
    }
    fun close() { resetPendingRequests(); io.shutdown() }

    @JavascriptInterface fun haptic(kind: String) = activity.runOnUiThread { haptics.play(kind) }

    @JavascriptInterface fun saveDocument(id: String, filename: String, mime: String, content: String, encoding: String) =
        if (!fitsExport(content, encoding)) document(id) { reply(it, error = "Documento demasiado grande (máx. 16 MB)") }
        else document(id) { request ->
            check(saving == null) { "Save already in progress" }
            val intent = ActivityResultContracts.CreateDocument(mime).createIntent(activity, safeName(filename))
            saving = Save(request, content, encoding)
            try { create.launch(intent) } catch (e: Exception) { saving = null; throw e }
        }

    @JavascriptInterface fun openDocument(id: String, mime: String) = document(id) { request ->
        check(opening == null) { "Open already in progress" }
        opening = request
        try { open.launch(arrayOf(mime, "application/json", "text/plain", "*/*").distinct().toTypedArray()) }
        catch (e: Exception) { opening = null; throw e }
    }

    @JavascriptInterface fun shareDocument(id: String, filename: String, mime: String, content: String, encoding: String, title: String) =
        if (!fitsExport(content, encoding)) document(id) { reply(it, error = "Documento demasiado grande (máx. 16 MB)") }
        else document(id) { request ->
            io.execute {
                try {
                    pruneShares()
                    val dir = File(activity.cacheDir, "shared/${java.util.UUID.randomUUID()}")
                    check(dir.mkdirs())
                    val file = File(dir, safeName(filename))
                    file.writeBytes(bytes(content, encoding))
                    val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", file)
                    activity.runOnUiThread {
                        if (page !== request.view) return@runOnUiThread
                        try {
                            val send = Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, uri)
                                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                            send.clipData = ClipData.newRawUri(filename, uri)
                            activity.startActivity(Intent.createChooser(send, title))
                            reply(request)
                        } catch (e: Exception) { reply(request, error = e.message ?: "Share unavailable") }
                    }
                } catch (e: Exception) { reply(request, error = e.message ?: "Share failed") }
            }
        }

    @JavascriptInterface fun setKeepScreenOn(running: Boolean) = activity.runOnUiThread { activity.keepScreen(running) }
    @JavascriptInterface fun setTheme(theme: String) = activity.runOnUiThread { activity.applyTheme(theme) }
    @JavascriptInterface fun setCanHandleBack(active: Boolean) = activity.runOnUiThread { activity.setWebBack(active) }
}
