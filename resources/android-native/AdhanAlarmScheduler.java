package com.zayaanapps.familydashboard;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.Calendar;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Persists and schedules daily Adhan alarms and Namaz timing alarms using
 * AlarmManager.setAlarmClock so alarms fire reliably even after long screen-off / Doze.
 */
public final class AdhanAlarmScheduler {
  private static final String PREFS_NAME = "family_adhan_alarms";
  private static final String KEY_ALARMS_JSON = "alarms_json";
  private static final String KEY_AUDIO_URL = "audio_url";
  private static final String KEY_LOCAL_AUDIO_PATH = "local_audio_path";
  private static final String KEY_NAMAZ_AUDIO_URL = "namaz_audio_url";

  public static final String KIND_ADHAN = "adhan";
  public static final String KIND_NAMAZ = "namaz";

  public static final String BUNDLED_ADHAN_TRACK_ID = "makkah_bundled";
  public static final String BUNDLED_ADHAN_ASSET = "makkah-azan.mp3";
  public static final String BUNDLED_NAMAZ_ASSET = "namaz-mild.wav";
  public static final String DEFAULT_ADHAN_URL = "https://www.islamcan.com/audio/adhan/azan1.mp3";
  public static final String DEFAULT_NAMAZ_URL = "https://zayaanapps.github.io/Family_Dashboard/audio/namaz-mild.wav";

  private static final String[] PRAYER_IDS = {"fajr", "dhuhr", "asr", "maghrib", "isha"};

  private AdhanAlarmScheduler() {}

  private static int requestCodeForId(String id, String kind) {
    int base = KIND_NAMAZ.equals(kind) ? 7300 : 7100;
    switch (id) {
      case "fajr":
        return base + 1;
      case "dhuhr":
        return base + 2;
      case "asr":
        return base + 3;
      case "maghrib":
        return base + 4;
      case "isha":
        return base + 5;
      default:
        return base;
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

  public static File getNamazFile(Context context) {
    return new File(getAudioDir(context), "namaz-mild.wav");
  }

  private static String extractAssetIfMissing(Context context, String assetName, File dest, long minBytes) {
    if (dest.exists() && dest.length() > minBytes) {
      return dest.getAbsolutePath();
    }
    File tmp = new File(dest.getParentFile(), dest.getName() + ".tmp");
    InputStream in = null;
    FileOutputStream out = null;
    try {
      in = context.getAssets().open(assetName);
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
      if (total > minBytes) {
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

  /**
   * Ensures the bundled Makkah Azan MP3 inside APK assets is extracted to internal storage
   * so it is immediately available offline after app install or update.
   */
  public static String ensureBundledAdhanFile(Context context) {
    return extractAssetIfMissing(context, BUNDLED_ADHAN_ASSET, getTrackFile(context, BUNDLED_ADHAN_TRACK_ID), 10_240L);
  }

  /**
   * Ensures the bundled mild Namaz chime WAV inside APK assets is extracted to internal storage
   * so Namaz timing alarms play cleanly offline.
   */
  public static String ensureBundledNamazFile(Context context) {
    return extractAssetIfMissing(context, BUNDLED_NAMAZ_ASSET, getNamazFile(context), 10_240L);
  }

  public static void saveConfig(
      Context context,
      String alarmsJson,
      String audioUrl,
      String localAudioPath,
      String namazAudioUrl
  ) {
    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    prefs.edit()
        .putString(KEY_ALARMS_JSON, alarmsJson != null ? alarmsJson : "[]")
        .putString(KEY_AUDIO_URL, (audioUrl != null && !audioUrl.isEmpty()) ? audioUrl : DEFAULT_ADHAN_URL)
        .putString(KEY_LOCAL_AUDIO_PATH, localAudioPath != null ? localAudioPath : "")
        .putString(KEY_NAMAZ_AUDIO_URL, (namazAudioUrl != null && !namazAudioUrl.isEmpty()) ? namazAudioUrl : DEFAULT_NAMAZ_URL)
        .apply();
  }

  public static String getAudioUrl(Context context) {
    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    String url = prefs.getString(KEY_AUDIO_URL, DEFAULT_ADHAN_URL);
    return (url != null && !url.isEmpty()) ? url : DEFAULT_ADHAN_URL;
  }

  public static String getNamazAudioUrl(Context context) {
    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    String url = prefs.getString(KEY_NAMAZ_AUDIO_URL, DEFAULT_NAMAZ_URL);
    return (url != null && !url.isEmpty()) ? url : DEFAULT_NAMAZ_URL;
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

  public static int[] syncAlarmsWithCounts(
      Context context,
      String alarmsJson,
      String audioUrl,
      String localAudioPath,
      String namazAudioUrl
  ) {
    saveConfig(context, alarmsJson, audioUrl, localAudioPath, namazAudioUrl);
    return rescheduleSavedAlarmsWithCounts(context);
  }

  public static int syncAlarms(
      Context context,
      String alarmsJson,
      String audioUrl,
      String localAudioPath
  ) {
    int[] counts = syncAlarmsWithCounts(context, alarmsJson, audioUrl, localAudioPath, DEFAULT_NAMAZ_URL);
    return counts[0] + counts[1];
  }

  public static void cancelAllAlarms(Context context) {
    AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
    if (am == null) return;
    String[] kinds = {KIND_ADHAN, KIND_NAMAZ};
    for (String kind : kinds) {
      for (String id : PRAYER_IDS) {
        Intent intent = new Intent(context, AdhanAlarmReceiver.class);
        intent.setAction(AdhanAlarmReceiver.ACTION_TRIGGER_ADHAN);
        intent.setData(Uri.parse("zayaan://alarm/" + kind + "/" + id));
        PendingIntent pi = PendingIntent.getBroadcast(
            context,
            requestCodeForId(id, kind),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        am.cancel(pi);
      }
    }
  }

  public static int rescheduleSavedAlarms(Context context) {
    int[] counts = rescheduleSavedAlarmsWithCounts(context);
    return counts[0] + counts[1];
  }

  public static int[] rescheduleSavedAlarmsWithCounts(Context context) {
    cancelAllAlarms(context);
    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    String raw = prefs.getString(KEY_ALARMS_JSON, "[]");
    String audioUrl = getAudioUrl(context);
    String localPath = getLocalAudioPath(context);
    String namazAudioUrl = getNamazAudioUrl(context);
    String namazLocalPath = ensureBundledNamazFile(context);
    int adhanScheduled = 0;
    int namazScheduled = 0;
    try {
      JSONArray arr = new JSONArray(raw);
      for (int i = 0; i < arr.length(); i++) {
        JSONObject item = arr.optJSONObject(i);
        if (item == null) continue;
        String id = item.optString("id", "");
        String name = item.optString("name", "Prayer");
        if (id.isEmpty()) continue;

        if (item.optBoolean("enabled", false)) {
          int hour = item.optInt("hour", -1);
          int minute = item.optInt("minute", -1);
          if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
            scheduleSingleAlarm(context, id, name, hour, minute, audioUrl, localPath, KIND_ADHAN, false);
            adhanScheduled++;
          }
        }

        if (item.optBoolean("namazEnabled", false)) {
          int nHour = item.optInt("namazHour", -1);
          int nMinute = item.optInt("namazMinute", -1);
          if (nHour >= 0 && nHour <= 23 && nMinute >= 0 && nMinute <= 59) {
            scheduleSingleAlarm(context, id, name, nHour, nMinute, namazAudioUrl, namazLocalPath, KIND_NAMAZ, false);
            namazScheduled++;
          }
        }
      }
    } catch (Exception ignored) {
      // Ignore malformed JSON.
    }
    return new int[] {adhanScheduled, namazScheduled};
  }

  public static void scheduleNextDay(
      Context context,
      String id,
      String name,
      int hour,
      int minute,
      String audioUrl,
      String localPath,
      String kind
  ) {
    scheduleSingleAlarm(context, id, name, hour, minute, audioUrl, localPath, kind, true);
  }

  private static void scheduleSingleAlarm(
      Context context,
      String id,
      String name,
      int hour,
      int minute,
      String audioUrl,
      String localPath,
      String kind,
      boolean forceTomorrow
  ) {
    AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
    if (am == null) return;

    String normalizedKind = KIND_NAMAZ.equals(kind) ? KIND_NAMAZ : KIND_ADHAN;
    Calendar cal = Calendar.getInstance();
    cal.set(Calendar.SECOND, 0);
    cal.set(Calendar.MILLISECOND, 0);
    cal.set(Calendar.HOUR_OF_DAY, hour);
    cal.set(Calendar.MINUTE, minute);

    if (forceTomorrow || cal.getTimeInMillis() <= System.currentTimeMillis() + 5_000L) {
      cal.add(Calendar.DAY_OF_YEAR, 1);
    }

    int reqCode = requestCodeForId(id, normalizedKind);

    Intent intent = new Intent(context, AdhanAlarmReceiver.class);
    intent.setAction(AdhanAlarmReceiver.ACTION_TRIGGER_ADHAN);
    intent.setData(Uri.parse("zayaan://alarm/" + normalizedKind + "/" + id));
    intent.putExtra("prayer_id", id);
    intent.putExtra("prayer_name", name);
    intent.putExtra("hour", hour);
    intent.putExtra("minute", minute);
    intent.putExtra("alarm_kind", normalizedKind);
    intent.putExtra(
        "audio_url",
        (audioUrl != null && !audioUrl.isEmpty())
            ? audioUrl
            : (KIND_NAMAZ.equals(normalizedKind) ? DEFAULT_NAMAZ_URL : DEFAULT_ADHAN_URL)
    );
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
