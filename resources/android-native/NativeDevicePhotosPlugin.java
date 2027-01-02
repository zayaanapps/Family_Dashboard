package com.zayaanapps.familydashboard;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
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
import android.provider.Settings;
import android.util.Base64;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(
  name = "NativeDevicePhotos",
  permissions = {
    @Permission(
      alias = "photos33",
      strings = { "android.permission.READ_MEDIA_IMAGES" }
    ),
    @Permission(
      alias = "photosLegacy",
      strings = { "android.permission.READ_EXTERNAL_STORAGE" }
    )
  }
)
public class NativeDevicePhotosPlugin extends Plugin {
  private final ExecutorService executor = Executors.newSingleThreadExecutor();
  private static final long MAX_RAW_UPLOAD_BYTES = 10L * 1024L * 1024L;

  private boolean hasPhotoPermission() {
    String perm = Build.VERSION.SDK_INT >= 33
        ? Manifest.permission.READ_MEDIA_IMAGES
        : Manifest.permission.READ_EXTERNAL_STORAGE;
    return ContextCompat.checkSelfPermission(getContext(), perm)
        == PackageManager.PERMISSION_GRANTED;
  }

  private JSObject buildPermissionStatus() {
    JSObject ret = new JSObject();
    ret.put("granted", hasPhotoPermission());
    ret.put("sdkInt", Build.VERSION.SDK_INT);
    return ret;
  }

  @PluginMethod
  public void getPhotoPermissionStatus(PluginCall call) {
    call.resolve(buildPermissionStatus());
  }

  @PluginMethod
  public void requestPhotoPermission(PluginCall call) {
    if (hasPhotoPermission()) {
      call.resolve(buildPermissionStatus());
      return;
    }
    String alias = Build.VERSION.SDK_INT >= 33 ? "photos33" : "photosLegacy";
    if (getPermissionState(alias) == PermissionState.GRANTED && hasPhotoPermission()) {
      call.resolve(buildPermissionStatus());
      return;
    }
    requestPermissionForAlias(alias, call, "photosPermissionCallback");
  }

  @PermissionCallback
  private void photosPermissionCallback(PluginCall call) {
    call.resolve(buildPermissionStatus());
  }

  @PluginMethod
  public void openAppSettings(PluginCall call) {
    try {
      Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
      intent.setData(Uri.parse("package:" + getContext().getPackageName()));
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
      getContext().startActivity(intent);
      call.resolve();
    } catch (Exception e) {
      call.reject("Unable to open app settings.");
    }
  }

  @PluginMethod
  public void getReferenceStatus(PluginCall call) {
    List<String> ids = DevicePhotoFaceMatcher.getSavedReferenceIds(getContext());
    JSObject ret = new JSObject();
    ret.put("referenceCount", ids.size());
    JSArray arr = new JSArray();
    for (String id : ids) arr.put(id);
    ret.put("referenceIds", arr);
    call.resolve(ret);
  }

  @PluginMethod
  public void configureBackgroundSync(PluginCall call) {
    boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
    boolean autoUpload = Boolean.TRUE.equals(call.getBoolean("autoUpload", false));
    boolean wifiOnly = Boolean.TRUE.equals(call.getBoolean("wifiOnly", true));
    boolean onlyCameraFolders = Boolean.TRUE.equals(call.getBoolean("onlyCameraFolders", true));
    Integer rawHours = call.getInt("intervalHours", 6);
    int intervalHours = rawHours != null ? rawHours : 6;
    String appsScriptUrl = call.getString("appsScriptUrl", "");
    String userEmail = call.getString("userEmail", "");
    String folderId = call.getString("folderId", "");

    DevicePhotoSyncWorker.saveConfig(
        getContext(),
        enabled,
        autoUpload,
        wifiOnly,
        onlyCameraFolders,
        intervalHours,
        appsScriptUrl,
        userEmail,
        folderId
    );
    try {
      call.resolve(JSObject.fromJSONObject(DevicePhotoSyncWorker.getStatus(getContext())));
    } catch (Exception e) {
      call.resolve(new JSObject());
    }
  }

  @PluginMethod
  public void getBackgroundSyncStatus(PluginCall call) {
    try {
      call.resolve(JSObject.fromJSONObject(DevicePhotoSyncWorker.getStatus(getContext())));
    } catch (Exception e) {
      call.resolve(new JSObject());
    }
  }

  @PluginMethod
  public void markProcessedIds(PluginCall call) {
    String mediaIdsJson = call.getString("mediaIdsJson", "[]");
    List<String> ids = new ArrayList<>();
    try {
      JSONArray arr = new JSONArray(mediaIdsJson);
      for (int i = 0; i < arr.length(); i++) {
        String id = arr.optString(i, "");
        if (!id.isEmpty()) ids.add(id);
      }
      DevicePhotoSyncWorker.addProcessedIds(getContext(), ids);
    } catch (Exception ignored) {
    }
    call.resolve();
  }

  @PluginMethod
  public void setReferencePhotos(PluginCall call) {
    String photosJson = call.getString("photosJson", "[]");
    executor.execute(() -> {
      List<String> refIds = new ArrayList<>();
      List<Bitmap> bitmaps = new ArrayList<>();
      try {
        JSONArray arr = new JSONArray(photosJson);
        for (int i = 0; i < arr.length(); i++) {
          JSONObject obj = arr.optJSONObject(i);
          if (obj == null) continue;
          String id = obj.optString("id", "ref_" + i);
          String dataUrl = obj.optString("dataUrl", "");
          Bitmap bmp = DevicePhotoFaceMatcher.decodeBase64Image(dataUrl);
          if (bmp != null) {
            refIds.add(id);
            bitmaps.add(bmp);
          }
        }
        int saved = DevicePhotoFaceMatcher.saveReferenceVectorsFromPhotos(
            getContext(),
            refIds,
            bitmaps
        );
        List<String> storedIds = DevicePhotoFaceMatcher.getSavedReferenceIds(getContext());
        JSObject ret = new JSObject();
        ret.put("referenceCount", saved);
        JSArray idsArr = new JSArray();
        for (String s : storedIds) idsArr.put(s);
        ret.put("referenceIds", idsArr);
        call.resolve(ret);
      } catch (Exception e) {
        call.reject("Could not build Zayaan face references: " + e.getMessage());
      } finally {
        for (Bitmap bmp : bitmaps) {
          if (bmp != null && !bmp.isRecycled()) {
            bmp.recycle();
          }
        }
      }
    });
  }

  private boolean isWifiConnected() {
    try {
      ConnectivityManager cm =
          (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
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

  private Bitmap decodeScaledUri(ContentResolver resolver, Uri uri, int maxDim) {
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

  private String bitmapToJpegDataUrl(Bitmap bmp, int maxThumbDim) {
    if (bmp == null) return "";
    Bitmap thumb = bmp;
    boolean createdThumb = false;
    try {
      int maxSide = Math.max(bmp.getWidth(), bmp.getHeight());
      if (maxSide > maxThumbDim) {
        float scale = (float) maxThumbDim / maxSide;
        int tw = Math.max(1, Math.round(bmp.getWidth() * scale));
        int th = Math.max(1, Math.round(bmp.getHeight() * scale));
        thumb = Bitmap.createScaledBitmap(bmp, tw, th, true);
        createdThumb = thumb != bmp;
      }
      ByteArrayOutputStream baos = new ByteArrayOutputStream();
      thumb.compress(Bitmap.CompressFormat.JPEG, 72, baos);
      String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
      return "data:image/jpeg;base64," + b64;
    } catch (Exception e) {
      return "";
    } finally {
      if (createdThumb && thumb != null && !thumb.isRecycled()) {
        thumb.recycle();
      }
    }
  }

  @PluginMethod
  public void scanNewDevicePhotos(PluginCall call) {
    if (!hasPhotoPermission()) {
      call.reject("Photo permission is required to check device photos.", "PERMISSION_REQUIRED");
      return;
    }

    Double rawSince = call.getDouble("sinceTimestampMs", 0.0);
    long sinceTimestampMs = rawSince != null ? rawSince.longValue() : 0L;
    Integer rawLimit = call.getInt("limit", 24);
    int limit = Math.max(1, Math.min(40, rawLimit != null ? rawLimit : 24));
    String excludeIdsJson = call.getString("excludeIdsJson", "[]");
    boolean onlyCameraFolders = Boolean.TRUE.equals(call.getBoolean("onlyCameraFolders", true));

    executor.execute(() -> {
      Set<String> excludedIds = new HashSet<>(DevicePhotoSyncWorker.getProcessedIds(getContext()));
      try {
        JSONArray arr = new JSONArray(excludeIdsJson);
        for (int i = 0; i < arr.length(); i++) {
          String id = arr.optString(i, "");
          if (!id.isEmpty()) excludedIds.add(id);
        }
      } catch (Exception ignored) {
      }

      ContentResolver resolver = getContext().getContentResolver();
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

      String[] projection = projectionList.toArray(new String[0]);
      String selection = null;
      String[] selectionArgs = null;
      if (sinceTimestampMs > 0L) {
        long sinceSec = Math.max(0L, (sinceTimestampMs / 1000L) - 5L);
        selection = MediaStore.Images.Media.DATE_ADDED + " >= ?";
        selectionArgs = new String[]{String.valueOf(sinceSec)};
      }

      JSArray resultPhotos = new JSArray();
      long latestTimestampMs = sinceTimestampMs;
      int scannedCount = 0;

      SimpleDateFormat isoDateFmt = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
      Cursor cursor = null;
      try {
        cursor = resolver.query(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
            projection,
            selection,
            selectionArgs,
            MediaStore.Images.Media.DATE_ADDED + " DESC"
        );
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

          while (cursor.moveToNext() && resultPhotos.length() < limit) {
            long idNum = cursor.getLong(idxId);
            String mediaId = String.valueOf(idNum);
            if (excludedIds.contains(mediaId)) continue;

            long addedSec = cursor.getLong(idxAdded);
            long addedMs = addedSec * 1000L;
            long takenMs = cursor.getLong(idxTaken);
            long effectiveMs = takenMs > 0L ? takenMs : addedMs;
            if (sinceTimestampMs > 0L && addedMs <= sinceTimestampMs) {
              continue;
            }
            if (addedMs > latestTimestampMs) {
              latestTimestampMs = addedMs;
            }

            String relPath = idxPath >= 0 ? cursor.getString(idxPath) : "";
            String lowerPath = relPath != null ? relPath.toLowerCase(Locale.US) : "";
            if (onlyCameraFolders) {
              if (lowerPath.contains("screenshot")
                  || lowerPath.contains("sticker")
                  || lowerPath.contains(".thumbnails")) {
                continue;
              }
            }

            String fileName = cursor.getString(idxName);
            if (fileName == null || fileName.isEmpty()) {
              fileName = "photo_" + mediaId + ".jpg";
            }
            String mimeType = cursor.getString(idxMime);
            if (mimeType == null || mimeType.isEmpty()) {
              mimeType = "image/jpeg";
            }
            long sizeBytes = cursor.getLong(idxSize);

            Uri contentUri = ContentUris.withAppendedId(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                idNum
            );

            scannedCount++;
            Bitmap bmp = decodeScaledUri(resolver, contentUri, 720);
            DevicePhotoFaceMatcher.MatchResult match =
                DevicePhotoFaceMatcher.evaluateCandidateBitmap(getContext(), bmp);
            String thumbDataUrl = bitmapToJpegDataUrl(bmp, 220);
            int width = bmp != null ? bmp.getWidth() : 0;
            int height = bmp != null ? bmp.getHeight() : 0;
            if (bmp != null && !bmp.isRecycled()) {
              bmp.recycle();
            }

            JSObject item = new JSObject();
            item.put("mediaId", mediaId);
            item.put("fileName", fileName);
            item.put("mimeType", mimeType);
            item.put("sizeBytes", sizeBytes);
            item.put("dateAddedMs", addedMs);
            item.put("dateTakenMs", effectiveMs);
            item.put("dateIso", isoDateFmt.format(new Date(effectiveMs > 0L ? effectiveMs : System.currentTimeMillis())));
            item.put("folderPath", relPath != null ? relPath : "");
            item.put("width", width);
            item.put("height", height);
            item.put("hasFace", match.hasFace);
            item.put("faceCount", match.faceCount);
            item.put("matchScore", match.matchScore);
            item.put("matchLevel", match.matchLevel);
            item.put("thumbDataUrl", thumbDataUrl);
            resultPhotos.put(item);
          }
        }

        JSObject ret = new JSObject();
        ret.put("photos", resultPhotos);
        ret.put("scannedCount", scannedCount);
        ret.put("latestTimestampMs", latestTimestampMs);
        ret.put("isWifi", isWifiConnected());
        call.resolve(ret);
      } catch (Exception e) {
        call.reject("Could not scan device photos: " + e.getMessage());
      } finally {
        if (cursor != null) {
          cursor.close();
        }
      }
    });
  }

  @PluginMethod
  public void readDevicePhotoForUpload(PluginCall call) {
    if (!hasPhotoPermission()) {
      call.reject("Photo permission is required.", "PERMISSION_REQUIRED");
      return;
    }
    String mediaId = call.getString("mediaId", "");
    if (mediaId.isEmpty()) {
      call.reject("Missing mediaId.");
      return;
    }

    executor.execute(() -> {
      ContentResolver resolver = getContext().getContentResolver();
      Uri contentUri = ContentUris.withAppendedId(
          MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
          Long.parseLong(mediaId)
      );

      String fileName = "zayaan_photo_" + mediaId + ".jpg";
      String mimeType = "image/jpeg";
      long sizeBytes = 0L;
      long effectiveMs = System.currentTimeMillis();

      String[] proj = {
          MediaStore.Images.Media.DISPLAY_NAME,
          MediaStore.Images.Media.MIME_TYPE,
          MediaStore.Images.Media.SIZE,
          MediaStore.Images.Media.DATE_TAKEN,
          MediaStore.Images.Media.DATE_ADDED,
      };
      try (Cursor cursor = resolver.query(contentUri, proj, null, null, null)) {
        if (cursor != null && cursor.moveToFirst()) {
          String n = cursor.getString(0);
          if (n != null && !n.isEmpty()) fileName = n;
          String m = cursor.getString(1);
          if (m != null && !m.isEmpty()) mimeType = m;
          sizeBytes = cursor.getLong(2);
          long taken = cursor.getLong(3);
          long added = cursor.getLong(4) * 1000L;
          if (taken > 0L) effectiveMs = taken;
          else if (added > 0L) effectiveMs = added;
        }
      } catch (Exception ignored) {
      }

      try {
        byte[] bytes;
        if (sizeBytes > 0L && sizeBytes <= MAX_RAW_UPLOAD_BYTES) {
          try (InputStream in = resolver.openInputStream(contentUri)) {
            if (in == null) {
              call.reject("Could not read image from device.");
              return;
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int read;
            while ((read = in.read(buf)) != -1) {
              baos.write(buf, 0, read);
            }
            bytes = baos.toByteArray();
          }
        } else {
          // Safely compress oversized images so upload succeeds cleanly within Apps Script limits.
          Bitmap scaled = decodeScaledUri(resolver, contentUri, 2400);
          if (scaled == null) {
            call.reject("Could not decode image from device.");
            return;
          }
          ByteArrayOutputStream baos = new ByteArrayOutputStream();
          scaled.compress(Bitmap.CompressFormat.JPEG, 90, baos);
          scaled.recycle();
          bytes = baos.toByteArray();
          mimeType = "image/jpeg";
          if (!fileName.toLowerCase(Locale.US).endsWith(".jpg")
              && !fileName.toLowerCase(Locale.US).endsWith(".jpeg")) {
            fileName = fileName + ".jpg";
          }
        }

        SimpleDateFormat dateFmt = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        SimpleDateFormat isoFmt = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US);
        Date d = new Date(effectiveMs);

        JSObject ret = new JSObject();
        ret.put("mediaId", mediaId);
        ret.put("fileName", fileName);
        ret.put("mimeType", mimeType);
        ret.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
        ret.put("dateIso", dateFmt.format(d));
        ret.put("timeIso", isoFmt.format(d));
        call.resolve(ret);
      } catch (Exception e) {
        call.reject("Could not prepare device photo: " + e.getMessage());
      }
    });
  }

  @Override
  protected void handleOnDestroy() {
    executor.shutdownNow();
    super.handleOnDestroy();
  }
}
