package dev.insightflow;

import android.app.Activity;
import android.content.Context;
import android.content.ContextWrapper;

/** Views and other objects know their activity only through layers of wrapped contexts. */
final class Activities {
  private Activities() {}

  /** The activity behind a context, or null. */
  static Activity of(Context context) {
    while (context instanceof ContextWrapper) {
      if (context instanceof Activity) return (Activity) context;
      context = ((ContextWrapper) context).getBaseContext();
    }
    return null;
  }
}
