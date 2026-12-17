package dev.insightflow;

import android.os.Build;
import android.text.InputType;
import android.text.method.PasswordTransformationMethod;
import android.view.View;
import android.widget.EditText;
import android.widget.TextView;

/** What the SDK must not see. */
final class Privacy {
  /** In a layout: android:tag="if-mask" or "if-block". In Compose: the beginning of a testTag. */
  private static final String MASK = "if-mask";
  private static final String BLOCK = "if-block";

  private Privacy() {}

  static void mask(View view) {
    view.setTag(R.id.insightflow_privacy, MASK);
  }

  static void block(View view) {
    view.setTag(R.id.insightflow_privacy, BLOCK);
  }

  /** Covered in pictures; taps inside go without a label. */
  static boolean isHidden(View view) {
    return isHiddenTag(view.getTag(R.id.insightflow_privacy)) || isHiddenTag(view.getTag()) || isSensitive(view);
  }

  /** Like hidden, and nothing inside is ever looked at. */
  static boolean isBlocked(View view) {
    return isBlockedTag(view.getTag(R.id.insightflow_privacy)) || isBlockedTag(view.getTag());
  }

  static boolean isHiddenTag(Object tag) {
    return tag instanceof String && (((String) tag).startsWith(MASK) || isBlockedTag(tag));
  }

  static boolean isBlockedTag(Object tag) {
    return tag instanceof String && ((String) tag).startsWith(BLOCK);
  }

  /** Android 15 lets an app keep a view out of screen sharing. What other people must not see there counts here too. */
  private static boolean isSensitive(View view) {
    // One password field marks the whole view that Compose draws in; inside it, every field is looked at by itself.
    return Build.VERSION.SDK_INT >= 35 && view.isContentSensitive() && !Compose.draws(view);
  }

  /** Somewhere to type. What is in it is never read. */
  static boolean isInput(View view) {
    return view instanceof EditText || view.onCheckIsTextEditor();
  }

  static boolean isPassword(TextView view) {
    if (view.getTransformationMethod() instanceof PasswordTransformationMethod) return true;
    int type = view.getInputType();
    int variation = type & InputType.TYPE_MASK_VARIATION;
    if ((type & InputType.TYPE_MASK_CLASS) == InputType.TYPE_CLASS_NUMBER) {
      return variation == InputType.TYPE_NUMBER_VARIATION_PASSWORD;
    }
    return (type & InputType.TYPE_MASK_CLASS) == InputType.TYPE_CLASS_TEXT
        && (variation == InputType.TYPE_TEXT_VARIATION_PASSWORD
            || variation == InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
            || variation == InputType.TYPE_TEXT_VARIATION_WEB_PASSWORD);
  }
}
