package com.zayaanapps.familydashboard;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.PowerManager;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.Calendar;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Persists and schedules daily prayer Adhan alarms using Android AlarmManager.setAlarmClock
 * so alarms fire reliably on time even after long screen-off / deep Doze mode.
 */
public final class AdhanAlarmScheduler {
  private static final String PREFS_NAME = "family_adhan_alarms";
  private static final String KEY_ALARMS_JSON = "alarms_json";
  private static final String KEY_AUDIO_URL = "audio_url";
  private static final String KEY_LOCAL_AUDIO_PATH = "local_audio_path";

  public static final String BUNDLED_ADHAN_TRACK_ID = "makkah_bundled";
  public static final String BUNDLED_ADHAN_ASSET = "makkah-azan.mp3";
  public static final String DEFAULT_ADHAN_URL = "https://www.islamcan.com/audio/adhan/azan1.mp3";

  private static final String[] PRAYER_IDS = {"fajr", "dhuhr", "asr", "maghrib", "isha"};

  private AdhanAlarmScheduler() {}

  private static int requestCodeForId(String id) {
    switch (id) {
      case "fajr":
        return 7101;
      case "dhuhr":
        return 7102;
      case "asr":
        return 7103;
      case "maghrib":
        return 7104;
      case "isha":
        return 7105;
      default:
        return 7100;
    }
  }

  public static boolean canScheduleExactAlarms(Context context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
      return true;
    }
    AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
    return am != null && am.canScheduleExactAlarms();
  }

  public static boolean isIgnoringBatteryOptimizations(Context context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
      return true;
    }
    PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
    return pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName());
  }

  public static File getAudioDir(Context context) {
    File dir = new File(context.getFilesDir(), "adhan");
    if (!dir.exists()) {
      dir.mkdirs();
    }
    return dir;
  }

  public static File getTrackFile(Context context, String trackId) {
    String safe = trackId == null ? "track" : trackId.replaceAll("[^a-zA-Z0-9_-]", "_");
    return new File(getAudioDir(context), safe + ".mp3");
  }

  /**
   * Ensures the bundled Makkah Azan MP3 inside APK assets is extracted to internal storage
   * so it is immediately available offline after app install or update.
   */
  public static String ensureBundledAdhanFile(Context context) {
    File dest = getTrackFile(context, BUNDLED_ADHAN_TRACK_ID);
    if (dest.exists() && dest.length() > 10_240L) {
      return dest.getAbsolutePath();
    }
    File tmp = new File(dest.getParentFile(), dest.getName() + ".tmp");
    InputStream in = null;
    FileOutputStream out = null;
    try {
      in = context.getAssets().open(BUNDLED_ADHAN_ASSET);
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
      if (total > 10_240L) {
        if (dest.exists()) dest.delete();
        if (tmp.renameTo(dest)) {
          return dest.getAbsolutePath();
        }
      }
    } catch (Exception ignored) {
      // Asset may be absent in legacy builds.
    } finally {
      try {
        if (in != null) in.close();
      } catch (Exception ignored) {
      }
      try {
        if (out != null) out.close();
      } catch (Exception ignored) {
      }
      if (tmp.exists()) tmp.delete();
    }
    return "";
  }

  public static void saveConfig(
      Context context,
      String alarmsJson,
      String audioUrl,
      String localAudioPath
  ) {
    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    prefs.edit()
        .putString(KEY_ALARMS_JSON, alarmsJson != null ? alarmsJson : "[]")
        .putString(KEY_AUDIO_URL, (audioUrl != null && !audioUrl.isEmpty()) ? audioUrl : DEFAULT_ADHAN_URL)
        .putString(KEY_LOCAL_AUDIO_PATH, localAudioPath != null ? localAudioPath : "")
        .apply();
  }

  public static String getAudioUrl(Context context) {
    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    String url = prefs.getString(KEY_AUDIO_URL, DEFAULT_ADHAN_URL);
    return (url != null && !url.isEmpty()) ? url : DEFAULT_ADHAN_URL;
  }

  public static String getLocalAudioPath(Context context) {
    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    String path = prefs.getString(KEY_LOCAL_AUDIO_PATH, "");
    if (path != null && !path.isEmpty()) {
      File f = new File(path);
      if (f.exists() && f.length() > 10_240L) {
        return path;
      }
    }
    return ensureBundledAdhanFile(context);
  }

  public static int syncAlarms(
      Context context,
      String alarmsJson,
      String audioUrl,
      String localAudioPath
  ) {
    saveConfig(context, alarmsJson, audioUrl, localAudioPath);
    return rescheduleSavedAlarms(context);
  }

  public static void cancelAllAlarms(Context context) {
    AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
    if (am == null) return;
    for (String id : PRAYER_IDS) {
      Intent intent = new Intent(context, AdhanAlarmReceiver.class);
      intent.setAction(AdhanAlarmReceiver.ACTION_TRIGGER_ADHAN);
      PendingIntent pi = PendingIntent.getBroadcast(
          context,
          requestCodeForId(id),
          intent,
          PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
      );
      am.cancel(pi);
    }
  }

  public static int rescheduleSavedAlarms(Context context) {
    cancelAllAlarms(context);
    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    String raw = prefs.getString(KEY_ALARMS_JSON, "[]");
    String audioUrl = getAudioUrl(context);
    String localPath = getLocalAudioPath(context);
    int scheduled = 0;
    try {
      JSONArray arr = new JSONArray(raw);
      for (int i = 0; i < arr.length(); i++) {
        JSONObject item = arr.optJSONObject(i);
        if (item == null || !item.optBoolean("enabled", false)) continue;
        String id = item.optString("id", "");
        String name = item.optString("name", "Prayer");
        int hour = item.optInt("hour", -1);
        int minute = item.optInt("minute", -1);
        if (id.isEmpty() || hour < 0 || hour > 23 || minute < 0 || minute > 59) continue;
        scheduleSingleAlarm(context, id, name, hour, minute, audioUrl, localPath, false);
        scheduled++;
      }
    } catch (Exception ignored) {
      // Ignore malformed JSON.
    }
    return scheduled;
  }

  public static void scheduleNextDay(
      Context context,
      String id,
      String name,
      int hour,
      int minute,
      String audioUrl,
      String localPath
  ) {
    scheduleSingleAlarm(context, id, name, hour, minute, audioUrl, localPath, true);
  }

  private static void scheduleSingleAlarm(
      Context context,
      String id,
      String name,
      int hour,
      int minute,
      String audioUrl,
      String localPath,
      boolean forceTomorrow
  ) {
    AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
    if (am == null) return;

    Calendar cal = Calendar.getInstance();
    cal.set(Calendar.SECOND, 0);
    cal.set(Calendar.MILLISECOND, 0);
    cal.set(Calendar.HOUR_OF_DAY, hour);
    cal.set(Calendar.MINUTE, minute);

    if (forceTomorrow || cal.getTimeInMillis() <= System.currentTimeMillis() + 5_000L) {
      cal.add(Calendar.DAY_OF_YEAR, 1);
    }

    int reqCode = requestCodeForId(id);

    Intent intent = new Intent(context, AdhanAlarmReceiver.class);
    intent.setAction(AdhanAlarmReceiver.ACTION_TRIGGER_ADHAN);
    intent.putExtra("prayer_id", id);
    intent.putExtra("prayer_name", name);
    intent.putExtra("hour", hour);
    intent.putExtra("minute", minute);
    intent.putExtra("audio_url", (audioUrl != null && !audioUrl.isEmpty()) ? audioUrl : DEFAULT_ADHAN_URL);
    intent.putExtra("local_path", localPath != null ? localPath : "");

    PendingIntent pi = PendingIntent.getBroadcast(
        context,
        reqCode,
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
    );

    Intent showIntent = new Intent(context, MainActivity.class);
    showIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    PendingIntent showPi = PendingIntent.getActivity(
        context,
        reqCode + 20,
        showIntent,
        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
    );

    long triggerAt = cal.getTimeInMillis();
    try {
      if (canScheduleExactAlarms(context)) {
        // setAlarmClock wakes the device out of deep Doze strictly on time like the system Clock app.
        AlarmManager.AlarmClockInfo info = new AlarmManager.AlarmClockInfo(triggerAt, showPi);
        am.setAlarmClock(info, pi);
      } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
      } else {
        am.setExact(AlarmManager.RTC_WAKEUP, triggerAt, pi);
      }
    } catch (SecurityException ignored) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
      } else {
        am.set(AlarmManager.RTC_WAKEUP, triggerAt, pi);
      }
    }
  }
}
