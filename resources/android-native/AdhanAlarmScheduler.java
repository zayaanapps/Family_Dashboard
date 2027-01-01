package com.zayaanapps.familydashboard;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import java.util.Calendar;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Persists and schedules daily prayer Adhan alarms using Android AlarmManager.
 */
public final class AdhanAlarmScheduler {
  private static final String PREFS_NAME = "family_adhan_alarms";
  private static final String KEY_ALARMS_JSON = "alarms_json";
  private static final String KEY_AUDIO_URL = "audio_url";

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

  public static void saveConfig(Context context, String alarmsJson, String audioUrl) {
    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    prefs.edit()
        .putString(KEY_ALARMS_JSON, alarmsJson != null ? alarmsJson : "[]")
        .putString(KEY_AUDIO_URL, (audioUrl != null && !audioUrl.isEmpty()) ? audioUrl : DEFAULT_ADHAN_URL)
        .apply();
  }

  public static String getAudioUrl(Context context) {
    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    String url = prefs.getString(KEY_AUDIO_URL, DEFAULT_ADHAN_URL);
    return (url != null && !url.isEmpty()) ? url : DEFAULT_ADHAN_URL;
  }

  public static int syncAlarms(Context context, String alarmsJson, String audioUrl) {
    saveConfig(context, alarmsJson, audioUrl);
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
        scheduleSingleAlarm(context, id, name, hour, minute, audioUrl, false);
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
      String audioUrl
  ) {
    scheduleSingleAlarm(context, id, name, hour, minute, audioUrl, true);
  }

  private static void scheduleSingleAlarm(
      Context context,
      String id,
      String name,
      int hour,
      int minute,
      String audioUrl,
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

    Intent intent = new Intent(context, AdhanAlarmReceiver.class);
    intent.setAction(AdhanAlarmReceiver.ACTION_TRIGGER_ADHAN);
    intent.putExtra("prayer_id", id);
    intent.putExtra("prayer_name", name);
    intent.putExtra("hour", hour);
    intent.putExtra("minute", minute);
    intent.putExtra("audio_url", (audioUrl != null && !audioUrl.isEmpty()) ? audioUrl : DEFAULT_ADHAN_URL);

    PendingIntent pi = PendingIntent.getBroadcast(
        context,
        requestCodeForId(id),
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
    );

    long triggerAt = cal.getTimeInMillis();
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && canScheduleExactAlarms(context)) {
        am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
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
