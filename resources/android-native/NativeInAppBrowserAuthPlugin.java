package com.zayaanapps.familydashboard;

import android.content.Intent;
import android.net.Uri;
import androidx.browser.customtabs.CustomTabsIntent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NativeInAppBrowserAuth")
public class NativeInAppBrowserAuthPlugin extends Plugin {
  private static final Object LOCK = new Object();
  private static String pendingCallbackUrl = null;

  public static void storeCallbackUrl(String url) {
    synchronized (LOCK) {
      pendingCallbackUrl = url;
    }
  }

  public static String takeCallbackUrl() {
    synchronized (LOCK) {
      String url = pendingCallbackUrl;
      pendingCallbackUrl = null;
      return url;
    }
  }

  @PluginMethod
  public void launchAccountLogin(PluginCall call) {
    String url = call.getString("url", "").trim();
    if (!url.startsWith("https://")) {
      call.reject("Invalid login URL.");
      return;
    }

    synchronized (LOCK) {
      pendingCallbackUrl = null;
    }

    getActivity().runOnUiThread(() -> {
      try {
        Uri uri = Uri.parse(url);
        CustomTabsIntent customTabsIntent = new CustomTabsIntent.Builder()
          .setShowTitle(true)
          .build();
        customTabsIntent.launchUrl(getActivity(), uri);
        JSObject res = new JSObject();
        res.put("opened", true);
        call.resolve(res);
      } catch (Exception primaryError) {
        try {
          Intent fallbackIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
          getActivity().startActivity(fallbackIntent);
          JSObject res = new JSObject();
          res.put("opened", true);
          call.resolve(res);
        } catch (Exception fallbackError) {
          call.reject("Could not open browser for Google login.");
        }
      }
    });
  }

  @PluginMethod
  public void consumePendingResult(PluginCall call) {
    JSObject res = new JSObject();
    String url = takeCallbackUrl();
    if (url != null) {
      res.put("url", url);
    }
    call.resolve(res);
  }
}
