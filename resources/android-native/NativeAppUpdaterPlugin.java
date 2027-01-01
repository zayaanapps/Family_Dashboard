package com.zayaanapps.familydashboard;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(
  name = "NativeAppUpdater",
  permissions = {
    @Permission(
      alias = "notifications",
      strings = { "android.permission.POST_NOTIFICATIONS" }
    )
  }
)
public class NativeAppUpdaterPlugin extends Plugin {
  private final ExecutorService executor = Executors.newSingleThreadExecutor();
  private static final int MAX_REDIRECTS = 6;
  private static final String APK_FILE_NAME = "Family-Dashboard-update.apk";

  private boolean isAllowedHttpsUrl(String rawUrl) {
    try {
      URL url = new URL(rawUrl);
      if (!"https".equalsIgnoreCase(url.getProtocol())) return false;
      String host = url.getHost().toLowerCase();
      return host.equals("github.com")
        || host.endsWith(".github.com")
        || host.equals("githubusercontent.com")
        || host.endsWith(".githubusercontent.com");
    } catch (Exception e) {
      return false;
    }
  }

  @PluginMethod
  public void canInstallPackages(PluginCall call) {
    JSObject res = new JSObject();
    boolean allowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.O
      || getContext().getPackageManager().canRequestPackageInstalls();
    res.put("allowed", allowed);
    call.resolve(res);
  }

  @PluginMethod
  public void openInstallPermissionSettings(PluginCall call) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Intent intent = new Intent(
        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
        Uri.parse("package:" + getContext().getPackageName())
      );
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getContext().startActivity(intent);
    }
    call.resolve();
  }

  private JSObject buildNotificationStatus() {
    JSObject res = new JSObject();
    boolean permissionGranted = AppUpdateNotifier.hasRuntimeNotificationPermission(getContext());
    boolean enabled = AppUpdateNotifier.areNotificationsEnabled(getContext());
    boolean channelEnabled = AppUpdateNotifier.isUpdateChannelEnabled(getContext());
    res.put("enabled", enabled && channelEnabled);
    res.put("permissionGranted", permissionGranted);
    res.put("channelEnabled", channelEnabled);
    res.put("sdkInt", Build.VERSION.SDK_INT);
    return res;
  }

  @PluginMethod
  public void getNotificationStatus(PluginCall call) {
    AppUpdateNotifier.ensureChannels(getContext());
    call.resolve(buildNotificationStatus());
  }

  @PluginMethod
  public void requestNotificationPermission(PluginCall call) {
    AppUpdateNotifier.ensureChannels(getContext());
    AppUpdateNotifier.schedulePeriodicCheck(getContext());

    if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
      call.resolve(buildNotificationStatus());
      return;
    }

    requestPermissionForAlias("notifications", call, "notificationsPermissionCallback");
  }

  @PermissionCallback
  private void notificationsPermissionCallback(PluginCall call) {
    AppUpdateNotifier.ensureChannels(getContext());
    AppUpdateNotifier.schedulePeriodicCheck(getContext());
    call.resolve(buildNotificationStatus());
  }

  @PluginMethod
  public void openNotificationSettings(PluginCall call) {
    try {
      Intent intent = new Intent();
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        intent.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
        intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
      } else {
        intent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(Uri.parse("package:" + getContext().getPackageName()));
      }
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getContext().startActivity(intent);
      call.resolve();
    } catch (Exception e) {
      call.reject("Unable to open notification settings.", "SETTINGS_ERROR");
    }
  }

  @PluginMethod
  public void notifyUpdateAvailable(PluginCall call) {
    String tagName = call.getString("tagName", "");
    String version = call.getString("version", "");
    String note = call.getString("note", "");
    boolean force = Boolean.TRUE.equals(call.getBoolean("force", false));
    boolean shown = AppUpdateNotifier.showUpdateAvailableNotification(
      getContext(),
      tagName,
      version,
      note,
      force
    );
    JSObject res = new JSObject();
    res.put("shown", shown);
    call.resolve(res);
  }

  @PluginMethod
  public void sendNotification(PluginCall call) {
    String title = call.getString("title", "Family Dashboard");
    String message = call.getString("message", "");
    int id = call.getInt("id", (int) (System.currentTimeMillis() & 0x7fffffff));
    boolean shown = AppUpdateNotifier.showGeneralNotification(
      getContext(),
      title,
      message,
      id
    );
    JSObject res = new JSObject();
    res.put("shown", shown);
    call.resolve(res);
  }

  @PluginMethod
  public void markVersionSkipped(PluginCall call) {
    String tagName = call.getString("tagName", "");
    AppUpdateNotifier.setSkippedTag(getContext(), tagName);
    call.resolve();
  }

  @PluginMethod
  public void consumePendingUpdateOpen(PluginCall call) {
    JSObject res = new JSObject();
    res.put("shouldOpen", AppUpdateNotifier.consumePendingOpenUpdatePrompt(getContext()));
    call.resolve(res);
  }

  @PluginMethod
  public void checkLatestRelease(PluginCall call) {
    final String latestUrl = "https://github.com/zayaanapps/Family_Dashboard/releases/latest";
    executor.execute(() -> {
      HttpURLConnection conn = null;
      try {
        conn = (HttpURLConnection) new URL(latestUrl).openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setConnectTimeout(12000);
        conn.setReadTimeout(12000);
        conn.setRequestMethod("GET");
        conn.setRequestProperty(
          "User-Agent",
          "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36"
        );
        int code = conn.getResponseCode();
        String location = conn.getHeaderField("Location");
        conn.disconnect();
        conn = null;

        if (location == null || !location.contains("/releases/tag/")) {
          call.reject("Could not resolve latest release tag (HTTP " + code + ").", "CHECK_FAILED");
          return;
        }

        String resolvedUrl = new URL(new URL(latestUrl), location).toString();
        int idx = resolvedUrl.indexOf("/releases/tag/");
        String tagName = resolvedUrl
          .substring(idx + "/releases/tag/".length())
          .split("[/?#]")[0]
          .trim();
        if (tagName.isEmpty()) {
          call.reject("Empty release tag.", "CHECK_FAILED");
          return;
        }

        String version = tagName.replaceFirst("^[vV]", "");
        String downloadUrl =
          "https://github.com/zayaanapps/Family_Dashboard/releases/download/"
            + tagName
            + "/Family-Dashboard.apk";

        long apkSizeBytes = 0;
        try {
          String current = downloadUrl;
          for (int i = 0; i < MAX_REDIRECTS; i++) {
            if (!isAllowedHttpsUrl(current)) break;
            HttpURLConnection headConn = (HttpURLConnection) new URL(current).openConnection();
            headConn.setInstanceFollowRedirects(false);
            headConn.setRequestMethod("HEAD");
            headConn.setConnectTimeout(8000);
            headConn.setReadTimeout(8000);
            int hc = headConn.getResponseCode();
            if (hc == HttpURLConnection.HTTP_MOVED_PERM
              || hc == HttpURLConnection.HTTP_MOVED_TEMP
              || hc == HttpURLConnection.HTTP_SEE_OTHER
              || hc == 307
              || hc == 308) {
              String next = headConn.getHeaderField("Location");
              headConn.disconnect();
              if (next == null) break;
              current = new URL(new URL(current), next).toString();
              continue;
            }
            if (hc >= 200 && hc < 300) {
              long len = headConn.getContentLengthLong();
              if (len > 0) apkSizeBytes = len;
            }
            headConn.disconnect();
            break;
          }
        } catch (Exception ignored) {
          // Size lookup is optional.
        }

        JSObject res = new JSObject();
        res.put("tagName", tagName);
        res.put("version", version);
        res.put("name", "Family Dashboard " + tagName);
        res.put("downloadUrl", downloadUrl);
        res.put("htmlUrl", resolvedUrl);
        res.put("apkSizeBytes", apkSizeBytes);
        call.resolve(res);
      } catch (Exception e) {
        call.reject(
          e.getMessage() != null ? e.getMessage() : "Unable to check latest release.",
          "CHECK_FAILED"
        );
      } finally {
        if (conn != null) {
          conn.disconnect();
        }
      }
    });
  }

  @PluginMethod
  public void downloadAndInstall(PluginCall call) {
    String urlString = call.getString("url");
    if (urlString == null || !isAllowedHttpsUrl(urlString)) {
      call.reject("Invalid APK download URL.", "INVALID_URL");
      return;
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
      && !getContext().getPackageManager().canRequestPackageInstalls()) {
      Intent intent = new Intent(
        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
        Uri.parse("package:" + getContext().getPackageName())
      );
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getContext().startActivity(intent);
      call.reject(
        "Allow \"Install unknown apps\" for Family Dashboard, then tap Update now again.",
        "PERMISSION_REQUIRED"
      );
      return;
    }

    executor.execute(() -> {
      HttpURLConnection conn = null;
      File outFile = new File(getContext().getCacheDir(), APK_FILE_NAME);
      try {
        String currentUrl = urlString;
        int redirects = 0;

        while (true) {
          if (!isAllowedHttpsUrl(currentUrl)) {
            throw new SecurityException("Blocked redirect to untrusted host.");
          }
          conn = (HttpURLConnection) new URL(currentUrl).openConnection();
          conn.setInstanceFollowRedirects(false);
          conn.setConnectTimeout(15000);
          conn.setReadTimeout(30000);
          conn.setRequestProperty("User-Agent", "FamilyDashboardAPK-Updater");
          conn.setRequestProperty("Accept", "application/octet-stream");
          int code = conn.getResponseCode();

          if (code == HttpURLConnection.HTTP_MOVED_PERM
            || code == HttpURLConnection.HTTP_MOVED_TEMP
            || code == HttpURLConnection.HTTP_SEE_OTHER
            || code == 307
            || code == 308) {
            String location = conn.getHeaderField("Location");
            conn.disconnect();
            if (location == null || ++redirects > MAX_REDIRECTS) {
              throw new IllegalStateException("Too many redirects while downloading update.");
            }
            currentUrl = new URL(new URL(currentUrl), location).toString();
            continue;
          }

          if (code < 200 || code >= 300) {
            throw new IllegalStateException("Download failed (HTTP " + code + ").");
          }
          break;
        }

        long totalBytes = conn.getContentLengthLong();
        long downloadedBytes = 0;
        int lastPercent = -1;

        if (outFile.exists()) {
          //noinspection ResultOfMethodCallIgnored
          outFile.delete();
        }

        try (InputStream in = new BufferedInputStream(conn.getInputStream());
             FileOutputStream out = new FileOutputStream(outFile)) {
          byte[] buffer = new byte[16384];
          int count;
          while ((count = in.read(buffer)) != -1) {
            out.write(buffer, 0, count);
            downloadedBytes += count;
            int percent = totalBytes > 0
              ? (int) Math.min(100, (downloadedBytes * 100L) / totalBytes)
              : -1;
            if (percent != lastPercent && (percent >= 0 || downloadedBytes % (128 * 1024) == 0)) {
              lastPercent = percent;
              JSObject progress = new JSObject();
              progress.put("percent", percent);
              progress.put("downloadedBytes", downloadedBytes);
              progress.put("totalBytes", totalBytes);
              notifyListeners("downloadProgress", progress);
              if (percent < 0 || percent % 5 == 0 || percent == 100) {
                AppUpdateNotifier.showDownloadProgressNotification(getContext(), percent);
              }
            }
          }
          out.flush();
        }

        JSObject doneProgress = new JSObject();
        doneProgress.put("percent", 100);
        doneProgress.put("downloadedBytes", downloadedBytes);
        doneProgress.put("totalBytes", totalBytes > 0 ? totalBytes : downloadedBytes);
        notifyListeners("downloadProgress", doneProgress);
        AppUpdateNotifier.showDownloadReadyNotification(getContext());

        Uri apkUri = FileProvider.getUriForFile(
          getContext(),
          getContext().getPackageName() + ".fileprovider",
          outFile
        );

        Intent installIntent = new Intent(Intent.ACTION_VIEW);
        installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
        installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(installIntent);

        JSObject res = new JSObject();
        res.put("started", true);
        call.resolve(res);
      } catch (Exception e) {
        AppUpdateNotifier.cancelDownloadNotification(getContext());
        call.reject(
          e.getMessage() != null ? e.getMessage() : "Unable to download APK update.",
          "DOWNLOAD_ERROR"
        );
      } finally {
        if (conn != null) {
          conn.disconnect();
        }
      }
    });
  }

  @Override
  protected void handleOnDestroy() {
    executor.shutdownNow();
    super.handleOnDestroy();
  }
}
