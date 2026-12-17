package dev.insightflow;

import android.os.Process;

/** Writes a crash down before the app dies of it, then lets whoever was responsible before do their part. */
final class CrashHandler implements Thread.UncaughtExceptionHandler {
  private final Engine engine;
  private final Thread.UncaughtExceptionHandler next;

  private CrashHandler(Engine engine, Thread.UncaughtExceptionHandler next) {
    this.engine = engine;
    this.next = next;
  }

  static void install(Engine engine) {
    Thread.setDefaultUncaughtExceptionHandler(new CrashHandler(engine, Thread.getDefaultUncaughtExceptionHandler()));
  }

  @Override
  public void uncaughtException(Thread thread, Throwable error) {
    try {
      engine.onCrash(Moment.now(), error);
    } catch (Throwable t) {
      // One crash at a time.
    }
    if (next != null) {
      next.uncaughtException(thread, error);
    } else {
      Process.killProcess(Process.myPid());
      System.exit(10);
    }
  }
}
