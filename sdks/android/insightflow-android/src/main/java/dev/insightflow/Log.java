package dev.insightflow;

/** Messages for the developer. Quiet unless debug is on, except for mistakes in the setup. */
final class Log {
  private static final String TAG = "InsightFlow";
  static volatile boolean debug;

  private Log() {}

  static void d(String message) {
    if (debug) android.util.Log.d(TAG, message);
  }

  /** Something the developer has to fix, or nothing will ever be recorded. */
  static void setup(String message) {
    android.util.Log.e(TAG, message);
  }

  /** The SDK must never take the app down, so its own failures end here. */
  static void failed(String what, Throwable error) {
    if (debug) android.util.Log.w(TAG, what + " failed", error);
  }
}
