package dev.insightflow;

import android.os.Handler;
import android.os.HandlerThread;
import android.os.Process;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** The SDK's own thread. Everything that touches the disk or the session happens here, in order, at low priority. */
final class Worker {
  private final HandlerThread thread = new HandlerThread("InsightFlow", Process.THREAD_PRIORITY_BACKGROUND);
  private final Handler handler;

  Worker() {
    thread.start();
    handler = new Handler(thread.getLooper());
  }

  Handler handler() {
    return handler;
  }

  void post(Runnable job) {
    handler.post(guarded(job));
  }

  void postLater(Runnable job, long ms) {
    handler.postDelayed(guarded(job), ms);
  }

  /** Runs the job after everything that is queued, and waits for it, but not longer than this. */
  void finish(Runnable job, long ms) {
    final Runnable last = guarded(job);
    if (Thread.currentThread() == thread) {
      last.run();
      return;
    }
    final CountDownLatch done = new CountDownLatch(1);
    handler.post(() -> {
      last.run();
      done.countDown();
    });
    try {
      Process.setThreadPriority(thread.getThreadId(), Process.THREAD_PRIORITY_DEFAULT); // somebody is waiting
    } catch (RuntimeException e) {
      // Then it takes a little longer.
    }
    await(done, ms);
  }

  static void await(CountDownLatch done, long ms) {
    try {
      done.await(ms, TimeUnit.MILLISECONDS);
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
    }
  }

  private static Runnable guarded(final Runnable job) {
    return () -> {
      try {
        job.run();
      } catch (Throwable t) {
        Log.failed("background work", t);
      }
    };
  }
}
