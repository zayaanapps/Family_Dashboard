package com.zayaanapps.familydashboard;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NativeAdhanAlarm")
public class NativeAdhanAlarmPlugin extends Plugin {
  @PluginMethod
  public void syncAlarms(PluginCall call) {
    String alarmsJson = call.getString("alarmsJson", "[]");
    String audioUrl = call.getString("audioUrl", AdhanAlarmScheduler.DEFAULT_ADHAN_URL);
    int scheduled = AdhanAlarmScheduler.syncAlarms(getContext(), alarmsJson, audioUrl);
    JSObject ret = new JSObject();
    ret.put("scheduled", scheduled);
    call.resolve(ret);
  }

  @PluginMethod
  public void cancelAllAlarms(PluginCall call) {
    AdhanAlarmScheduler.cancelAllAlarms(getContext());
    call.resolve();
  }

  @PluginMethod
  public void playPreview(PluginCall call) {
    String url = call.getString("url", AdhanAlarmScheduler.DEFAULT_ADHAN_URL);
    AdhanAlarmReceiver.playAdhanAudio(getContext().getApplicationContext(), url, false);
    call.resolve();
  }

  @PluginMethod
  public void stopPreview(PluginCall call) {
    AdhanAlarmReceiver.stopAdhanPlayback(getContext().getApplicationContext());
    call.resolve();
  }

  @PluginMethod
  public void canScheduleExactAlarms(PluginCall call) {
    JSObject ret = new JSObject();
    ret.put("allowed", AdhanAlarmScheduler.canScheduleExactAlarms(getContext()));
    call.resolve(ret);
  }

  @PluginMethod
  public void openExactAlarmSettings(PluginCall call) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      try {
        Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
        intent.setData(Uri.parse("package:" + getContext().getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
      } catch (Exception ignored) {
        // Fallback silently if device rejects intent.
      }
    }
    call.resolve();
  }
}
