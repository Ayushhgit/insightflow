package dev.insightflow;

import android.app.Activity;

/** The only way to {@link FragmentScreens}, which can't even be loaded in an app without androidx.fragment. */
final class Fragments {
  private static final boolean PRESENT = isPresent();

  private Fragments() {}

  private static boolean isPresent() {
    try {
      return FragmentScreens.isSupported();
    } catch (Throwable t) { // NoClassDefFoundError
      return false;
    }
  }

  /** Calls back whenever a fragment of the activity appears or goes. */
  static void watch(Activity activity, Runnable changed) {
    if (PRESENT) FragmentScreens.watch(activity, changed);
  }

  /**
   * The name of the fragment that is the activity's current screen, or null when none is.
   *
   * @param resumed the activity is in use, and not just visible behind another one
   */
  static String screenIn(Activity activity, boolean resumed) {
    return PRESENT ? FragmentScreens.screenIn(activity, resumed) : null;
  }
}
