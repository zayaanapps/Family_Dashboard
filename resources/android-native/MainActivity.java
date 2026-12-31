package com.kuafizamilazayaan.familydashboard;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(NativeGoogleAuthPlugin.class);
    registerPlugin(NativeAppUpdaterPlugin.class);
    super.onCreate(savedInstanceState);

    // Clear stale WebView HTTP cache on launch without touching localStorage user data.
    if (this.bridge != null && this.bridge.getWebView() != null) {
      this.bridge.getWebView().clearCache(true);
    }
  }
}
