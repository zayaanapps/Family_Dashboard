package com.zayaanapps.familydashboard;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import androidx.core.app.NotificationCompat;

/**
 * Triggers daily Adhan audio playback and high-priority notification with a Stop button,
 * and reschedules alarms after reboot or clock changes.
 */
public class AdhanAlarmReceiver extends BroadcastReceiver {
  public static final String ACTION_TRIGGER_ADHAN = "com.zayaanapps.familydashboard.ACTION_TRIGGER_ADHAN";
  public static final String ACTION_STOP_ADHAN = "com.zayaanapps.familydashboard.ACTION_STOP_ADHAN";

  private static final String CHANNEL_ADHAN = "adhan_alarms";
  private static final int NOTIFICATION_ID_ADHAN = 7201;

  private static MediaPlayer activePlayer;

  public static synchronized void stopAdhanPlayback(Context context) {
    if (activePlayer != null) {
      try {
        if (activePlayer.isPlaying()) {
          activePlayer.stop();
        }
      } catch (Exception ignored) {
      }
      try {
        activePlayer.release();
      } catch (Exception ignored) {
      }
      activePlayer = null;
    }
    NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
    if (nm != null) {
      nm.cancel(NOTIFICATION_ID_ADHAN);
    }
  }

  public static synchronized void playAdhanAudio(Context context, String audioUrl, boolean fallbackToRingtone) {
    stopAdhanPlayback(context);
    MediaPlayer mp = new MediaPlayer();
    activePlayer = mp;
    try {
      AudioAttributes attrs = new AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_ALARM)
          .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
          .build();
      mp.setAudioAttributes(attrs);
      mp.setDataSource(audioUrl);
      mp.setOnPreparedListener(MediaPlayer::start);
      mp.setOnCompletionListener(player -> stopAdhanPlayback(context));
      mp.setOnErrorListener((player, what, extra) -> {
        if (fallbackToRingtone) {
          playFallbackRingtone(context);
        } else {
          stopAdhanPlayback(context);
        }
        return true;
      });
      mp.prepareAsync();
    } catch (Exception ignored) {
      if (fallbackToRingtone) {
        playFallbackRingtone(context);
      } else {
        stopAdhanPlayback(context);
      }
    }
  }

  private static synchronized void playFallbackRingtone(Context context) {
    try {
      if (activePlayer != null) {
        activePlayer.release();
        activePlayer = null;
      }
      Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
      if (uri == null) {
        uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
      }
      if (uri == null) return;
      MediaPlayer mp = new MediaPlayer();
      activePlayer = mp;
      AudioAttributes attrs = new AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_ALARM)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build();
      mp.setAudioAttributes(attrs);
      mp.setDataSource(context, uri);
      mp.setLooping(false);
      mp.setOnCompletionListener(player -> stopAdhanPlayback(context));
      mp.prepare();
      mp.start();
    } catch (Exception ignored) {
      activePlayer = null;
    }
  }

  private static void ensureChannel(Context context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
    NotificationManager nm = context.getSystemService(NotificationManager.class);
    if (nm == null) return;
    NotificationChannel ch = new NotificationChannel(
        CHANNEL_ADHAN,
        "Adhan Prayer Alarms",
        NotificationManager.IMPORTANCE_HIGH
    );
    ch.setDescription("Daily prayer time Adhan alerts.");
    ch.setSound(null, null);
    ch.enableVibration(true);
    nm.createNotificationChannel(ch);
  }

  @Override
  public void onReceive(Context context, Intent intent) {
    if (intent == null || intent.getAction() == null) return;
    String action = intent.getAction();

    if (ACTION_STOP_ADHAN.equals(action)) {
      stopAdhanPlayback(context);
      return;
    }

    if (
        Intent.ACTION_BOOT_COMPLETED.equals(action) ||
        Intent.ACTION_TIME_CHANGED.equals(action) ||
        Intent.ACTION_TIMEZONE_CHANGED.equals(action)
    ) {
      AdhanAlarmScheduler.rescheduleSavedAlarms(context);
      return;
    }

    if (ACTION_TRIGGER_ADHAN.equals(action)) {
      PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
      PowerManager.WakeLock wakeLock = null;
      if (pm != null) {
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "zayaan:adhan_wake");
        wakeLock.acquire(180_000L);
      }

      try {
        String id = intent.getStringExtra("prayer_id");
        String name = intent.getStringExtra("prayer_name");
        int hour = intent.getIntExtra("hour", -1);
        int minute = intent.getIntExtra("minute", -1);
        String audioUrl = intent.getStringExtra("audio_url");
        if (audioUrl == null || audioUrl.isEmpty()) {
          audioUrl = AdhanAlarmScheduler.getAudioUrl(context);
        }
        if (name == null || name.isEmpty()) {
          name = "Prayer";
        }

        // Reschedule tomorrow immediately so the alarm repeats daily.
        if (id != null && !id.isEmpty() && hour >= 0 && minute >= 0) {
          AdhanAlarmScheduler.scheduleNextDay(context, id, name, hour, minute, audioUrl);
        }

        ensureChannel(context);

        Intent stopIntent = new Intent(context, AdhanAlarmReceiver.class);
        stopIntent.setAction(ACTION_STOP_ADHAN);
        PendingIntent stopPi = PendingIntent.getBroadcast(
            context,
            7202,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPi = PendingIntent.getActivity(
            context,
            7203,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ADHAN)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle(name + " Time — Adhan")
            .setContentText("It is time for " + name + " prayer.")
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setAutoCancel(true)
            .setContentIntent(openPi)
            .addAction(android.R.drawable.ic_media_pause, "Stop Adhan", stopPi)
            .setDeleteIntent(stopPi);

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
          nm.notify(NOTIFICATION_ID_ADHAN, builder.build());
        }

        playAdhanAudio(context.getApplicationContext(), audioUrl, true);
      } finally {
        if (wakeLock != null && wakeLock.isHeld()) {
          wakeLock.release();
        }
      }
    }
  }
}
