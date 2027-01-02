package com.zayaanapps.familydashboard;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import java.io.File;
import java.io.FileInputStream;

/**
 * Foreground service that keeps a WakeLock held and plays either Adhan audio or
 * the simple mild Namaz timing chime reliably even after long screen-off / Doze mode.
 */
public class AdhanPlaybackService extends Service {
  public static final String ACTION_START_ADHAN = "com.zayaanapps.familydashboard.ACTION_START_ADHAN";
  public static final String ACTION_START_NAMAZ = "com.zayaanapps.familydashboard.ACTION_START_NAMAZ";
  public static final String ACTION_START_PREVIEW = "com.zayaanapps.familydashboard.ACTION_START_PREVIEW";
  public static final String ACTION_START_NAMAZ_PREVIEW = "com.zayaanapps.familydashboard.ACTION_START_NAMAZ_PREVIEW";
  public static final String ACTION_STOP_ADHAN = "com.zayaanapps.familydashboard.ACTION_STOP_ADHAN";

  public static final String CHANNEL_ADHAN = "adhan_alarms";
  private static final int NOTIFICATION_ID_ADHAN = 7201;
  private static final long MAX_WAKELOCK_MS = 4 * 60 * 1000L;

  private MediaPlayer activePlayer;
  private PowerManager.WakeLock wakeLock;

  public static void startAlarmPlayback(
      Context context,
      String prayerName,
      String audioUrl,
      String localPath,
      String kind
  ) {
    boolean isNamaz = AdhanAlarmScheduler.KIND_NAMAZ.equals(kind);
    Intent intent = new Intent(context, AdhanPlaybackService.class);
    intent.setAction(isNamaz ? ACTION_START_NAMAZ : ACTION_START_ADHAN);
    intent.putExtra("prayer_name", prayerName);
    intent.putExtra("audio_url", audioUrl);
    intent.putExtra("local_path", localPath);
    intent.putExtra("alarm_kind", isNamaz ? AdhanAlarmScheduler.KIND_NAMAZ : AdhanAlarmScheduler.KIND_ADHAN);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      context.startForegroundService(intent);
    } else {
      context.startService(intent);
    }
  }

  public static void startPreviewPlayback(
      Context context,
      String audioUrl,
      String localPath,
      String kind
  ) {
    boolean isNamaz = AdhanAlarmScheduler.KIND_NAMAZ.equals(kind);
    Intent intent = new Intent(context, AdhanPlaybackService.class);
    intent.setAction(isNamaz ? ACTION_START_NAMAZ_PREVIEW : ACTION_START_PREVIEW);
    intent.putExtra("prayer_name", isNamaz ? "Namaz Sound Preview" : "Adhan Preview");
    intent.putExtra("audio_url", audioUrl);
    intent.putExtra("local_path", localPath);
    intent.putExtra("alarm_kind", isNamaz ? AdhanAlarmScheduler.KIND_NAMAZ : AdhanAlarmScheduler.KIND_ADHAN);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      context.startForegroundService(intent);
    } else {
      context.startService(intent);
    }
  }

  public static void stopPlayback(Context context) {
    Intent intent = new Intent(context, AdhanPlaybackService.class);
    intent.setAction(ACTION_STOP_ADHAN);
    try {
      context.stopService(intent);
    } catch (Exception ignored) {
      // Service may not be running.
    }
  }

  public static void ensureChannel(Context context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
    NotificationManager nm = context.getSystemService(NotificationManager.class);
    if (nm == null) return;
    NotificationChannel ch = new NotificationChannel(
        CHANNEL_ADHAN,
        "Adhan & Namaz Prayer Alarms",
        NotificationManager.IMPORTANCE_HIGH
    );
    ch.setDescription("Daily prayer Adhan and Namaz timing alerts.");
    ch.setSound(null, null);
    ch.enableVibration(true);
    ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
    nm.createNotificationChannel(ch);
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    if (intent == null || ACTION_STOP_ADHAN.equals(intent.getAction())) {
      releaseResources();
      stopForegroundCompat();
      stopSelf();
      return START_NOT_STICKY;
    }

    String action = intent.getAction();
    boolean isPreview = ACTION_START_PREVIEW.equals(action) || ACTION_START_NAMAZ_PREVIEW.equals(action);
    boolean isNamaz =
        ACTION_START_NAMAZ.equals(action) ||
        ACTION_START_NAMAZ_PREVIEW.equals(action) ||
        AdhanAlarmScheduler.KIND_NAMAZ.equals(intent.getStringExtra("alarm_kind"));

    String prayerName = intent.getStringExtra("prayer_name");
    String audioUrl = intent.getStringExtra("audio_url");
    String localPath = intent.getStringExtra("local_path");

    if (prayerName == null || prayerName.isEmpty()) {
      prayerName = "Prayer";
    }

    if (isNamaz) {
      if (audioUrl == null || audioUrl.isEmpty()) {
        audioUrl = AdhanAlarmScheduler.getNamazAudioUrl(this);
      }
      String bundledNamaz = AdhanAlarmScheduler.ensureBundledNamazFile(this);
      if (bundledNamaz != null && !bundledNamaz.isEmpty()) {
        localPath = bundledNamaz;
      }
    } else {
      if (audioUrl == null || audioUrl.isEmpty()) {
        audioUrl = AdhanAlarmScheduler.getAudioUrl(this);
      }
      String bundledPath = AdhanAlarmScheduler.ensureBundledAdhanFile(this);
      if (bundledPath != null && !bundledPath.isEmpty()) {
        localPath = bundledPath;
      } else if (localPath == null || localPath.isEmpty()) {
        localPath = AdhanAlarmScheduler.getLocalAudioPath(this);
      }
    }

    ensureChannel(this);
    Notification notification = buildNotification(prayerName, isPreview, isNamaz);
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(
          NOTIFICATION_ID_ADHAN,
          notification,
          ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
      );
    } else {
      startForeground(NOTIFICATION_ID_ADHAN, notification);
    }

    acquireWakeLock();
    startMediaPlayback(audioUrl, localPath, !isPreview, isNamaz);
    return START_NOT_STICKY;
  }

  private Notification buildNotification(String prayerName, boolean isPreview, boolean isNamaz) {
    Intent stopIntent = new Intent(this, AdhanAlarmReceiver.class);
    stopIntent.setAction(AdhanAlarmReceiver.ACTION_STOP_ADHAN);
    PendingIntent stopPi = PendingIntent.getBroadcast(
        this,
        7202,
        stopIntent,
        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
    );

    Intent openIntent = new Intent(this, MainActivity.class);
    openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    PendingIntent openPi = PendingIntent.getActivity(
        this,
        7203,
        openIntent,
        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
    );

    String title;
    String text;
    if (isNamaz) {
      title = isPreview ? "Playing Mild Namaz Sound" : (prayerName + " Namaz Time");
      text = isPreview ? "Tap Dismiss to stop preview." : ("It is time for " + prayerName + " Namaz.");
    } else {
      title = isPreview ? "Playing Adhan Preview" : (prayerName + " Time — Adhan");
      text = isPreview ? "Tap Stop Adhan to end preview." : ("It is time for " + prayerName + " prayer.");
    }

    NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ADHAN)
        .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
        .setContentTitle(title)
        .setContentText(text)
        .setPriority(NotificationCompat.PRIORITY_MAX)
        .setCategory(NotificationCompat.CATEGORY_ALARM)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setOngoing(!isPreview)
        .setAutoCancel(isPreview)
        .setContentIntent(openPi)
        .addAction(android.R.drawable.ic_media_pause, isNamaz ? "Dismiss" : "Stop Adhan", stopPi)
        .setDeleteIntent(stopPi);

    if (!isPreview) {
      builder.setFullScreenIntent(openPi, true);
    }

    return builder.build();
  }

  private void acquireWakeLock() {
    if (wakeLock != null && wakeLock.isHeld()) {
      return;
    }
    PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
    if (pm != null) {
      wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "zayaan:adhan_playback");
      wakeLock.setReferenceCounted(false);
      wakeLock.acquire(MAX_WAKELOCK_MS);
    }
  }

  private void startMediaPlayback(
      String audioUrl,
      String localPath,
      boolean fallbackToRingtone,
      boolean isNamaz
  ) {
    releasePlayerOnly();
    MediaPlayer mp = new MediaPlayer();
    activePlayer = mp;
    try {
      AudioAttributes attrs = new AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_ALARM)
          .setContentType(isNamaz ? AudioAttributes.CONTENT_TYPE_SONIFICATION : AudioAttributes.CONTENT_TYPE_MUSIC)
          .build();
      mp.setAudioAttributes(attrs);
      mp.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
      mp.setLooping(false);

      boolean usedLocalFile = false;
      if (localPath != null && !localPath.isEmpty()) {
        File file = new File(localPath);
        if (file.exists() && file.length() > 10_240L) {
          FileInputStream fis = new FileInputStream(file);
          try {
            mp.setDataSource(fis.getFD());
            usedLocalFile = true;
          } finally {
            try {
              fis.close();
            } catch (Exception ignored) {
            }
          }
        }
      }

      if (!usedLocalFile) {
        mp.setDataSource(audioUrl);
      }

      mp.setOnPreparedListener(player -> {
        try {
          if (isNamaz) {
            player.setVolume(0.65f, 0.65f);
          }
          player.start();
        } catch (Exception ignored) {
          if (fallbackToRingtone) {
            playFallbackRingtone(isNamaz);
          } else {
            finishService();
          }
        }
      });
      mp.setOnCompletionListener(player -> finishService());
      mp.setOnErrorListener((player, what, extra) -> {
        if (fallbackToRingtone) {
          playFallbackRingtone(isNamaz);
        } else {
          finishService();
        }
        return true;
      });
      mp.prepareAsync();
    } catch (Exception ignored) {
      if (fallbackToRingtone) {
        playFallbackRingtone(isNamaz);
      } else {
        finishService();
      }
    }
  }

  private void playFallbackRingtone(boolean isNamaz) {
    releasePlayerOnly();
    try {
      Uri uri = RingtoneManager.getDefaultUri(
          isNamaz ? RingtoneManager.TYPE_NOTIFICATION : RingtoneManager.TYPE_ALARM
      );
      if (uri == null) {
        uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
      }
      if (uri == null) {
        finishService();
        return;
      }
      MediaPlayer mp = new MediaPlayer();
      activePlayer = mp;
      AudioAttributes attrs = new AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_ALARM)
          .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
          .build();
      mp.setAudioAttributes(attrs);
      mp.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
      mp.setDataSource(this, uri);
      mp.setLooping(false);
      if (isNamaz) {
        mp.setVolume(0.65f, 0.65f);
      }
      mp.setOnCompletionListener(player -> finishService());
      mp.setOnErrorListener((player, what, extra) -> {
        finishService();
        return true;
      });
      mp.prepare();
      mp.start();
    } catch (Exception ignored) {
      finishService();
    }
  }

  private void finishService() {
    releaseResources();
    stopForegroundCompat();
    stopSelf();
  }

  private void stopForegroundCompat() {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
        stopForeground(STOP_FOREGROUND_REMOVE);
      } else {
        stopForeground(true);
      }
    } catch (Exception ignored) {
    }
  }

  private void releasePlayerOnly() {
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
  }

  private void releaseResources() {
    releasePlayerOnly();
    if (wakeLock != null && wakeLock.isHeld()) {
      try {
        wakeLock.release();
      } catch (Exception ignored) {
      }
    }
    wakeLock = null;
  }

  @Override
  public void onDestroy() {
    releaseResources();
    super.onDestroy();
  }

  @Nullable
  @Override
  public IBinder onBind(Intent intent) {
    return null;
  }
}
