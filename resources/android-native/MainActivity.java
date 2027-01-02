package com.zayaanapps.familydashboard;

import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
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
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
  private static final String HOME_PHOTO_FILENAME =
      "file_00000000980c92a797c672339ea8b54f_1d9aee2c.png";
  private static final String BUNDLED_HOME_PHOTO_ASSET = "home-photo.png";
  private static final String BUNDLED_HOME_PHOTO_FALLBACK =
      "public/assets/aistudio/" + HOME_PHOTO_FILENAME;

  private static final long BACK_DEBOUNCE_MS = 180L;

  private AlertDialog exitDialog;
  private long lastBackHandledMs = 0L;

  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(NativeGoogleAuthPlugin.class);
    registerPlugin(NativeInAppBrowserAuthPlugin.class);
    registerPlugin(NativeAppUpdaterPlugin.class);
    registerPlugin(NativeFileActionsPlugin.class);
    registerPlugin(NativeAdhanAlarmPlugin.class);
    registerPlugin(NativeDevicePhotosPlugin.class);
    super.onCreate(savedInstanceState);

    configureSystemBars();
    AppUpdateNotifier.ensureChannels(this);
    AppUpdateNotifier.schedulePeriodicCheck(this);
    DevicePhotoSyncWorker.scheduleIfEnabled(this);
    new Thread(() -> {
      AdhanAlarmScheduler.ensureBundledAdhanFile(getApplicationContext());
      AdhanAlarmScheduler.ensureBundledNamazFile(getApplicationContext());
    }).start();
    handleLaunchIntent(getIntent(), false);

    if (this.bridge != null && this.bridge.getWebView() != null) {
      WebView webView = this.bridge.getWebView();
      clearCacheOnlyOnAppUpgrade(webView);
      configureWebView(webView);
      webView.addJavascriptInterface(new AppControlBridge(), "AndroidAppControl");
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
    headers.put("Cache-Control", "no-store, no-cache, must-revalidate");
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

  private void clearCacheOnlyOnAppUpgrade(WebView webView) {
    // Temporary real-time testing mode: always clear WebView cache so live web changes appear immediately.
    try {
      webView.clearCache(true);
    } catch (Exception ignored) {
      // Ignore cache clear failures.
    }
    try {
      PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
      String currentVersion = info != null && info.versionName != null ? info.versionName : "";
      SharedPreferences prefs = getSharedPreferences("family_dashboard_cache_meta", MODE_PRIVATE);
      if (!currentVersion.isEmpty()) {
        prefs.edit().putString("last_cached_version", currentVersion).apply();
      }
    } catch (PackageManager.NameNotFoundException ignored) {
      // Keep running if version lookup fails.
    }
  }

  private void configureWebView(WebView webView) {
    webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
    webView.setVerticalScrollBarEnabled(false);
    webView.setHorizontalScrollBarEnabled(false);

    WebSettings settings = webView.getSettings();
    settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
    settings.setDomStorageEnabled(true);
    settings.setDatabaseEnabled(true);
    settings.setSupportZoom(false);
    settings.setBuiltInZoomControls(false);
    settings.setDisplayZoomControls(false);
    settings.setTextZoom(100);
  }

  private void handleBackNavigation() {
    long now = SystemClock.elapsedRealtime();
    if (now - lastBackHandledMs < BACK_DEBOUNCE_MS) {
      return;
    }
    lastBackHandledMs = now;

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
      exitDialog.dismiss();
      return;
    }

    exitDialog = new AlertDialog.Builder(this)
        .setTitle("Close Zayaan?")
        .setMessage("Minimize to keep your place ready, or exit completely.")
        .setPositiveButton("Stay", (dialog, which) -> dialog.dismiss())
        .setNeutralButton("Minimize", (dialog, which) -> {
          dialog.dismiss();
          moveTaskToBack(true);
        })
        .setNegativeButton("Close App", (dialog, which) -> {
          dialog.dismiss();
          finish();
        })
        .setOnDismissListener(dialog -> exitDialog = null)
        .create();
    exitDialog.show();
  }

  @Override
  protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    setIntent(intent);
    handleLaunchIntent(intent, true);
  }

  private void handleLaunchIntent(Intent intent, boolean notifyWebViewNow) {
    if (intent == null) return;

    Uri dataUri = intent.getData();
    if (
      dataUri != null &&
      "com.zayaanapps.familydashboard".equals(dataUri.getScheme()) &&
      "account-check".equals(dataUri.getHost())
    ) {
      String callbackUrl = dataUri.toString();
      NativeInAppBrowserAuthPlugin.storeCallbackUrl(callbackUrl);
      intent.setData(null);
      if (notifyWebViewNow && this.bridge != null && this.bridge.getWebView() != null) {
        String quotedUrl = JSONObject.quote(callbackUrl);
        this.bridge.getWebView().post(() ->
          this.bridge.getWebView().evaluateJavascript(
            "(function(){try{if(typeof window.__onInAppAccountAuthUrl==='function'){window.__onInAppAccountAuthUrl(" +
              quotedUrl +
              ");}}catch(e){}})();",
            null
          )
        );
      }
      return;
    }

    if (!intent.getBooleanExtra(AppUpdateNotifier.EXTRA_OPEN_UPDATE_PROMPT, false)) {
      return;
    }
    intent.removeExtra(AppUpdateNotifier.EXTRA_OPEN_UPDATE_PROMPT);
    AppUpdateNotifier.setPendingOpenUpdatePrompt(this, true);

    if (notifyWebViewNow && this.bridge != null && this.bridge.getWebView() != null) {
      this.bridge.getWebView().post(() ->
        this.bridge.getWebView().evaluateJavascript(
          "(function(){try{if(typeof window.__onApkUpdateNotificationTap==='function'){window.__onApkUpdateNotificationTap();}}catch(e){}})();",
          null
        )
      );
    }
  }

  @Override
  public void onResume() {
    super.onResume();
    if (exitDialog != null && exitDialog.isShowing()) {
      exitDialog.dismiss();
      exitDialog = null;
    }
  }

  @Override
  public void onDestroy() {
    if (exitDialog != null && exitDialog.isShowing()) {
      exitDialog.dismiss();
    }
    exitDialog = null;
    super.onDestroy();
  }

  private final class AppControlBridge {
    @JavascriptInterface
    public void minimizeApp() {
      runOnUiThread(() -> {
        if (!isFinishing() && !isDestroyed()) {
          moveTaskToBack(true);
        }
      });
    }

    @JavascriptInterface
    public void exitApp() {
      runOnUiThread(() -> {
        if (!isFinishing() && !isDestroyed()) {
          finish();
        }
      });
    }
  }
}
