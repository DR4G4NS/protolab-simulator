package com.protolab.simulator

import android.content.Context
import android.net.Uri
import android.util.Log
import android.webkit.WebResourceResponse
import androidx.webkit.WebViewAssetLoader

class AssetHandler(context: Context) {
    companion object {
        const val HOST = "appassets.androidplatform.net"
        const val START_URL = "https://$HOST/index.html"
        fun local(uri: Uri) = uri.scheme == "https" && uri.encodedAuthority == HOST
    }

    private val assets = context.assets
    private val loader = WebViewAssetLoader.Builder().addPathHandler("/", ::serve).build()

    fun intercept(uri: Uri): WebResourceResponse =
        if (local(uri)) loader.shouldInterceptRequest(uri) ?: missing() else missing()

    private fun missing() = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), null)

    private fun serve(path: String): WebResourceResponse {
        if (path.split('/').any { it == ".." || it == "." } || '\\' in path || '\u0000' in path) return missing()
        val mime = when (path.substringAfterLast('.').lowercase()) {
            "js", "mjs" -> "application/javascript"
            "html" -> "text/html"
            "css" -> "text/css"
            "woff2" -> "font/woff2"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "json" -> "application/json"
            "wasm" -> "application/wasm"
            "txt" -> "text/plain"
            else -> "application/octet-stream"
        }
        val charset = if (mime.startsWith("text/") || mime in setOf("application/json", "application/javascript")) "utf-8" else null
        return try {
            val stream = assets.open("www/$path")
            WebResourceResponse(mime, charset, 200, "OK", mapOf("X-Content-Type-Options" to "nosniff",
                "Content-Security-Policy" to "frame-src 'none'; object-src 'none'; base-uri 'none'"), stream)
        } catch (_: java.io.IOException) {
            Log.w("ProtoLab", "Asset 404: $path")
            missing()
        }
    }
}
