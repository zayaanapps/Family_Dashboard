package com.zayaanapps.familydashboard;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.MimeTypeMap;
import android.webkit.WebView;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(
  name = "NativeFileActions",
  permissions = {
    @Permission(
      strings = {Manifest.permission.WRITE_EXTERNAL_STORAGE},
      alias = "storage"
    )
  }
)
public class NativeFileActionsPlugin extends Plugin {
  private static final String STAGING_DIR_NAME = "file_actions_staging";
  private static final String SHARED_DIR_NAME = "shared";
  private static final String PRINT_DIR_NAME = "print_jobs";
  private static final long TEMP_MAX_AGE_MS = 2L * 60L * 60L * 1000L;

  private final ExecutorService executor = Executors.newSingleThreadExecutor();

  private File ensureCacheSubdir(String name) {
    File dir = new File(getContext().getCacheDir(), name);
    if (!dir.exists()) {
      //noinspection ResultOfMethodCallIgnored
      dir.mkdirs();
    }
    return dir;
  }

  private void pruneOldFiles(File dir) {
    if (dir == null || !dir.isDirectory()) return;
    File[] children = dir.listFiles();
    if (children == null) return;
    long cutoff = System.currentTimeMillis() - TEMP_MAX_AGE_MS;
    for (File child : children) {
      if (child.isFile() && child.lastModified() < cutoff) {
        //noinspection ResultOfMethodCallIgnored
        child.delete();
      }
    }
  }

  private String sanitizeFileName(String rawName, String fallbackName) {
    String candidate = rawName != null ? rawName.trim() : "";
    candidate = candidate.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1F]", "_");
    while (candidate.startsWith(".")) {
      candidate = candidate.substring(1).trim();
    }
    if (candidate.isEmpty()) {
      candidate = fallbackName;
    }
    if (candidate.length() > 140) {
      int dot = candidate.lastIndexOf('.');
      if (dot > 0 && candidate.length() - dot <= 12) {
        String ext = candidate.substring(dot);
        candidate = candidate.substring(0, 140 - ext.length()) + ext;
      } else {
        candidate = candidate.substring(0, 140);
      }
    }
    return candidate;
  }

  private String resolveMimeType(String mimeType, String fileName) {
    if (mimeType != null && !mimeType.trim().isEmpty()) {
      return mimeType.trim();
    }
    int dot = fileName != null ? fileName.lastIndexOf('.') : -1;
    if (dot >= 0 && dot < fileName.length() - 1) {
      String ext = fileName.substring(dot + 1).toLowerCase();
      String guessed = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
      if (guessed != null && !guessed.isEmpty()) {
        return guessed;
      }
    }
    return "application/octet-stream";
  }

  private File resolveStagedFile(String sessionId) {
    if (sessionId == null || !sessionId.matches("^[a-fA-F0-9-]{8,64}$")) {
      return null;
    }
    File dir = ensureCacheSubdir(STAGING_DIR_NAME);
    File target = new File(dir, sessionId + ".tmp");
    try {
      String canonicalDir = dir.getCanonicalPath();
      String canonicalTarget = target.getCanonicalPath();
      if (!canonicalTarget.startsWith(canonicalDir + File.separator)) {
        return null;
      }
    } catch (IOException e) {
      return null;
    }
    return target;
  }

  private void deleteQuietly(File file) {
    if (file != null && file.exists()) {
      //noinspection ResultOfMethodCallIgnored
      file.delete();
    }
  }

  private void copyFile(File source, OutputStream out) throws IOException {
    try (InputStream in = new FileInputStream(source)) {
      byte[] buffer = new byte[16384];
      int count;
      while ((count = in.read(buffer)) != -1) {
        out.write(buffer, 0, count);
      }
      out.flush();
    }
  }

  @PluginMethod
  public void beginStaging(PluginCall call) {
    File dir = ensureCacheSubdir(STAGING_DIR_NAME);
    pruneOldFiles(dir);
    String sessionId = UUID.randomUUID().toString();
    File target = new File(dir, sessionId + ".tmp");
    try {
      if (target.exists()) {
        //noinspection ResultOfMethodCallIgnored
        target.delete();
      }
      if (!target.createNewFile()) {
        call.reject("Could not prepare temporary storage.", "STAGE_CREATE_FAILED");
        return;
      }
      JSObject res = new JSObject();
      res.put("sessionId", sessionId);
      call.resolve(res);
    } catch (Exception e) {
      call.reject(
        e.getMessage() != null ? e.getMessage() : "Could not create temporary file.",
        "STAGE_ERROR"
      );
    }
  }

  @PluginMethod
  public void appendStaging(PluginCall call) {
    String sessionId = call.getString("sessionId");
    String base64Chunk = call.getString("base64Chunk");
    File target = resolveStagedFile(sessionId);
    if (target == null || !target.exists() || base64Chunk == null) {
      call.reject("Invalid staged file session.", "STAGE_INVALID");
      return;
    }

    executor.execute(() -> {
      try {
        byte[] bytes = Base64.decode(base64Chunk, Base64.DEFAULT);
        try (FileOutputStream out = new FileOutputStream(target, true)) {
          out.write(bytes);
          out.flush();
        }
        call.resolve();
      } catch (Exception e) {
        call.reject(
          e.getMessage() != null ? e.getMessage() : "Failed while writing file chunk.",
          "STAGE_WRITE_ERROR"
        );
      }
    });
  }

  @PluginMethod
  public void discardStaging(PluginCall call) {
    String sessionId = call.getString("sessionId");
    File target = resolveStagedFile(sessionId);
    deleteQuietly(target);
    call.resolve();
  }

  @PluginMethod
  public void commitDownload(PluginCall call) {
    String sessionId = call.getString("sessionId");
    File staged = resolveStagedFile(sessionId);
    if (staged == null || !staged.exists()) {
      call.reject("Staged file is missing.", "STAGE_MISSING");
      return;
    }

    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
      && getPermissionState("storage") != PermissionState.GRANTED) {
      requestPermissionForAlias("storage", call, "handleStoragePermissionForDownload");
      return;
    }

    performSaveToDownloads(call, staged);
  }

  @PermissionCallback
  private void handleStoragePermissionForDownload(PluginCall call) {
    String sessionId = call.getString("sessionId");
    File staged = resolveStagedFile(sessionId);
    if (getPermissionState("storage") != PermissionState.GRANTED) {
      deleteQuietly(staged);
      call.reject(
        "Storage permission is required to save files into Downloads.",
        "PERMISSION_DENIED"
      );
      return;
    }
    if (staged == null || !staged.exists()) {
      call.reject("Staged file expired. Please tap Download again.", "STAGE_MISSING");
      return;
    }
    performSaveToDownloads(call, staged);
  }

  private void performSaveToDownloads(PluginCall call, File staged) {
    String safeName = sanitizeFileName(call.getString("fileName"), "download");
    String mimeType = resolveMimeType(call.getString("mimeType"), safeName);

    executor.execute(() -> {
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
          ContentResolver resolver = getContext().getContentResolver();
          ContentValues values = new ContentValues();
          values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName);
          values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
          values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
          values.put(MediaStore.MediaColumns.IS_PENDING, 1);

          Uri itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
          if (itemUri == null) {
            throw new IOException("Unable to create file in Downloads.");
          }

          try (OutputStream out = resolver.openOutputStream(itemUri)) {
            if (out == null) {
              throw new IOException("Unable to open Downloads output stream.");
            }
            copyFile(staged, out);
          } catch (Exception writeErr) {
            resolver.delete(itemUri, null, null);
            throw writeErr;
          }

          ContentValues ready = new ContentValues();
          ready.put(MediaStore.MediaColumns.IS_PENDING, 0);
          resolver.update(itemUri, ready, null, null);
        } else {
          File downloadsDir =
            Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
          if (!downloadsDir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            downloadsDir.mkdirs();
          }

          File dest = buildUniqueFile(downloadsDir, safeName);
          try (FileOutputStream out = new FileOutputStream(dest)) {
            copyFile(staged, out);
          }
          MediaScannerConnection.scanFile(
            getContext(),
            new String[]{dest.getAbsolutePath()},
            new String[]{mimeType},
            null
          );
        }

        JSObject res = new JSObject();
        res.put("saved", true);
        res.put("fileName", safeName);
        res.put("location", "Downloads");
        call.resolve(res);
      } catch (Exception e) {
        call.reject(
          e.getMessage() != null ? e.getMessage() : "Could not save file to Downloads.",
          "DOWNLOAD_ERROR"
        );
      } finally {
        deleteQuietly(staged);
      }
    });
  }

  private File buildUniqueFile(File dir, String fileName) {
    File candidate = new File(dir, fileName);
    if (!candidate.exists()) return candidate;

    int dot = fileName.lastIndexOf('.');
    String base = dot > 0 ? fileName.substring(0, dot) : fileName;
    String ext = dot > 0 ? fileName.substring(dot) : "";
    for (int i = 1; i < 1000; i++) {
      candidate = new File(dir, base + " (" + i + ")" + ext);
      if (!candidate.exists()) return candidate;
    }
    return new File(dir, base + "_" + System.currentTimeMillis() + ext);
  }

  @PluginMethod
  public void commitShare(PluginCall call) {
    String sessionId = call.getString("sessionId");
    File staged = resolveStagedFile(sessionId);
    if (staged == null || !staged.exists()) {
      call.reject("Staged file is missing.", "STAGE_MISSING");
      return;
    }

    String safeName = sanitizeFileName(call.getString("fileName"), "shared_file");
    String mimeType = resolveMimeType(call.getString("mimeType"), safeName);
    String title = call.getString("title");
    String shareTitle = title != null && !title.trim().isEmpty() ? title.trim() : safeName;

    executor.execute(() -> {
      try {
        File sharedDir = ensureCacheSubdir(SHARED_DIR_NAME);
        pruneOldFiles(sharedDir);
        File shareFile = buildUniqueFile(sharedDir, safeName);
        if (!staged.renameTo(shareFile)) {
          try (FileOutputStream out = new FileOutputStream(shareFile)) {
            copyFile(staged, out);
          }
          deleteQuietly(staged);
        }

        Uri contentUri = FileProvider.getUriForFile(
          getContext(),
          getContext().getPackageName() + ".fileprovider",
          shareFile
        );

        Intent shareIntent = new Intent(Intent.ACTION_SEND);
        shareIntent.setType(mimeType);
        shareIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
        shareIntent.putExtra(Intent.EXTRA_SUBJECT, shareTitle);
        shareIntent.setClipData(ClipData.newRawUri(safeName, contentUri));
        shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

        Intent chooser = Intent.createChooser(shareIntent, "Share " + shareTitle);
        chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

        Activity activity = getActivity();
        if (activity != null && !activity.isFinishing() && !activity.isDestroyed()) {
          activity.runOnUiThread(() -> {
            activity.startActivity(chooser);
            JSObject res = new JSObject();
            res.put("shared", true);
            call.resolve(res);
          });
        } else {
          chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
          getContext().startActivity(chooser);
          JSObject res = new JSObject();
          res.put("shared", true);
          call.resolve(res);
        }
      } catch (Exception e) {
        deleteQuietly(staged);
        call.reject(
          e.getMessage() != null ? e.getMessage() : "Unable to open Android share sheet.",
          "SHARE_ERROR"
        );
      }
    });
  }

  @PluginMethod
  public void commitPrintPdf(PluginCall call) {
    String sessionId = call.getString("sessionId");
    File staged = resolveStagedFile(sessionId);
    if (staged == null || !staged.exists()) {
      call.reject("Staged PDF is missing.", "STAGE_MISSING");
      return;
    }

    String rawJobName = call.getString("jobName");
    String jobName = sanitizeFileName(rawJobName, "Document.pdf");

    executor.execute(() -> {
      try {
        File printDir = ensureCacheSubdir(PRINT_DIR_NAME);
        pruneOldFiles(printDir);
        File printFile = new File(printDir, "print_" + System.currentTimeMillis() + ".pdf");
        if (!staged.renameTo(printFile)) {
          try (FileOutputStream out = new FileOutputStream(printFile)) {
            copyFile(staged, out);
          }
          deleteQuietly(staged);
        }

        Activity activity = getActivity();
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
          deleteQuietly(printFile);
          call.reject("Activity unavailable for printing.", "PRINT_UNAVAILABLE");
          return;
        }

        activity.runOnUiThread(() -> {
          try {
            PrintManager printManager =
              (PrintManager) activity.getSystemService(Context.PRINT_SERVICE);
            if (printManager == null) {
              deleteQuietly(printFile);
              call.reject("Android Print Service is unavailable on this device.", "PRINT_UNAVAILABLE");
              return;
            }

            PrintDocumentAdapter adapter = new PdfFilePrintAdapter(printFile, jobName);
            printManager.print(jobName, adapter, new PrintAttributes.Builder().build());
            JSObject res = new JSObject();
            res.put("started", true);
            call.resolve(res);
          } catch (Exception e) {
            deleteQuietly(printFile);
            call.reject(
              e.getMessage() != null ? e.getMessage() : "Unable to open print dialog.",
              "PRINT_ERROR"
            );
          }
        });
      } catch (Exception e) {
        deleteQuietly(staged);
        call.reject(
          e.getMessage() != null ? e.getMessage() : "Unable to prepare PDF for printing.",
          "PRINT_ERROR"
        );
      }
    });
  }

  @PluginMethod
  public void printWebView(PluginCall call) {
    String jobName = sanitizeFileName(call.getString("jobName"), "Document");
    Activity activity = getActivity();
    if (activity == null || activity.isFinishing() || activity.isDestroyed()) {
      call.reject("Activity unavailable for printing.", "PRINT_UNAVAILABLE");
      return;
    }

    activity.runOnUiThread(() -> {
      try {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) {
          call.reject("WebView unavailable for printing.", "PRINT_UNAVAILABLE");
          return;
        }

        PrintManager printManager =
          (PrintManager) activity.getSystemService(Context.PRINT_SERVICE);
        if (printManager == null) {
          call.reject("Android Print Service is unavailable on this device.", "PRINT_UNAVAILABLE");
          return;
        }

        PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(jobName);
        printManager.print(jobName, adapter, new PrintAttributes.Builder().build());
        JSObject res = new JSObject();
        res.put("started", true);
        call.resolve(res);
      } catch (Exception e) {
        call.reject(
          e.getMessage() != null ? e.getMessage() : "Unable to print right now.",
          "PRINT_ERROR"
        );
      }
    });
  }

  private final class PdfFilePrintAdapter extends PrintDocumentAdapter {
    private final File pdfFile;
    private final String documentName;

    PdfFilePrintAdapter(File pdfFile, String documentName) {
      this.pdfFile = pdfFile;
      this.documentName = documentName;
    }

    @Override
    public void onLayout(
      PrintAttributes oldAttributes,
      PrintAttributes newAttributes,
      CancellationSignal cancellationSignal,
      LayoutResultCallback callback,
      Bundle extras
    ) {
      if (cancellationSignal.isCanceled()) {
        callback.onLayoutCancelled();
        return;
      }
      PrintDocumentInfo info = new PrintDocumentInfo.Builder(documentName)
        .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
        .setPageCount(PrintDocumentInfo.PAGE_COUNT_UNKNOWN)
        .build();
      callback.onLayoutFinished(info, !newAttributes.equals(oldAttributes));
    }

    @Override
    public void onWrite(
      PageRange[] pages,
      ParcelFileDescriptor destination,
      CancellationSignal cancellationSignal,
      WriteResultCallback callback
    ) {
      if (cancellationSignal.isCanceled()) {
        callback.onWriteCancelled();
        return;
      }
      try (InputStream in = new FileInputStream(pdfFile);
           OutputStream out = new FileOutputStream(destination.getFileDescriptor())) {
        byte[] buffer = new byte[16384];
        int count;
        while ((count = in.read(buffer)) != -1) {
          if (cancellationSignal.isCanceled()) {
            callback.onWriteCancelled();
            return;
          }
          out.write(buffer, 0, count);
        }
        out.flush();
        callback.onWriteFinished(new PageRange[]{PageRange.ALL_PAGES});
      } catch (Exception e) {
        callback.onWriteFailed(e.getMessage());
      }
    }

    @Override
    public void onFinish() {
      deleteQuietly(pdfFile);
    }
  }

  @Override
  protected void handleOnDestroy() {
    executor.shutdownNow();
    super.handleOnDestroy();
  }
}
