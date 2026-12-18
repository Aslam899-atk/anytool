package com.anytool.smartremote

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.ConsumerIrManager
import android.net.Uri
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.CAMERA), 101)
        }

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            webViewClient = WebViewClient()
            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest) {
                    runOnUiThread { request.grant(request.resources) }
                }
            }
        }

        val irManager = getSystemService(Context.CONSUMER_IR_SERVICE) as? ConsumerIrManager
        webView.addJavascriptInterface(object {
            @JavascriptInterface
            fun hasIr(): Boolean = irManager?.hasIrEmitter() == true

            @JavascriptInterface
            fun transmit(freqHz: Int, jsonPattern: String): Boolean {
                val ir = irManager ?: return false
                if (!ir.hasIrEmitter()) return false
                return try {
                    val arr = JSONArray(jsonPattern)
                    val pattern = IntArray(arr.length()) { i -> arr.getInt(i) }
                    ir.transmit(freqHz, pattern)
                    true
                } catch (_: Exception) {
                    false
                }
            }

            @JavascriptInterface
            fun openExternalAuth() {
                runOnUiThread {
                    val url = Uri.parse("https://any-tools.onrender.com/smart-remote/auth-bridge.html")
                    CustomTabsIntent.Builder().build().launchUrl(this@MainActivity, url)
                }
            }
        }, "AndroidIR")

        webView.loadUrl("https://any-tools.onrender.com/smart-remote/app.html")
        setContentView(webView)
        handleAuthIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleAuthIntent(intent)
    }

    private fun handleAuthIntent(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme == "smartremote" && data.host == "auth") {
            val email = data.getQueryParameter("email") ?: return
            val name = data.getQueryParameter("name") ?: email
            val token = data.getQueryParameter("token") ?: return
            val payload = JSONObject().apply {
                put("email", email)
                put("name", name)
                put("token", token)
            }.toString()
            webView.post {
                webView.evaluateJavascript("window.onNativeGoogleAuth && window.onNativeGoogleAuth($payload);", null)
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }
}
