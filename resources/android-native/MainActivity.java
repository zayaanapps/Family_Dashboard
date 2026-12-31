package com.kuafizamilazayaan.familydashboard;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(NativeGoogleAuthPlugin.class);
    registerPlugin(NativeAppUpdaterPlugin.class);
    super.onCreate(savedInstanceState);
  }
}
