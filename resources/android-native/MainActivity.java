package com.zayaanapps.familydashboard;

import android.app.AlertDialog;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

public class MainActivity extends BridgeActivity {
  private static final String HOME_PHOTO_FILENAME =
      "file_00000000980c92a797c672339ea8b54f_1d9aee2c.png";
  private static final String BUNDLED_HOME_PHOTO_ASSET = "home-photo.png";
  private static final String BUNDLED_HOME_PHOTO_FALLBACK =
      "public/assets/aistudio/" + HOME_PHOTO_FILENAME;

  private AlertDialog exitDialog;

  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(NativeGoogleAuthPlugin.class);
    registerPlugin(NativeAppUpdaterPlugin.class);
    super.onCreate(savedInstanceState);

    configureSystemBars();

    if (this.bridge != null && this.bridge.getWebView() != null) {
      WebView webView = this.bridge.getWebView();
      // Clear stale WebView HTTP cache on launch without touching localStorage user data.
      webView.clearCache(true);
      configureWebView(webView);
      installBundledHomePhotoInterceptor();
    }

    // Intercept hardware / gesture Back button so the app navigates cleanly and asks before exiting.
    getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
      @Override
      public void handleOnBackPressed() {
        handleBackNavigation();
      }
    });
  }

  private void installBundledHomePhotoInterceptor() {
    this.bridge.setWebViewClient(new BridgeWebViewClient(this.bridge) {
      @Override
      public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        if (request != null) {
          Uri url = request.getUrl();
          String path = url != null ? url.getPath() : null;
          if (path != null && path.endsWith("/" + HOME_PHOTO_FILENAME)) {
            WebResourceResponse localResponse = openBundledHomePhoto();
            if (localResponse != null) {
              return localResponse;
            }
          }
        }
        return super.shouldInterceptRequest(view, request);
      }
    });
  }

  private WebResourceResponse openBundledHomePhoto() {
    InputStream stream = null;
    try {
      stream = getAssets().open(BUNDLED_HOME_PHOTO_ASSET);
    } catch (IOException primaryMiss) {
      try {
        stream = getAssets().open(BUNDLED_HOME_PHOTO_FALLBACK);
      } catch (IOException fallbackMiss) {
        return null;
      }
    }

    Map<String, String> headers = new HashMap<>();
    headers.put("Cache-Control", "public, max-age=31536000, immutable");
    headers.put("Access-Control-Allow-Origin", "*");
    return new WebResourceResponse("image/png", null, 200, "OK", headers, stream);
  }

  private void configureSystemBars() {
    Window window = getWindow();
    if (window == null) return;

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      window.setStatusBarColor(Color.WHITE);
      window.setNavigationBarColor(Color.WHITE);
      WindowInsetsControllerCompat controller =
          new WindowInsetsControllerCompat(window, window.getDecorView());
      controller.setAppearanceLightStatusBars(true);
      controller.setAppearanceLightNavigationBars(true);
    }
  }

  private void configureWebView(WebView webView) {
    webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
    webView.setVerticalScrollBarEnabled(false);
    webView.setHorizontalScrollBarEnabled(false);

    WebSettings settings = webView.getSettings();
    settings.setDomStorageEnabled(true);
    settings.setDatabaseEnabled(true);
    settings.setSupportZoom(false);
    settings.setBuiltInZoomControls(false);
    settings.setDisplayZoomControls(false);
    settings.setTextZoom(100);
  }

  private void handleBackNavigation() {
    if (this.bridge == null || this.bridge.getWebView() == null) {
      showExitConfirmation();
      return;
    }

    WebView webView = this.bridge.getWebView();
    webView.evaluateJavascript(
        "(function(){try{return typeof window.__handleAndroidBack==='function'?Boolean(window.__handleAndroidBack()):false;}catch(e){return false;}})();",
        value -> runOnUiThread(() -> {
          if ("true".equals(value)) {
            return;
          }
          showExitConfirmation();
        }));
  }

  private void showExitConfirmation() {
    if (isFinishing() || isDestroyed()) return;
    if (exitDialog != null && exitDialog.isShowing()) {
      return;
    }

    exitDialog = new AlertDialog.Builder(this)
        .setTitle("Exit Zayaan's Dashboard?")
        .setMessage("Are you sure you want to close the app?")
        .setNegativeButton("Stay", (dialog, which) -> dialog.dismiss())
        .setPositiveButton("Exit", (dialog, which) -> {
          dialog.dismiss();
          finish();
        })
        .setOnDismissListener(dialog -> exitDialog = null)
        .create();
    exitDialog.show();
  }

  @Override
  public void onDestroy() {
    if (exitDialog != null && exitDialog.isShowing()) {
      exitDialog.dismiss();
    }
    exitDialog = null;
    super.onDestroy();
  }
}
