package com.zayaanapps.familydashboard;

import android.app.job.JobParameters;
import android.app.job.JobService;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Android JobService that periodically scans newly added device photos for Zayaan
 * using saved reference faces from the existing gallery and auto-uploads or notifies.
 */
public class DevicePhotoSyncJobService extends JobService {
  private ExecutorService executor;

  @Override
  public boolean onStartJob(JobParameters params) {
    if (executor == null || executor.isShutdown()) {
      executor = Executors.newSingleThreadExecutor();
    }
    executor.execute(() -> {
      try {
        DevicePhotoSyncWorker.runBackgroundCheck(getApplicationContext());
      } finally {
        jobFinished(params, false);
      }
    });
    return true;
  }

  @Override
  public boolean onStopJob(JobParameters params) {
    if (executor != null) {
      executor.shutdownNow();
      executor = null;
    }
    return true;
  }

  @Override
  public void onDestroy() {
    if (executor != null) {
      executor.shutdownNow();
      executor = null;
    }
    super.onDestroy();
  }
}
