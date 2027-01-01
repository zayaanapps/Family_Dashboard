package com.zayaanapps.familydashboard;

import android.app.job.JobParameters;
import android.app.job.JobService;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Background JobService that checks for new Family Dashboard APK releases
 * periodically (even when the app is closed) and posts an Android notification.
 */
public class AppUpdateCheckService extends JobService {
  private ExecutorService executor;

  @Override
  public boolean onStartJob(JobParameters params) {
    if (executor == null || executor.isShutdown()) {
      executor = Executors.newSingleThreadExecutor();
    }
    executor.execute(() -> {
      try {
        AppUpdateNotifier.checkAndNotifyIfUpdateAvailable(getApplicationContext(), false);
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
