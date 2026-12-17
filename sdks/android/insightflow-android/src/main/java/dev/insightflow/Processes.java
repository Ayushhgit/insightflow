package dev.insightflow;

import android.annotation.SuppressLint;
import android.app.Application;
import android.content.Context;
import android.os.Build;

/** Apps can spread over several processes, and Android runs their Application class in each of them. */
final class Processes {
  private Processes() {}

  static boolean isMain(Context context) {
    String name = name();
    return name == null || name.equals(context.getApplicationInfo().processName);
  }

  /** Null when it can't be found out. */
  @SuppressLint("PrivateApi")
  static String name() {
    if (Build.VERSION.SDK_INT >= 28) return Application.getProcessName();
    try {
      // Hidden before Android 9, and open to apps there.
      return (String) Class.forName("android.app.ActivityThread").getMethod("currentProcessName").invoke(null);
    } catch (Throwable t) {
      return null;
    }
  }
}
