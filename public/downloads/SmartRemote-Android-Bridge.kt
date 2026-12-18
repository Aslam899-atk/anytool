// Paste into Android Studio MainActivity.kt to enable hardware IR blaster in SmartRemote.apk
package com.anytool.smartremote

import android.content.Context
import android.hardware.ConsumerIrManager
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import org.json.JSONArray

class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.webViewClient = WebViewClient()
        val ir = getSystemService(Context.CONSUMER_IR_SERVICE) as? ConsumerIrManager
        web.addJavascriptInterface(object {
            @JavascriptInterface
            fun transmit(freqHz: Int, jsonPattern: String) {
                if (ir == null || !ir.hasIrEmitter()) return
                val arr = JSONArray(jsonPattern)
                val pattern = IntArray(arr.length()) { i -> arr.getInt(i) }
                ir.transmit(freqHz, pattern)
            }
        }, "AndroidIR")
        web.loadUrl("https://any-tools.onrender.com/smart-remote/app.html")
        setContentView(web)
    }
}
