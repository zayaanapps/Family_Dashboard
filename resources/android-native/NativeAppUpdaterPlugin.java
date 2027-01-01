package com.zayaanapps.familydashboard;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "NativeAppUpdater")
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

  @PluginMethod
  public void checkLatestRelease(PluginCall call) {
    executor.execute(() -> {
      HttpURLConnection conn = null;
      try {
        URL url = new URL("https://github.com/zayaanapps/Family_Dashboard/releases/latest");
        conn = (HttpURLConnection) url.openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setRequestMethod("GET");
        conn.setConnectTimeout(10000);
        conn.setReadTimeout(10000);
        conn.setRequestProperty("User-Agent", "FamilyDashboardAPK-Updater");

        int code = conn.getResponseCode();
        String location = conn.getHeaderField("Location");
        if (location != null && location.contains("/releases/tag/")) {
          String tag = location.substring(location.indexOf("/releases/tag/") + "/releases/tag/".length()).trim();
          int qIdx = tag.indexOf('?');
          if (qIdx >= 0) tag = tag.substring(0, qIdx);
          int hIdx = tag.indexOf('#');
          if (hIdx >= 0) tag = tag.substring(0, hIdx);
          if (!tag.isEmpty()) {
            JSObject res = new JSObject();
            res.put("tagName", tag);
            res.put("htmlUrl", "https://github.com/zayaanapps/Family_Dashboard/releases/tag/" + tag);
            res.put(
              "downloadUrl",
              "https://github.com/zayaanapps/Family_Dashboard/releases/download/" + tag + "/Family-Dashboard.apk"
            );
            call.resolve(res);
            return;
          }
        }
        call.reject("No release tag found (HTTP " + code + ").", "NO_RELEASE");
      } catch (Exception e) {
        call.reject(
          e.getMessage() != null ? e.getMessage() : "Unable to check latest release.",
          "CHECK_ERROR"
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
            }
          }
          out.flush();
        }

        JSObject doneProgress = new JSObject();
        doneProgress.put("percent", 100);
        doneProgress.put("downloadedBytes", downloadedBytes);
        doneProgress.put("totalBytes", totalBytes > 0 ? totalBytes : downloadedBytes);
        notifyListeners("downloadProgress", doneProgress);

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
