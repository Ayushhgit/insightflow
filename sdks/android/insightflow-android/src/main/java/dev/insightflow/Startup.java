package dev.insightflow;

import android.os.Build;
import android.os.Handler;
import android.os.Process;
import android.os.SystemClock;
import android.system.Os;
import android.system.OsConstants;
import java.io.File;

/** Measures a cold start: from the moment the system made the process to the first frame the user could see. */
final class Startup {
  /** Longer than this, and the process was not started to show the app. */
  private static final long MAX_MS = 60_000;
  /** If the first activity comes this soon, the process was started for it, even if the main thread had a moment to itself. */
  private static final long SOON_MS = 3000;

  /** Ms since boot when the process was made; 0 if that isn't known. */
  private volatile long born;
  private volatile boolean idled;
  private boolean decided;
  private boolean forUser;

  void begin(Handler main, Worker worker) {
    if (Build.VERSION.SDK_INT >= 24) born = Process.getStartElapsedRealtime();
    else worker.post(() -> born = readBirth());
    // The message that creates the first activity is in the queue already, unless the app was started for something else:
    // a notification, a widget, a job.
    main.post(() -> idled = true);
  }

  /** An activity is being created. Only the first one in the process says anything about the start. */
  void onActivity() {
    if (decided) return;
    decided = true;
    forUser = !idled || SystemClock.elapsedRealtime() - born < SOON_MS;
  }

  /** Ms from the start of the process until now, or 0 when that would say nothing about how fast the app starts. */
  long elapsed() {
    long ms = SystemClock.elapsedRealtime() - born;
    return forUser && born > 0 && ms < MAX_MS ? ms : 0;
  }

  /** Before Android 7 only the kernel knows. The 22nd field of this file is the start time in clock ticks since boot. */
  private static long readBirth() {
    String stat = Disk.text(new File("/proc/self/stat"));
    if (stat == null) return 0;
    // The second field is the process name in brackets and can have spaces in it.
    String[] fields = stat.substring(stat.lastIndexOf(')') + 2).split(" ");
    return Long.parseLong(fields[19]) * 1000 / Os.sysconf(OsConstants._SC_CLK_TCK);
  }
}
