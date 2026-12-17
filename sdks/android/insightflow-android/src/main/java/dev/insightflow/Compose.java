package dev.insightflow;

import android.view.View;

/**
 * Jetpack Compose draws a whole user interface inside a single view. Everything that knows Compose is in {@link ComposeTree},
 * which is only touched when the app has Compose, so nothing breaks when it doesn't.
 */
final class Compose {
  private static final boolean PRESENT = isPresent();

  private Compose() {}

  private static boolean isPresent() {
    try {
      // Through the class itself instead of its name: in a shrunken app the name would be another one.
      return ComposeTree.isSupported();
    } catch (Throwable t) { // NoClassDefFoundError
      return false;
    }
  }

  /** True for the view Compose draws in. */
  static boolean draws(View view) {
    return PRESENT && ComposeTree.draws(view);
  }

  /** What is at this position of a view that {@link #draws}, or null. */
  static Hit find(View view, float x, float y) {
    return ComposeTree.find(view, x, y);
  }

  static void cover(View view, Covers covers) {
    ComposeTree.cover(view, covers);
  }

  /** What a finger hit in Compose. */
  static final class Hit {
    final Target target;
    /** It does something when tapped. */
    final boolean reacts;

    Hit(Target target, boolean reacts) {
      this.target = target;
      this.reacts = reacts;
    }
  }
}
