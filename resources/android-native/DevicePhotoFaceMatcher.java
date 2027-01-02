package com.zayaanapps.familydashboard;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.graphics.PointF;
import android.graphics.Rect;
import android.util.Base64;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.face.Face;
import com.google.mlkit.vision.face.FaceDetection;
import com.google.mlkit.vision.face.FaceDetector;
import com.google.mlkit.vision.face.FaceDetectorOptions;
import com.google.mlkit.vision.face.FaceLandmark;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * On-device ML Kit face detector + reference face similarity scorer.
 * Compares candidate photos against normalized face descriptors extracted from
 * reference photos in the user's existing Zayaan Gallery library.
 */
public final class DevicePhotoFaceMatcher {
  private static final String PREFS_NAME = "family_zayaan_face_refs";
  private static final String KEY_REFS_JSON = "reference_vectors_json";
  private static final int PATCH_SIZE = 24;
  private static final int GEOMETRY_DIM = 6;
  private static final int TOTAL_DIM = (PATCH_SIZE * PATCH_SIZE) + GEOMETRY_DIM;

  private DevicePhotoFaceMatcher() {}

  public static final class MatchResult {
    public final boolean hasFace;
    public final int faceCount;
    public final int matchScore; // 0..100
    public final String matchLevel; // "high" | "possible" | "low" | "none"

    public MatchResult(boolean hasFace, int faceCount, int matchScore, String matchLevel) {
      this.hasFace = hasFace;
      this.faceCount = faceCount;
      this.matchScore = matchScore;
      this.matchLevel = matchLevel;
    }
  }

  private static FaceDetector createDetector() {
    FaceDetectorOptions options = new FaceDetectorOptions.Builder()
        .setPerformanceMode(FaceDetectorOptions.PERFORMANCE_MODE_ACCURATE)
        .setLandmarkMode(FaceDetectorOptions.LANDMARK_MODE_ALL)
        .setMinFaceSize(0.08f)
        .build();
    return FaceDetection.getClient(options);
  }

  public static Bitmap decodeBase64Image(String dataUrlOrBase64) {
    if (dataUrlOrBase64 == null || dataUrlOrBase64.isEmpty()) return null;
    try {
      String clean = dataUrlOrBase64;
      int commaIdx = clean.indexOf(',');
      if (commaIdx >= 0) {
        clean = clean.substring(commaIdx + 1);
      }
      byte[] bytes = Base64.decode(clean, Base64.DEFAULT);
      return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
    } catch (Exception e) {
      return null;
    }
  }

  private static Bitmap rotateBitmapIfNeeded(Bitmap src, float rollAngle) {
    if (src == null || Math.abs(rollAngle) < 3.0f) return src;
    try {
      Matrix m = new Matrix();
      m.postRotate(-rollAngle);
      return Bitmap.createBitmap(src, 0, 0, src.getWidth(), src.getHeight(), m, true);
    } catch (Exception e) {
      return src;
    }
  }

  /**
   * Builds a brightness-normalized face descriptor vector from a detected face:
   * 24x24 center-cropped luminance patch + 6 landmark proportion features.
   */
  private static float[] extractFaceVector(Bitmap bitmap, Face face) {
    if (bitmap == null || face == null) return null;
    Rect box = face.getBoundingBox();
    int bw = bitmap.getWidth();
    int bh = bitmap.getHeight();
    if (bw <= 0 || bh <= 0 || box.width() < 16 || box.height() < 16) {
      return null;
    }

    int padX = Math.round(box.width() * 0.06f);
    int padY = Math.round(box.height() * 0.06f);
    int left = Math.max(0, box.left + padX);
    int top = Math.max(0, box.top + padY);
    int right = Math.min(bw, box.right - padX);
    int bottom = Math.min(bh, box.bottom - padY);
    if (right - left < 12 || bottom - top < 12) {
      left = Math.max(0, box.left);
      top = Math.max(0, box.top);
      right = Math.min(bw, box.right);
      bottom = Math.min(bh, box.bottom);
    }
    if (right - left < 8 || bottom - top < 8) return null;

    Bitmap cropped = null;
    Bitmap aligned = null;
    Bitmap scaled = null;
    try {
      cropped = Bitmap.createBitmap(bitmap, left, top, right - left, bottom - top);
      aligned = rotateBitmapIfNeeded(cropped, face.getHeadEulerAngleZ());
      scaled = Bitmap.createScaledBitmap(aligned, PATCH_SIZE, PATCH_SIZE, true);

      float[] vec = new float[TOTAL_DIM];
      double sum = 0.0;
      int pixelCount = PATCH_SIZE * PATCH_SIZE;
      int[] pixels = new int[pixelCount];
      scaled.getPixels(pixels, 0, PATCH_SIZE, 0, 0, PATCH_SIZE, PATCH_SIZE);

      for (int i = 0; i < pixelCount; i++) {
        int c = pixels[i];
        int r = (c >> 16) & 0xff;
        int g = (c >> 8) & 0xff;
        int b = c & 0xff;
        float lum = (0.299f * r + 0.587f * g + 0.114f * b) / 255.0f;
        vec[i] = lum;
        sum += lum;
      }

      float mean = (float) (sum / pixelCount);
      double sqSum = 0.0;
      for (int i = 0; i < pixelCount; i++) {
        vec[i] -= mean;
        sqSum += vec[i] * vec[i];
      }
      float std = (float) Math.sqrt(sqSum / pixelCount);
      if (std > 1e-4f) {
        for (int i = 0; i < pixelCount; i++) {
          vec[i] /= std;
        }
      }

      // Append normalized facial geometry proportions (weighted modestly).
      float fw = Math.max(1.0f, (float) box.width());
      float fh = Math.max(1.0f, (float) box.height());
      FaceLandmark leftEye = face.getLandmark(FaceLandmark.LEFT_EYE);
      FaceLandmark rightEye = face.getLandmark(FaceLandmark.RIGHT_EYE);
      FaceLandmark nose = face.getLandmark(FaceLandmark.NOSE_BASE);
      FaceLandmark mouth = face.getLandmark(FaceLandmark.MOUTH_BOTTOM);

      int gBase = pixelCount;
      vec[gBase] = (fw / fh) * 2.0f;
      if (leftEye != null && rightEye != null) {
        PointF le = leftEye.getPosition();
        PointF re = rightEye.getPosition();
        float eyeDist = (float) Math.hypot(re.x - le.x, re.y - le.y) / fw;
        vec[gBase + 1] = eyeDist * 3.0f;
        float eyeMidY = ((le.y + re.y) * 0.5f - box.top) / fh;
        vec[gBase + 2] = eyeMidY * 2.5f;
        if (nose != null) {
          vec[gBase + 3] = ((nose.getPosition().y - box.top) / fh - eyeMidY) * 3.0f;
        }
        if (mouth != null) {
          vec[gBase + 4] = ((mouth.getPosition().y - box.top) / fh - eyeMidY) * 3.0f;
        }
      }
      if (nose != null && mouth != null) {
        vec[gBase + 5] = ((mouth.getPosition().y - nose.getPosition().y) / fh) * 3.0f;
      }

      // L2 normalize entire vector for cosine similarity.
      double normSq = 0.0;
      for (float v : vec) normSq += v * v;
      float norm = (float) Math.sqrt(normSq);
      if (norm <= 1e-6f) return null;
      for (int i = 0; i < vec.length; i++) {
        vec[i] /= norm;
      }
      return vec;
    } catch (Exception e) {
      return null;
    } finally {
      if (scaled != null && scaled != aligned && scaled != cropped) scaled.recycle();
      if (aligned != null && aligned != cropped) aligned.recycle();
      if (cropped != null) cropped.recycle();
    }
  }

  public static int saveReferenceVectorsFromPhotos(
      Context context,
      List<String> refIds,
      List<Bitmap> refBitmaps
  ) {
    FaceDetector detector = createDetector();
    JSONArray stored = new JSONArray();
    try {
      for (int i = 0; i < refBitmaps.size(); i++) {
        Bitmap bmp = refBitmaps.get(i);
        String refId = i < refIds.size() ? refIds.get(i) : ("ref_" + i);
        if (bmp == null) continue;
        try {
          List<Face> faces = Tasks.await(
              detector.process(InputImage.fromBitmap(bmp, 0)),
              10,
              TimeUnit.SECONDS
          );
          if (faces == null || faces.isEmpty()) continue;

          // Pick the largest prominent face in the reference photo.
          Face bestFace = faces.get(0);
          int bestArea = bestFace.getBoundingBox().width() * bestFace.getBoundingBox().height();
          for (int j = 1; j < faces.size(); j++) {
            Face cand = faces.get(j);
            int area = cand.getBoundingBox().width() * cand.getBoundingBox().height();
            if (area > bestArea) {
              bestFace = cand;
              bestArea = area;
            }
          }

          float[] vec = extractFaceVector(bmp, bestFace);
          if (vec == null) continue;

          JSONObject entry = new JSONObject();
          entry.put("id", refId);
          JSONArray arr = new JSONArray();
          for (float v : vec) {
            arr.put((double) v);
          }
          entry.put("vec", arr);
          stored.put(entry);
        } catch (Exception ignored) {
          // Skip reference image that failed detection.
        }
      }
    } finally {
      detector.close();
    }

    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        .edit()
        .putString(KEY_REFS_JSON, stored.toString())
        .apply();

    return stored.length();
  }

  public static List<String> getSavedReferenceIds(Context context) {
    List<String> ids = new ArrayList<>();
    try {
      String raw = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
          .getString(KEY_REFS_JSON, "[]");
      JSONArray arr = new JSONArray(raw);
      for (int i = 0; i < arr.length(); i++) {
        JSONObject obj = arr.optJSONObject(i);
        if (obj != null) {
          String id = obj.optString("id", "");
          if (!id.isEmpty()) ids.add(id);
        }
      }
    } catch (Exception ignored) {
    }
    return ids;
  }

  private static List<float[]> loadSavedReferenceVectors(Context context) {
    List<float[]> vectors = new ArrayList<>();
    try {
      String raw = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
          .getString(KEY_REFS_JSON, "[]");
      JSONArray arr = new JSONArray(raw);
      for (int i = 0; i < arr.length(); i++) {
        JSONObject obj = arr.optJSONObject(i);
        if (obj == null) continue;
        JSONArray vecArr = obj.optJSONArray("vec");
        if (vecArr == null || vecArr.length() != TOTAL_DIM) continue;
        float[] vec = new float[TOTAL_DIM];
        for (int j = 0; j < TOTAL_DIM; j++) {
          vec[j] = (float) vecArr.optDouble(j, 0.0);
        }
        vectors.add(vec);
      }
    } catch (Exception ignored) {
    }
    return vectors;
  }

  private static float cosineSimilarity(float[] a, float[] b) {
    if (a == null || b == null || a.length != b.length) return 0f;
    double dot = 0.0;
    for (int i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
    }
    return (float) dot;
  }

  public static MatchResult evaluateCandidateBitmap(Context context, Bitmap candidate) {
    if (candidate == null) {
      return new MatchResult(false, 0, 0, "none");
    }
    List<float[]> refs = loadSavedReferenceVectors(context);
    FaceDetector detector = createDetector();
    try {
      List<Face> faces = Tasks.await(
          detector.process(InputImage.fromBitmap(candidate, 0)),
          10,
          TimeUnit.SECONDS
      );
      if (faces == null || faces.isEmpty()) {
        return new MatchResult(false, 0, 0, "none");
      }

      if (refs.isEmpty()) {
        return new MatchResult(true, faces.size(), 50, "possible");
      }

      float bestCos = -1.0f;
      for (Face face : faces) {
        float[] vec = extractFaceVector(candidate, face);
        if (vec == null) continue;
        for (float[] refVec : refs) {
          float cos = cosineSimilarity(vec, refVec);
          if (cos > bestCos) {
            bestCos = cos;
          }
        }
      }

      if (bestCos < -0.5f) {
        return new MatchResult(true, faces.size(), 35, "low");
      }

      // Map cosine similarity (~0.25..0.88) cleanly into 0..100 score.
      int score = Math.round(Math.max(0.0f, Math.min(1.0f, (bestCos - 0.15f) / 0.72f)) * 100.0f);
      String level = score >= 74 ? "high" : score >= 52 ? "possible" : "low";
      return new MatchResult(true, faces.size(), score, level);
    } catch (Exception e) {
      return new MatchResult(false, 0, 0, "none");
    } finally {
      detector.close();
    }
  }
}
