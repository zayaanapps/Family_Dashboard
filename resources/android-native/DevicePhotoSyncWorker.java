package com.zayaanapps.familydashboard;

import android.Manifest;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Coordinates persistent background device-photo scanning & Zayaan auto-upload
 * via Android JobScheduler (zero paid dependencies, persists across reboots).
 */
public final class DevicePhotoSyncWorker {
  public static final int JOB_ID_DEVICE_PHOTO_SYNC = 4301;

  private static final String PREFS_NAME = "family_device_photo_bg_sync";
  private static final String KEY_ENABLED = "bg_enabled";
  private static final String KEY_AUTO_UPLOAD = "bg_auto_upload";
  private static final String KEY_WIFI_ONLY = "bg_wifi_only";
  private static final String KEY_ONLY_CAMERA = "bg_only_camera";
  private static final String KEY_INTERVAL_HOURS = "bg_interval_hours";
  private static final String KEY_APPS_SCRIPT_URL = "bg_apps_script_url";
  private static final String KEY_USER_EMAIL = "bg_user_email";
  private static final String KEY_FOLDER_ID = "bg_folder_id";
  private static final String KEY_PROCESSED_IDS = "processed_media_ids";
  private static final String KEY_LAST_CHECKED_MS = "last_checked_ms";
  private static final String KEY_LAST_RUN_AT_MS = "last_run_at_ms";
  private static final String KEY_LAST_UPLOADED = "last_uploaded_count";
  private static final String KEY_LAST_MATCHED = "last_matched_count";
  private static final String KEY_LAST_STATUS = "last_status";

  private static final int MAX_PROCESSED_IDS = 500;
  private static final int HIGH_MATCH_SCORE = 74;
  private static final int POSSIBLE_MATCH_SCORE = 52;
  private static final long MAX_RAW_UPLOAD_BYTES = 10L * 1024L * 1024L;
  private static final long SEVEN_DAYS_MS = 7L * 24L * 60L * 60L * 1000L;

  private DevicePhotoSyncWorker() {}

  public static void saveConfig(
      Context context,
      boolean enabled,
      boolean autoUpload,
      boolean wifiOnly,
      boolean onlyCamera,
      int intervalHours,
      String appsScriptUrl,
      String userEmail,
      String folderId
  ) {
    int safeHours = Math.max(2, Math.min(24, intervalHours));
    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    prefs.edit()
        .putBoolean(KEY_ENABLED, enabled)
        .putBoolean(KEY_AUTO_UPLOAD, autoUpload)
        .putBoolean(KEY_WIFI_ONLY, wifiOnly)
        .putBoolean(KEY_ONLY_CAMERA, onlyCamera)
        .putInt(KEY_INTERVAL_HOURS, safeHours)
        .putString(KEY_APPS_SCRIPT_URL, appsScriptUrl != null ? appsScriptUrl.trim() : "")
        .putString(KEY_USER_EMAIL, userEmail != null ? userEmail.trim() : "")
        .putString(KEY_FOLDER_ID, folderId != null ? folderId.trim() : "")
        .apply();
    scheduleOrCancelJob(context);
  }

  public static void scheduleIfEnabled(Context context) {
    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    if (prefs.getBoolean(KEY_ENABLED, false)) {
      scheduleOrCancelJob(context);
    }
  }

  public static boolean isJobScheduled(Context context) {
    try {
      JobScheduler scheduler =
          (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
      if (scheduler == null) return false;
      for (JobInfo info : scheduler.getAllPendingJobs()) {
        if (info != null && info.getId() == JOB_ID_DEVICE_PHOTO_SYNC) {
          return true;
        }
      }
    } catch (Exception ignored) {
    }
    return false;
  }

  public static void scheduleOrCancelJob(Context context) {
    try {
      JobScheduler scheduler =
          (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
      if (scheduler == null) return;

      SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
      boolean enabled = prefs.getBoolean(KEY_ENABLED, false);
      if (!enabled) {
        scheduler.cancel(JOB_ID_DEVICE_PHOTO_SYNC);
        return;
      }

      boolean wifiOnly = prefs.getBoolean(KEY_WIFI_ONLY, true);
      int intervalHours = Math.max(2, Math.min(24, prefs.getInt(KEY_INTERVAL_HOURS, 6)));
      long intervalMs = intervalHours * 60L * 60L * 1000L;

      ComponentName serviceComponent =
          new ComponentName(context, DevicePhotoSyncJobService.class);
      JobInfo.Builder builder = new JobInfo.Builder(JOB_ID_DEVICE_PHOTO_SYNC, serviceComponent)
          .setRequiredNetworkType(
              wifiOnly ? JobInfo.NETWORK_TYPE_UNMETERED : JobInfo.NETWORK_TYPE_ANY
          )
          .setRequiresBatteryNotLow(true)
          .setPeriodic(intervalMs)
          .setPersisted(true);

      scheduler.schedule(builder.build());
    } catch (Exception ignored) {
      // Ignore OEM job-scheduler quirks gracefully.
    }
  }

  public static Set<String> getProcessedIds(Context context) {
    Set<String> ids = new HashSet<>();
    try {
      String raw = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
          .getString(KEY_PROCESSED_IDS, "[]");
      JSONArray arr = new JSONArray(raw);
      for (int i = 0; i < arr.length(); i++) {
        String id = arr.optString(i, "");
        if (!id.isEmpty()) ids.add(id);
      }
    } catch (Exception ignored) {
    }
    return ids;
  }

  public static void addProcessedIds(Context context, List<String> newIds) {
    if (newIds == null || newIds.isEmpty()) return;
    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    List<String> ordered = new ArrayList<>();
    Set<String> seen = new HashSet<>();
    try {
      JSONArray existing = new JSONArray(prefs.getString(KEY_PROCESSED_IDS, "[]"));
      for (int i = 0; i < existing.length(); i++) {
        String id = existing.optString(i, "");
        if (!id.isEmpty() && seen.add(id)) {
          ordered.add(id);
        }
      }
    } catch (Exception ignored) {
    }
    for (String id : newIds) {
      if (id != null && !id.isEmpty() && seen.add(id)) {
        ordered.add(id);
      }
    }
    int start = Math.max(0, ordered.size() - MAX_PROCESSED_IDS);
    JSONArray out = new JSONArray();
    for (int i = start; i < ordered.size(); i++) {
      out.put(ordered.get(i));
    }
    prefs.edit().putString(KEY_PROCESSED_IDS, out.toString()).apply();
  }

  public static JSONObject getStatus(Context context) {
    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    JSONObject obj = new JSONObject();
    try {
      obj.put("enabled", prefs.getBoolean(KEY_ENABLED, false));
      obj.put("scheduled", isJobScheduled(context));
      obj.put("intervalHours", prefs.getInt(KEY_INTERVAL_HOURS, 6));
      obj.put("lastRunAtMs", prefs.getLong(KEY_LAST_RUN_AT_MS, 0L));
      obj.put("lastUploadedCount", prefs.getInt(KEY_LAST_UPLOADED, 0));
      obj.put("lastMatchedCount", prefs.getInt(KEY_LAST_MATCHED, 0));
      obj.put("lastStatus", prefs.getString(KEY_LAST_STATUS, ""));
    } catch (Exception ignored) {
    }
    return obj;
  }

  private static boolean hasPhotoPermission(Context context) {
    String perm = Build.VERSION.SDK_INT >= 33
        ? Manifest.permission.READ_MEDIA_IMAGES
        : Manifest.permission.READ_EXTERNAL_STORAGE;
    return ContextCompat.checkSelfPermission(context, perm)
        == PackageManager.PERMISSION_GRANTED;
  }

  private static boolean isWifiConnected(Context context) {
    try {
      ConnectivityManager cm =
          (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
      if (cm == null) return false;
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        Network net = cm.getActiveNetwork();
        if (net == null) return false;
        NetworkCapabilities caps = cm.getNetworkCapabilities(net);
        return caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);
      }
      return true;
    } catch (Exception ignored) {
      return true;
    }
  }

  private static Bitmap decodeScaledUri(ContentResolver resolver, Uri uri, int maxDim) {
    InputStream boundsStream = null;
    InputStream decodeStream = null;
    try {
      boundsStream = resolver.openInputStream(uri);
      if (boundsStream == null) return null;
      BitmapFactory.Options boundsOpts = new BitmapFactory.Options();
      boundsOpts.inJustDecodeBounds = true;
      BitmapFactory.decodeStream(boundsStream, null, boundsOpts);
      boundsStream.close();
      boundsStream = null;

      int w = boundsOpts.outWidth;
      int h = boundsOpts.outHeight;
      if (w <= 0 || h <= 0) return null;

      int sampleSize = 1;
      while (Math.max(w / sampleSize, h / sampleSize) > maxDim * 2) {
        sampleSize *= 2;
      }

      decodeStream = resolver.openInputStream(uri);
      if (decodeStream == null) return null;
      BitmapFactory.Options opts = new BitmapFactory.Options();
      opts.inSampleSize = sampleSize;
      opts.inPreferredConfig = Bitmap.Config.ARGB_8888;
      Bitmap bmp = BitmapFactory.decodeStream(decodeStream, null, opts);
      decodeStream.close();
      decodeStream = null;
      if (bmp == null) return null;

      int orientation = ExifInterface.ORIENTATION_NORMAL;
      if (Build.VERSION.SDK_INT >= 24) {
        try (InputStream exifStream = resolver.openInputStream(uri)) {
          if (exifStream != null) {
            ExifInterface exif = new ExifInterface(exifStream);
            orientation = exif.getAttributeInt(
                ExifInterface.TAG_ORIENTATION,
                ExifInterface.ORIENTATION_NORMAL
            );
          }
        } catch (Exception ignored) {
        }
      }

      int deg = 0;
      if (orientation == ExifInterface.ORIENTATION_ROTATE_90) deg = 90;
      else if (orientation == ExifInterface.ORIENTATION_ROTATE_180) deg = 180;
      else if (orientation == ExifInterface.ORIENTATION_ROTATE_270) deg = 270;

      if (deg != 0 || Math.max(bmp.getWidth(), bmp.getHeight()) > maxDim) {
        float scale = Math.min(1.0f, (float) maxDim / Math.max(bmp.getWidth(), bmp.getHeight()));
        Matrix m = new Matrix();
        if (scale < 1.0f) m.postScale(scale, scale);
        if (deg != 0) m.postRotate(deg);
        Bitmap transformed =
            Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
        if (transformed != bmp) bmp.recycle();
        bmp = transformed;
      }
      return bmp;
    } catch (Exception e) {
      return null;
    } finally {
      try {
        if (boundsStream != null) boundsStream.close();
      } catch (Exception ignored) {
      }
      try {
        if (decodeStream != null) decodeStream.close();
      } catch (Exception ignored) {
      }
    }
  }

  private static boolean uploadPhotoToAppsScript(
      Context context,
      String appsScriptUrl,
      String userEmail,
      String folderId,
      Uri contentUri,
      String fileName,
      String mimeType,
      long sizeBytes,
      long effectiveMs
  ) {
    ContentResolver resolver = context.getContentResolver();
    try {
      byte[] bytes;
      String safeName = fileName;
      String safeMime = mimeType;

      if (sizeBytes > 0L && sizeBytes <= MAX_RAW_UPLOAD_BYTES) {
        try (InputStream in = resolver.openInputStream(contentUri)) {
          if (in == null) return false;
          ByteArrayOutputStream baos = new ByteArrayOutputStream();
          byte[] buf = new byte[16384];
          int read;
          while ((read = in.read(buf)) != -1) {
            baos.write(buf, 0, read);
          }
          bytes = baos.toByteArray();
        }
      } else {
        Bitmap scaled = decodeScaledUri(resolver, contentUri, 2400);
        if (scaled == null) return false;
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        scaled.compress(Bitmap.CompressFormat.JPEG, 90, baos);
        scaled.recycle();
        bytes = baos.toByteArray();
        safeMime = "image/jpeg";
        if (!safeName.toLowerCase(Locale.US).endsWith(".jpg")
            && !safeName.toLowerCase(Locale.US).endsWith(".jpeg")) {
          safeName = safeName + ".jpg";
        }
      }

      SimpleDateFormat dateFmt = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
      SimpleDateFormat isoFmt = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US);
      Date d = new Date(effectiveMs > 0L ? effectiveMs : System.currentTimeMillis());

      JSONObject payload = new JSONObject();
      payload.put("action", "upload");
      payload.put("email", userEmail);
      payload.put("folderId", folderId);
      payload.put("fileName", safeName);
      payload.put("mimeType", safeMime);
      payload.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
      payload.put("uploadScope", "zayaan_gallery");
      payload.put("organizeByDate", true);
      payload.put("photoDateIso", dateFmt.format(d));
      payload.put("capturedTimeIso", isoFmt.format(d));
      payload.put("userOverrideDate", false);

      byte[] bodyBytes = payload.toString().getBytes(StandardCharsets.UTF_8);

      // Apps Script /exec executes on POST and returns 302 to script.googleusercontent.com;
      // follow redirects via GET after the initial POST.
      String currentUrl = appsScriptUrl;
      String responseText = null;
      for (int hop = 0; hop < 6; hop++) {
        HttpURLConnection conn = (HttpURLConnection) new URL(currentUrl).openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setConnectTimeout(20_000);
        conn.setReadTimeout(60_000);
        conn.setRequestProperty("User-Agent", "FamilyDashboardAPK-BgSync");
        if (hop == 0) {
          conn.setRequestMethod("POST");
          conn.setDoOutput(true);
          conn.setRequestProperty("Content-Type", "text/plain;charset=utf-8");
          conn.setFixedLengthStreamingMode(bodyBytes.length);
          try (OutputStream out = conn.getOutputStream()) {
            out.write(bodyBytes);
            out.flush();
          }
        } else {
          conn.setRequestMethod("GET");
        }

        int code = conn.getResponseCode();
        if (code == HttpURLConnection.HTTP_MOVED_PERM
            || code == HttpURLConnection.HTTP_MOVED_TEMP
            || code == HttpURLConnection.HTTP_SEE_OTHER
            || code == 307
            || code == 308) {
          String loc = conn.getHeaderField("Location");
          conn.disconnect();
          if (loc == null || loc.isEmpty()) return false;
          currentUrl = new URL(new URL(currentUrl), loc).toString();
          continue;
        }

        if (code < 200 || code >= 300) {
          conn.disconnect();
          return false;
        }

        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(
            new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
          String line;
          while ((line = br.readLine()) != null) {
            sb.append(line);
          }
        }
        conn.disconnect();
        responseText = sb.toString();
        break;
      }

      if (responseText == null || responseText.isEmpty()) return false;
      JSONObject json = new JSONObject(responseText);
      return json.optBoolean("ok", false);
    } catch (Exception e) {
      return false;
    }
  }

  public static void runBackgroundCheck(Context context) {
    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    long nowMs = System.currentTimeMillis();

    if (!prefs.getBoolean(KEY_ENABLED, false)) {
      return;
    }
    if (!hasPhotoPermission(context)) {
      prefs.edit()
          .putLong(KEY_LAST_RUN_AT_MS, nowMs)
          .putString(KEY_LAST_STATUS, "Waiting for Device Photos permission")
          .apply();
      return;
    }
    if (DevicePhotoFaceMatcher.getSavedReferenceIds(context).isEmpty()) {
      prefs.edit()
          .putLong(KEY_LAST_RUN_AT_MS, nowMs)
          .putString(KEY_LAST_STATUS, "Waiting for Zayaan reference photos")
          .apply();
      return;
    }
    boolean wifiOnly = prefs.getBoolean(KEY_WIFI_ONLY, true);
    if (wifiOnly && !isWifiConnected(context)) {
      prefs.edit()
          .putLong(KEY_LAST_RUN_AT_MS, nowMs)
          .putString(KEY_LAST_STATUS, "Waiting for Wi-Fi")
          .apply();
      return;
    }

    boolean autoUpload = prefs.getBoolean(KEY_AUTO_UPLOAD, false);
    boolean onlyCamera = prefs.getBoolean(KEY_ONLY_CAMERA, true);
    String appsScriptUrl = prefs.getString(KEY_APPS_SCRIPT_URL, "");
    String userEmail = prefs.getString(KEY_USER_EMAIL, "");
    String folderId = prefs.getString(KEY_FOLDER_ID, "");

    Set<String> processed = getProcessedIds(context);
    long savedSinceMs = prefs.getLong(KEY_LAST_CHECKED_MS, 0L);
    long sinceMs = savedSinceMs > 0L ? savedSinceMs : Math.max(0L, nowMs - SEVEN_DAYS_MS);

    ContentResolver resolver = context.getContentResolver();
    List<String> projectionList = new ArrayList<>();
    projectionList.add(MediaStore.Images.Media._ID);
    projectionList.add(MediaStore.Images.Media.DISPLAY_NAME);
    projectionList.add(MediaStore.Images.Media.MIME_TYPE);
    projectionList.add(MediaStore.Images.Media.SIZE);
    projectionList.add(MediaStore.Images.Media.DATE_ADDED);
    projectionList.add(MediaStore.Images.Media.DATE_TAKEN);
    if (Build.VERSION.SDK_INT >= 29) {
      projectionList.add(MediaStore.Images.Media.RELATIVE_PATH);
    } else {
      projectionList.add(MediaStore.Images.Media.DATA);
    }

    String selection = MediaStore.Images.Media.DATE_ADDED + " >= ?";
    String[] selectionArgs = new String[]{String.valueOf(Math.max(0L, (sinceMs / 1000L) - 5L))};

    List<String> newlyProcessed = new ArrayList<>();
    int uploadedCount = 0;
    int reviewMatchCount = 0;
    int scannedCount = 0;

    try (Cursor cursor = resolver.query(
        MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
        projectionList.toArray(new String[0]),
        selection,
        selectionArgs,
        MediaStore.Images.Media.DATE_ADDED + " DESC"
    )) {
      if (cursor != null) {
        int idxId = cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID);
        int idxName = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DISPLAY_NAME);
        int idxMime = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.MIME_TYPE);
        int idxSize = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.SIZE);
        int idxAdded = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_ADDED);
        int idxTaken = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_TAKEN);
        int idxPath = Build.VERSION.SDK_INT >= 29
            ? cursor.getColumnIndex(MediaStore.Images.Media.RELATIVE_PATH)
            : cursor.getColumnIndex(MediaStore.Images.Media.DATA);

        while (cursor.moveToNext() && scannedCount < 16) {
          long idNum = cursor.getLong(idxId);
          String mediaId = String.valueOf(idNum);
          if (processed.contains(mediaId)) continue;

          long addedMs = cursor.getLong(idxAdded) * 1000L;
          if (addedMs <= sinceMs) continue;

          String relPath = idxPath >= 0 ? cursor.getString(idxPath) : "";
          String lowerPath = relPath != null ? relPath.toLowerCase(Locale.US) : "";
          if (onlyCamera && (lowerPath.contains("screenshot")
              || lowerPath.contains("sticker")
              || lowerPath.contains(".thumbnails"))) {
            continue;
          }

          String fileName = cursor.getString(idxName);
          if (fileName == null || fileName.isEmpty()) fileName = "photo_" + mediaId + ".jpg";
          String mimeType = cursor.getString(idxMime);
          if (mimeType == null || mimeType.isEmpty()) mimeType = "image/jpeg";
          long sizeBytes = cursor.getLong(idxSize);
          long takenMs = cursor.getLong(idxTaken);
          long effectiveMs = takenMs > 0L ? takenMs : addedMs;

          Uri contentUri = ContentUris.withAppendedId(
              MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
              idNum
          );

          scannedCount++;
          Bitmap bmp = decodeScaledUri(resolver, contentUri, 720);
          DevicePhotoFaceMatcher.MatchResult match =
              DevicePhotoFaceMatcher.evaluateCandidateBitmap(context, bmp);
          if (bmp != null && !bmp.isRecycled()) {
            bmp.recycle();
          }

          if (match.hasFace && match.matchScore >= HIGH_MATCH_SCORE && autoUpload
              && !appsScriptUrl.isEmpty() && !userEmail.isEmpty() && !folderId.isEmpty()) {
            boolean ok = uploadPhotoToAppsScript(
                context,
                appsScriptUrl,
                userEmail,
                folderId,
                contentUri,
                fileName,
                mimeType,
                sizeBytes,
                effectiveMs
            );
            if (ok) {
              uploadedCount++;
              newlyProcessed.add(mediaId);
            }
          } else if (match.hasFace && match.matchScore >= POSSIBLE_MATCH_SCORE) {
            reviewMatchCount++;
          } else {
            // Non-face or low-confidence photo: skip re-scanning in future background runs.
            newlyProcessed.add(mediaId);
          }
        }
      }
    } catch (Exception ignored) {
    }

    if (!newlyProcessed.isEmpty()) {
      addProcessedIds(context, newlyProcessed);
    }

    String statusSummary;
    if (uploadedCount > 0) {
      statusSummary = "Uploaded " + uploadedCount + " new Zayaan photo" + (uploadedCount == 1 ? "" : "s");
      AppUpdateNotifier.showGeneralNotification(
          context,
          "Zayaan Gallery Updated",
          statusSummary + " automatically in background.",
          7502
      );
    } else if (reviewMatchCount > 0) {
      statusSummary = "Found " + reviewMatchCount + " possible Zayaan photo" + (reviewMatchCount == 1 ? "" : "s");
      AppUpdateNotifier.showGeneralNotification(
          context,
          "New Zayaan Photos Found",
          statusSummary + " on your phone. Open Zayaan Gallery to review & upload.",
          7503
      );
    } else {
      statusSummary = scannedCount > 0
          ? "Checked " + scannedCount + " photo" + (scannedCount == 1 ? "" : "s") + " — no new Zayaan match"
          : "No new camera photos";
    }

    prefs.edit()
        .putLong(KEY_LAST_RUN_AT_MS, nowMs)
        .putInt(KEY_LAST_UPLOADED, uploadedCount)
        .putInt(KEY_LAST_MATCHED, reviewMatchCount)
        .putString(KEY_LAST_STATUS, statusSummary)
        .apply();
  }
}
