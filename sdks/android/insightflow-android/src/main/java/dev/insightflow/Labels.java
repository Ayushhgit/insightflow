package dev.insightflow;

import android.content.res.Resources;
import android.text.method.PasswordTransformationMethod;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

/** Names for views: what the user reads on them, what the developer calls them, and what kind they are. */
final class Labels {
  /** A label is cut to 60 characters, so there is no need to read on after this many. */
  static final int ENOUGH = 300;

  private Labels() {}

  /** The text on a view or the texts inside it, or else a description of it. Never what was typed into an input. */
  static String of(View view) {
    if (Privacy.isInput(view)) return view instanceof TextView ? Redact.label(((TextView) view).getHint()) : "";
    StringBuilder text = new StringBuilder();
    read(view, text);
    return Redact.label(text.toString().trim().isEmpty() ? description(view) : text);
  }

  private static void read(View view, StringBuilder text) {
    if (view.getVisibility() != View.VISIBLE || Privacy.isHidden(view) || Privacy.isInput(view)) return;
    if (view instanceof TextView) {
      TextView label = (TextView) view;
      if (!(label.getTransformationMethod() instanceof PasswordTransformationMethod)) text.append(label.getText()).append(' ');
    } else if (view instanceof ViewGroup) {
      ViewGroup group = (ViewGroup) view;
      for (int i = 0; i < group.getChildCount() && text.length() < ENOUGH; i++) read(group.getChildAt(i), text);
    }
  }

  private static CharSequence description(View view) {
    if (view.getVisibility() != View.VISIBLE || Privacy.isHidden(view)) return null;
    CharSequence own = view.getContentDescription();
    if (own != null && own.length() > 0) return own;
    if (view instanceof ViewGroup) {
      ViewGroup group = (ViewGroup) view;
      for (int i = 0; i < group.getChildCount(); i++) {
        CharSequence inside = description(group.getChildAt(i));
        if (inside != null) return inside;
      }
    }
    return null;
  }

  /** The name from android:id="@+id/name", or null. */
  static String id(View view) {
    int id = view.getId();
    int owner = id >>> 24;
    // 0: made up while the app runs. 1: Android's own, such as button1 in every dialog.
    if (id == View.NO_ID || owner <= 1) return null;
    try {
      String name = view.getResources().getResourceEntryName(id);
      return name.startsWith("0_resource_name") ? null : name; // names were stripped from the app to save space
    } catch (Resources.NotFoundException e) {
      return null;
    }
  }

  /** The Android class a view builds on. The app's and AndroidX's own names are scrambled in every release. */
  static String type(View view) {
    for (Class<?> c = view.getClass(); c != null; c = c.getSuperclass()) {
      if (c.getName().startsWith("android.") && !c.getName().startsWith("android.support.")) return c.getSimpleName();
    }
    return "View";
  }
}
