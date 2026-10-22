package com.gladoffice.app

import android.os.Bundle
import android.view.View
import android.webkit.ServiceWorkerClient
import android.webkit.ServiceWorkerController
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // Android 15 and later draw the app under the system bars. The page is laid out for
    // the area between them, cutouts and the keyboard (docs/spec/mobile.md).
    ViewCompat.setOnApplyWindowInsetsListener(findViewById<View>(android.R.id.content)) { view, insets ->
      val types =
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      val bars = insets.getInsets(types)
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }

  /**
   * The page's service worker keeps the template, picture and font sites' files for offline
   * use (docs/spec/mobile.md, Offline). The WebView sends a worker's own requests, its script
   * included, to a separate client: requests for the app's own origin go to the app as the
   * page's do, and every other one to the network as usual.
   */
  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    val view = webView as RustWebView
    ServiceWorkerController.getInstance().setServiceWorkerClient(
      object : ServiceWorkerClient() {
        override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? =
          if (request.url.host == APP_HOST) {
            Rust.handleRequest(view.id, request, view.isDocumentStartScriptEnabled)
          } else {
            null
          }
      }
    )
  }

  private companion object {
    /** Where the app serves its page on Android (wry's `http://<scheme>.localhost`). */
    const val APP_HOST = "tauri.localhost"
  }
}
