package com.protolab.simulator

import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.os.Bundle
import android.util.Log
import android.webkit.*
import android.view.WindowManager
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : ComponentActivity() {
    private lateinit var root: FrameLayout
    private lateinit var web: WebView
    private lateinit var bridge: ProtoLabBridge
    private lateinit var assetsHandler: AssetHandler
    private var resumed = false
    private var running = false
    private var background = Color.rgb(18, 24, 28)

    private val webBack = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() {
            val view = web
            view.evaluateJavascript("window.__protolabHandleBack && window.__protolabHandleBack()") { result ->
                if (view === web && !isFinishing && !isDestroyed && result != "true") {
                    val enabled = isEnabled
                    isEnabled = false
                    try { onBackPressedDispatcher.onBackPressed() } finally { isEnabled = enabled }
                }
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        root = FrameLayout(this)
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val area = insets.getInsets(WindowInsetsCompat.Type.systemBars() or
                WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            view.setPadding(area.left, area.top, area.right, area.bottom)
            WindowInsetsCompat.CONSUMED
        }
        onBackPressedDispatcher.addCallback(this, webBack)
        assetsHandler = AssetHandler(this)
        bridge = ProtoLabBridge(this)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        createWeb()
    }

    @android.annotation.SuppressLint("SetJavaScriptEnabled")
    private fun createWeb() {
        web = WebView(this)
        web.setBackgroundColor(background)
        with(web.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            builtInZoomControls = false
            displayZoomControls = false
            setSupportZoom(false)
        }
        bridge.bind(web)
        web.addJavascriptInterface(bridge, "ProtoLabNative")
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams) =
                bridge.choose(callback, params)

            override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                if (message.messageLevel() == ConsoleMessage.MessageLevel.ERROR)
                    Log.e("ProtoLab", "JS ${message.sourceId()}:${message.lineNumber()} ${message.message()}")
                return super.onConsoleMessage(message)
            }
        }
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest) = assetsHandler.intercept(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (AssetHandler.local(request.url)) return false
                if (request.isForMainFrame && request.url.scheme == "https") {
                    try { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
                    catch (_: ActivityNotFoundException) { Log.w("ProtoLab", "No HTTPS handler") }
                }
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                lifecycleEvent(if (resumed) "resume" else "pause")
                Log.i("ProtoLab", "Page ready: $url")
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                Log.e("ProtoLab", "Renderer lost, crashed=${detail.didCrash()}")
                bridge.resetPendingRequests()
                root.removeView(view)
                view.destroy()
                webBack.isEnabled = false
                keepScreen(false)
                createWeb()
                return true
            }
        }
        root.addView(web)
        web.loadUrl(AssetHandler.START_URL)
    }

    fun applyTheme(theme: String) {
        val light = theme == "light"
        background = if (light) Color.rgb(243, 245, 246) else Color.rgb(18, 24, 28)
        root.setBackgroundColor(background)
        web.setBackgroundColor(background)
        window.setBackgroundDrawable(ColorDrawable(background))
        with(WindowCompat.getInsetsController(window, root)) {
            isAppearanceLightStatusBars = light
            isAppearanceLightNavigationBars = light
        }
    }

    fun setWebBack(active: Boolean) { webBack.isEnabled = active }

    fun keepScreen(active: Boolean) {
        running = active
        if (active && resumed) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    private fun lifecycleEvent(state: String) {
        web.evaluateJavascript("window.__protolabLifecycle?.('$state')", null)
    }

    override fun onPause() {
        resumed = false
        lifecycleEvent("pause")
        keepScreen(running)
        web.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        resumed = true
        web.onResume()
        keepScreen(running)
        lifecycleEvent("resume")
    }

    override fun onDestroy() {
        bridge.close()
        root.removeView(web)
        web.destroy()
        super.onDestroy()
    }
}
