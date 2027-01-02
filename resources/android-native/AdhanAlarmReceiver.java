package com.zayaanapps.familydashboard;

import android.app.AlarmManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Triggers daily Adhan & Namaz timing playback through AdhanPlaybackService,
 * handles Stop actions, and reschedules alarms on reboot, clock changes, or exact-alarm grant.
 */
public class AdhanAlarmReceiver extends BroadcastReceiver {
  public static final String ACTION_TRIGGER_ADHAN = "com.zayaanapps.familydashboard.ACTION_TRIGGER_ADHAN";
  public static final String ACTION_STOP_ADHAN = "com.zayaanapps.familydashboard.ACTION_STOP_ADHAN";

  @Override
  public void onReceive(Context context, Intent intent) {
    if (intent == null || intent.getAction() == null) return;
    String action = intent.getAction();

    if (ACTION_STOP_ADHAN.equals(action)) {
      AdhanPlaybackService.stopPlayback(context.getApplicationContext());
      return;
    }

    if (
        Intent.ACTION_BOOT_COMPLETED.equals(action) ||
        Intent.ACTION_TIME_CHANGED.equals(action) ||
        Intent.ACTION_TIMEZONE_CHANGED.equals(action) ||
        AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(action)
    ) {
      AdhanAlarmScheduler.rescheduleSavedAlarms(context.getApplicationContext());
      return;
    }

    if (ACTION_TRIGGER_ADHAN.equals(action)) {
      Context appCtx = context.getApplicationContext();
      String id = intent.getStringExtra("prayer_id");
      String name = intent.getStringExtra("prayer_name");
      int hour = intent.getIntExtra("hour", -1);
      int minute = intent.getIntExtra("minute", -1);
      String kind = intent.getStringExtra("alarm_kind");
      if (!AdhanAlarmScheduler.KIND_NAMAZ.equals(kind)) {
        kind = AdhanAlarmScheduler.KIND_ADHAN;
      }
      String audioUrl = intent.getStringExtra("audio_url");
      String localPath = intent.getStringExtra("local_path");

      if (audioUrl == null || audioUrl.isEmpty()) {
        audioUrl = AdhanAlarmScheduler.KIND_NAMAZ.equals(kind)
            ? AdhanAlarmScheduler.getNamazAudioUrl(appCtx)
            : AdhanAlarmScheduler.getAudioUrl(appCtx);
      }
      if (localPath == null || localPath.isEmpty()) {
        localPath = AdhanAlarmScheduler.KIND_NAMAZ.equals(kind)
            ? AdhanAlarmScheduler.ensureBundledNamazFile(appCtx)
            : AdhanAlarmScheduler.getLocalAudioPath(appCtx);
      }
      if (name == null || name.isEmpty()) {
        name = "Prayer";
      }

      if (id != null && !id.isEmpty() && hour >= 0 && minute >= 0) {
        AdhanAlarmScheduler.scheduleNextDay(appCtx, id, name, hour, minute, audioUrl, localPath, kind);
      }

      try {
        AdhanPlaybackService.startAlarmPlayback(appCtx, name, audioUrl, localPath, kind);
      } catch (Exception ignored) {
        // Guard against unexpected foreground start restriction on rare ROMs.
      }
    }
  }
}
