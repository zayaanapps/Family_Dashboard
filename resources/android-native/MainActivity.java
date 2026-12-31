package com.zayaanapps.familydashboard;

import android.app.AlertDialog;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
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
    }

    // Intercept hardware / gesture Back button so the app navigates cleanly and asks before exiting.
    getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
      @Override
      public void handleOnBackPressed() {
        handleBackNavigation();
      }
    });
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
