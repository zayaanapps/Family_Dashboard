package com.zayaanapps.familydashboard;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Shared Android notification helper for APK update alerts, download progress,
 * and background periodic update checks (zero external dependencies).
 */
public final class AppUpdateNotifier {
  public static final String CHANNEL_UPDATES = "apk_updates";
  public static final String CHANNEL_GENERAL = "family_notices";

  public static final String EXTRA_OPEN_UPDATE_PROMPT = "open_update_prompt";

  private static final int NOTIFICATION_ID_UPDATE_AVAILABLE = 4101;
  private static final int NOTIFICATION_ID_DOWNLOAD_PROGRESS = 4102;
  private static final int JOB_ID_UPDATE_CHECK = 4201;

  private static final long CHECK_INTERVAL_MS = 6L * 60L * 60L * 1000L; // 6 hours

  private static final String PREFS_NAME = "family_dashboard_notifications";
  private static final String KEY_LAST_NOTIFIED_TAG = "last_notified_update_tag";
  private static final String KEY_PENDING_OPEN_UPDATE = "pending_open_update_prompt";
  private static final String KEY_SKIPPED_TAG = "skipped_update_tag";

  private static final String LATEST_RELEASE_URL =
      "https://github.com/zayaanapps/Family_Dashboard/releases/latest";

  private AppUpdateNotifier() {}

  public static void ensureChannels(Context context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
    NotificationManager nm = context.getSystemService(NotificationManager.class);
    if (nm == null) return;

    NotificationChannel updatesChannel = new NotificationChannel(
      CHANNEL_UPDATES,
      "App Updates",
      NotificationManager.IMPORTANCE_HIGH
    );
    updatesChannel.setDescription("Alerts when a new Family Dashboard APK version is ready.");
    nm.createNotificationChannel(updatesChannel);

    NotificationChannel generalChannel = new NotificationChannel(
      CHANNEL_GENERAL,
      "Family Notices",
      NotificationManager.IMPORTANCE_DEFAULT
    );
    generalChannel.setDescription("General notifications from Family Dashboard.");
    nm.createNotificationChannel(generalChannel);
  }

  public static boolean hasRuntimeNotificationPermission(Context context) {
    if (Build.VERSION.SDK_INT < 33) {
      return true;
    }
    return ContextCompat.checkSelfPermission(context, "android.permission.POST_NOTIFICATIONS")
      == PackageManager.PERMISSION_GRANTED;
  }

  public static boolean isUpdateChannelEnabled(Context context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      return true;
    }
    NotificationManager nm = context.getSystemService(NotificationManager.class);
    if (nm == null) return true;
    NotificationChannel channel = nm.getNotificationChannel(CHANNEL_UPDATES);
    return channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
  }

  public static boolean areNotificationsEnabled(Context context) {
    return hasRuntimeNotificationPermission(context)
      && NotificationManagerCompat.from(context).areNotificationsEnabled();
  }

  public static void setPendingOpenUpdatePrompt(Context context, boolean pending) {
    context
      .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .putBoolean(KEY_PENDING_OPEN_UPDATE, pending)
      .apply();
  }

  public static boolean consumePendingOpenUpdatePrompt(Context context) {
    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    boolean pending = prefs.getBoolean(KEY_PENDING_OPEN_UPDATE, false);
    if (pending) {
      prefs.edit().putBoolean(KEY_PENDING_OPEN_UPDATE, false).apply();
    }
    return pending;
  }

  public static void setSkippedTag(Context context, String tagName) {
    context
      .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .putString(KEY_SKIPPED_TAG, tagName != null ? tagName : "")
      .apply();
  }

  private static String getInstalledVersion(Context context) {
    try {
      PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
      return info != null && info.versionName != null ? info.versionName : "0.0.0";
    } catch (Exception e) {
      return "0.0.0";
    }
  }

  public static int compareVersions(String a, String b) {
    String[] pa = cleanVersion(a).split("\\.");
    String[] pb = cleanVersion(b).split("\\.");
    int max = Math.max(pa.length, pb.length);
    for (int i = 0; i < max; i++) {
      int na = i < pa.length ? parsePart(pa[i]) : 0;
      int nb = i < pb.length ? parsePart(pb[i]) : 0;
      if (na != nb) return na > nb ? 1 : -1;
    }
    return 0;
  }

  private static String cleanVersion(String raw) {
    if (raw == null) return "0";
    String v = raw.trim().replaceFirst("^[vV]", "");
    int dash = v.indexOf('-');
    if (dash >= 0) v = v.substring(0, dash);
    int plus = v.indexOf('+');
    if (plus >= 0) v = v.substring(0, plus);
    return v;
  }

  private static int parsePart(String part) {
    try {
      String digits = part.replaceAll("[^0-9]", "");
      return digits.isEmpty() ? 0 : Integer.parseInt(digits);
    } catch (Exception e) {
      return 0;
    }
  }

  private static PendingIntent buildOpenAppIntent(Context context, boolean openUpdatePrompt, int requestCode) {
    Intent intent = new Intent(context, MainActivity.class);
    intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    if (openUpdatePrompt) {
      intent.putExtra(EXTRA_OPEN_UPDATE_PROMPT, true);
    }
    int flags = PendingIntent.FLAG_UPDATE_CURRENT;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      flags |= PendingIntent.FLAG_IMMUTABLE;
    }
    return PendingIntent.getActivity(context, requestCode, intent, flags);
  }

  /**
   * Shows an Android system notification that a newer APK version is ready.
   * Deduplicates per release tag unless force=true.
   */
  public static boolean showUpdateAvailableNotification(
    Context context,
    String tagName,
    String version,
    String note,
    boolean force
  ) {
    if (!areNotificationsEnabled(context) || !isUpdateChannelEnabled(context)) {
      return false;
    }
    ensureChannels(context);

    String safeTag = (tagName != null && !tagName.trim().isEmpty())
      ? tagName.trim()
      : (version != null && !version.trim().isEmpty() ? "v" + version.trim() : "");
    if (safeTag.isEmpty()) return false;

    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    if (!force) {
      String skippedTag = prefs.getString(KEY_SKIPPED_TAG, "");
      if (safeTag.equals(skippedTag)) {
        return false;
      }
      String lastTag = prefs.getString(KEY_LAST_NOTIFIED_TAG, "");
      if (safeTag.equals(lastTag)) {
        return false;
      }
    }

    String displayVersion = (version != null && !version.trim().isEmpty())
      ? version.trim().replaceFirst("^[vV]", "")
      : cleanVersion(safeTag);

    String body = (note != null && !note.trim().isEmpty())
      ? note.trim()
      : "Family Dashboard v" + displayVersion + " is ready. Tap to download and install.";

    PendingIntent tapIntent = buildOpenAppIntent(context, true, NOTIFICATION_ID_UPDATE_AVAILABLE);

    NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_UPDATES)
      .setSmallIcon(android.R.drawable.stat_sys_download_done)
      .setContentTitle("Update available: v" + displayVersion)
      .setContentText(body)
      .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setCategory(NotificationCompat.CATEGORY_RECOMMENDATION)
      .setAutoCancel(true)
      .setOnlyAlertOnce(true)
      .setContentIntent(tapIntent);

    try {
      NotificationManagerCompat.from(context).notify(NOTIFICATION_ID_UPDATE_AVAILABLE, builder.build());
      prefs.edit().putString(KEY_LAST_NOTIFIED_TAG, safeTag).apply();
      return true;
    } catch (SecurityException ignored) {
      return false;
    }
  }

  public static void showDownloadProgressNotification(Context context, int percent) {
    if (!areNotificationsEnabled(context) || !isUpdateChannelEnabled(context)) {
      return;
    }
    ensureChannels(context);

    boolean indeterminate = percent < 0;
    int safePercent = Math.max(0, Math.min(100, percent));

    NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_UPDATES)
      .setSmallIcon(android.R.drawable.stat_sys_download)
      .setContentTitle("Downloading Family Dashboard update…")
      .setContentText(indeterminate ? "Preparing download…" : safePercent + "% complete")
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setProgress(100, safePercent, indeterminate);

    try {
      NotificationManagerCompat.from(context).notify(NOTIFICATION_ID_DOWNLOAD_PROGRESS, builder.build());
    } catch (SecurityException ignored) {
      // Ignore if revoked mid-download.
    }
  }

  public static void showDownloadReadyNotification(Context context) {
    if (!areNotificationsEnabled(context) || !isUpdateChannelEnabled(context)) {
      return;
    }
    ensureChannels(context);

    PendingIntent tapIntent = buildOpenAppIntent(context, true, NOTIFICATION_ID_DOWNLOAD_PROGRESS);
    NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_UPDATES)
      .setSmallIcon(android.R.drawable.stat_sys_download_done)
      .setContentTitle("Update downloaded")
      .setContentText("Tap to finish installing the latest Family Dashboard APK.")
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .setContentIntent(tapIntent);

    try {
      NotificationManagerCompat.from(context).notify(NOTIFICATION_ID_DOWNLOAD_PROGRESS, builder.build());
    } catch (SecurityException ignored) {
      // Ignore.
    }
  }

  public static void cancelDownloadNotification(Context context) {
    try {
      NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID_DOWNLOAD_PROGRESS);
    } catch (Exception ignored) {
      // Ignore.
    }
  }

  public static boolean showGeneralNotification(
    Context context,
    String title,
    String message,
    int notificationId
  ) {
    if (!areNotificationsEnabled(context)) return false;
    ensureChannels(context);

    PendingIntent tapIntent = buildOpenAppIntent(context, false, notificationId);
    NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_GENERAL)
      .setSmallIcon(android.R.drawable.ic_popup_reminder)
      .setContentTitle(title != null && !title.trim().isEmpty() ? title.trim() : "Family Dashboard")
      .setContentText(message != null ? message.trim() : "")
      .setStyle(new NotificationCompat.BigTextStyle().bigText(message != null ? message.trim() : ""))
      .setPriority(NotificationCompat.PRIORITY_DEFAULT)
      .setAutoCancel(true)
      .setContentIntent(tapIntent);

    try {
      NotificationManagerCompat.from(context).notify(notificationId, builder.build());
      return true;
    } catch (SecurityException ignored) {
      return false;
    }
  }

  public static void schedulePeriodicCheck(Context context) {
    try {
      JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
      if (scheduler == null) return;

      ComponentName serviceComponent = new ComponentName(context, AppUpdateCheckService.class);
      JobInfo.Builder builder = new JobInfo.Builder(JOB_ID_UPDATE_CHECK, serviceComponent)
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
        .setPeriodic(CHECK_INTERVAL_MS)
        .setPersisted(true);

      scheduler.schedule(builder.build());
    } catch (Exception ignored) {
      // Ignore OEM restrictions or missing boot permission gracefully.
    }
  }

  /**
   * Resolves the latest GitHub release tag via redirect (no API rate limit)
   * and fires an Android notification if newer than the installed APK.
   */
  public static boolean checkAndNotifyIfUpdateAvailable(Context context, boolean force) {
    if (!areNotificationsEnabled(context) || !isUpdateChannelEnabled(context)) {
      return false;
    }

    HttpURLConnection conn = null;
    try {
      conn = (HttpURLConnection) new URL(LATEST_RELEASE_URL).openConnection();
      conn.setInstanceFollowRedirects(false);
      conn.setConnectTimeout(12000);
      conn.setReadTimeout(12000);
      conn.setRequestMethod("GET");
      conn.setRequestProperty(
        "User-Agent",
        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36"
      );
      conn.getResponseCode();
      String location = conn.getHeaderField("Location");
      if (location == null || !location.contains("/releases/tag/")) {
        return false;
      }

      String resolvedUrl = new URL(new URL(LATEST_RELEASE_URL), location).toString();
      int idx = resolvedUrl.indexOf("/releases/tag/");
      String tagName = resolvedUrl
        .substring(idx + "/releases/tag/".length())
        .split("[/?#]")[0]
        .trim();
      if (tagName.isEmpty()) return false;

      String remoteVersion = cleanVersion(tagName);
      String installedVersion = getInstalledVersion(context);

      if (compareVersions(remoteVersion, installedVersion) > 0) {
        return showUpdateAvailableNotification(context, tagName, remoteVersion, null, force);
      }
      return false;
    } catch (Exception ignored) {
      return false;
    } finally {
      if (conn != null) {
        conn.disconnect();
      }
    }
  }
}
