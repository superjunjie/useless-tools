package com.superjunjie.uselesstools

import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import kotlin.math.max

class MainActivity : TauriActivity() {
  private var topInsetDp: Float = 0f
  private var webView: WebView? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    // The app is light-first: force transparent system bars with dark icons.
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT),
    )
    super.onCreate(savedInstanceState)

    val density = resources.displayMetrics.density.takeIf { it > 0f } ?: 1f
    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val systemBars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
      val cutout = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
      val ime = insets.getInsets(WindowInsetsCompat.Type.ime())

      // Keep the status bar immersive: the WebView draws behind it and the page
      // adds the top inset itself so the app gradient reaches the screen edge.
      topInsetDp = max(systemBars.top, cutout.top) / density
      pushTopInsetToPage()

      // Side cutouts and the bottom system bar/keyboard still consume space.
      view.setPadding(cutout.left, 0, cutout.right, max(systemBars.bottom, ime.bottom))
      WindowInsetsCompat.CONSUMED
    }
    ViewCompat.requestApplyInsets(content)
  }

  override fun onWebViewCreate(webView: WebView) {
    super.onWebViewCreate(webView)
    this.webView = webView
    webView.addJavascriptInterface(InsetsBridge(), "uselessAndroidInsets")
    pushTopInsetToPage()
  }

  private fun pushTopInsetToPage() {
    val target = webView ?: return
    val inset = topInsetDp
    target.post {
      target.evaluateJavascript(
        "document.documentElement.style.setProperty('--android-inset-top','${inset}px');" +
          "window.dispatchEvent(new Event('android-insets-change'));",
        null,
      )
    }
  }

  inner class InsetsBridge {
    @JavascriptInterface
    fun top(): Float = topInsetDp
  }
}
