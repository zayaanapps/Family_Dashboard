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
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

@CapacitorPlugin(name = "NativeAdhanAlarm")
public class NativeAdhanAlarmPlugin extends Plugin {
  @PluginMethod
  public void syncAlarms(PluginCall call) {
    String alarmsJson = call.getString("alarmsJson", "[]");
    String audioUrl = call.getString("audioUrl", AdhanAlarmScheduler.DEFAULT_ADHAN_URL);
    String localAudioPath = call.getString("localAudioPath", "");
    String namazAudioUrl = call.getString("namazAudioUrl", AdhanAlarmScheduler.DEFAULT_NAMAZ_URL);
    int[] counts = AdhanAlarmScheduler.syncAlarmsWithCounts(
        getContext(),
        alarmsJson,
        audioUrl,
        localAudioPath,
        namazAudioUrl
    );
    JSObject ret = new JSObject();
    ret.put("scheduled", counts[0] + counts[1]);
    ret.put("adhanScheduled", counts[0]);
    ret.put("namazScheduled", counts[1]);
    call.resolve(ret);
  }

  @PluginMethod
  public void cancelAllAlarms(PluginCall call) {
    AdhanAlarmScheduler.cancelAllAlarms(getContext());
    call.resolve();
  }

  @PluginMethod
  public void playPreview(PluginCall call) {
    String kind = call.getString("kind", AdhanAlarmScheduler.KIND_ADHAN);
    String defaultUrl = AdhanAlarmScheduler.KIND_NAMAZ.equals(kind)
        ? AdhanAlarmScheduler.DEFAULT_NAMAZ_URL
        : AdhanAlarmScheduler.DEFAULT_ADHAN_URL;
    String url = call.getString("url", defaultUrl);
    String localPath = call.getString("localAudioPath", "");
    AdhanPlaybackService.startPreviewPlayback(getContext().getApplicationContext(), url, localPath, kind);
    call.resolve();
  }

  @PluginMethod
  public void stopPreview(PluginCall call) {
    AdhanPlaybackService.stopPlayback(getContext().getApplicationContext());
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

  @PluginMethod
  public void isIgnoringBatteryOptimizations(PluginCall call) {
    JSObject ret = new JSObject();
    ret.put("allowed", AdhanAlarmScheduler.isIgnoringBatteryOptimizations(getContext()));
    call.resolve(ret);
  }

  @PluginMethod
  public void requestIgnoreBatteryOptimizations(PluginCall call) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      try {
        Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
        intent.setData(Uri.parse("package:" + getContext().getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
      } catch (Exception fallbackErr) {
        try {
          Intent settingsIntent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
          settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
          getContext().startActivity(settingsIntent);
        } catch (Exception ignored) {
        }
      }
    }
    call.resolve();
  }

  @PluginMethod
  public void getDownloadedAdhanAudio(PluginCall call) {
    AdhanAlarmScheduler.ensureBundledAdhanFile(getContext());
    File dir = AdhanAlarmScheduler.getAudioDir(getContext());
    JSObject filesObj = new JSObject();
    File[] list = dir.listFiles();
    if (list != null) {
      for (File f : list) {
        if (!f.isFile() || !f.getName().endsWith(".mp3") || f.length() <= 10_240L) continue;
        String trackId = f.getName().substring(0, f.getName().length() - 4);
        JSObject entry = new JSObject();
        entry.put("localPath", f.getAbsolutePath());
        entry.put("sizeBytes", f.length());
        filesObj.put(trackId, entry);
      }
    }
    JSObject ret = new JSObject();
    ret.put("files", filesObj);
    call.resolve(ret);
  }

  @PluginMethod
  public void downloadAdhanAudio(PluginCall call) {
    String trackId = call.getString("trackId", "");
    String urlStr = call.getString("url", "");
    if (trackId.isEmpty() || urlStr.isEmpty()) {
      call.reject("Missing track ID or audio URL.");
      return;
    }

    new Thread(() -> {
      HttpURLConnection conn = null;
      InputStream in = null;
      FileOutputStream out = null;
      File dest = AdhanAlarmScheduler.getTrackFile(getContext(), trackId);
      File tmp = new File(dest.getParentFile(), dest.getName() + ".tmp");
      try {
        URL url = new URL(urlStr);
        conn = (HttpURLConnection) url.openConnection();
        conn.setConnectTimeout(15_000);
        conn.setReadTimeout(30_000);
        conn.setInstanceFollowRedirects(true);
        conn.setRequestProperty("User-Agent", "FamilyDashboardAPK");
        int code = conn.getResponseCode();
        if (code < 200 || code >= 300) {
          call.reject("Download failed (HTTP " + code + ").");
          return;
        }
        in = conn.getInputStream();
        out = new FileOutputStream(tmp);
        byte[] buf = new byte[8192];
        int read;
        long total = 0;
        while ((read = in.read(buf)) != -1) {
          out.write(buf, 0, read);
          total += read;
        }
        out.flush();
        out.close();
        out = null;

        if (total <= 10_240L) {
          tmp.delete();
          call.reject("Downloaded file is too small or invalid audio.");
          return;
        }
        if (dest.exists()) {
          dest.delete();
        }
        if (!tmp.renameTo(dest)) {
          tmp.delete();
          call.reject("Could not save downloaded Adhan file.");
          return;
        }

        JSObject ret = new JSObject();
        ret.put("trackId", trackId);
        ret.put("localPath", dest.getAbsolutePath());
        ret.put("sizeBytes", total);
        call.resolve(ret);
      } catch (Exception e) {
        if (tmp.exists()) {
          tmp.delete();
        }
        call.reject("Could not download Adhan audio: " + e.getMessage());
      } finally {
        try {
          if (in != null) in.close();
        } catch (Exception ignored) {
        }
        try {
          if (out != null) out.close();
        } catch (Exception ignored) {
        }
        if (conn != null) {
          conn.disconnect();
        }
      }
    }).start();
  }

  @PluginMethod
  public void deleteDownloadedAdhanAudio(PluginCall call) {
    String trackId = call.getString("trackId", "");
    if (!trackId.isEmpty()) {
      File dest = AdhanAlarmScheduler.getTrackFile(getContext(), trackId);
      if (dest.exists()) {
        dest.delete();
      }
    }
    call.resolve();
  }
}
