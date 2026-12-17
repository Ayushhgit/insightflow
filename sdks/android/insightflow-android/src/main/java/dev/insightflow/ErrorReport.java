package dev.insightflow;

import org.json.JSONObject;

/** Turns an exception into the properties of an $exception event. */
final class ErrorReport {
  private static final int MAX_MESSAGE = 500;
  private static final int MAX_STACK = 2000;
  private static final int MAX_CAUSES = 10;
  /** How much of a stack to show before going on with what caused it. */
  private static final int FRAMES_BEFORE_CAUSE = 12;
  /** Code that rarely is where the mistake was made. */
  private static final String[] LIBRARIES = {
    "java.", "javax.", "jdk.", "sun.", "libcore.", "dalvik.", "android.", "com.android.", "androidx.", "kotlin.", "kotlinx.",
    TouchCallback.class.getName(), // every touch passes through it, so it is in the stack of whatever a tap sets off
  };

  private ErrorReport() {}

  /** @param extra the app's own properties, which can't replace ours; may be null */
  static JSONObject of(Throwable thrown, boolean fatal, JSONObject extra) {
    JSONObject report = extra == null ? new JSONObject() : extra;
    Throwable error = unwrap(thrown);
    Json.put(report, "message", message(error));
    Json.put(report, "source", source(error));
    Json.put(report, "stack", stack(error));
    if (fatal) Json.put(report, "fatal", true);
    else report.remove("fatal");
    return report;
  }

  /** Android wraps the app's exceptions in "Unable to start activity…" and the like. Those wrappers explain nothing. */
  private static Throwable unwrap(Throwable error) {
    for (int i = 0; i < MAX_CAUSES && error.getCause() != null; i++) {
      String message = error.getMessage();
      StackTraceElement[] stack = error.getStackTrace();
      boolean says = message != null && !message.contains(error.getCause().toString());
      boolean own = stack.length > 0 && !isLibrary(stack[0].getClassName());
      if (says && own) break;
      error = error.getCause();
    }
    return error;
  }

  private static String message(Throwable error) {
    String name = error.getClass().getSimpleName();
    if (name.isEmpty()) name = error.getClass().getName();
    String text = error.getMessage();
    return Redact.cut(text == null ? name : name + ": " + text, MAX_MESSAGE);
  }

  /** File and line of the innermost call that is the app's own, or else of the innermost call. */
  private static String source(Throwable error) {
    StackTraceElement[] stack = error.getStackTrace();
    if (stack.length == 0) return "";
    StackTraceElement place = stack[0];
    for (StackTraceElement frame : stack) {
      if (isLibrary(frame.getClassName())) continue;
      place = frame;
      break;
    }
    String file = place.getFileName() == null ? place.getClassName() : place.getFileName();
    return place.getLineNumber() > 0 ? file + ":" + place.getLineNumber() : file;
  }

  private static boolean isLibrary(String className) {
    for (String prefix : LIBRARIES) if (className.startsWith(prefix)) return true;
    return false;
  }

  private static String stack(Throwable error) {
    StringBuilder text = new StringBuilder();
    for (int i = 0; i < MAX_CAUSES && error != null && text.length() < MAX_STACK; i++, error = error.getCause()) {
      if (text.length() > 0) text.append("\nCaused by: ");
      text.append(Redact.cut(error.toString(), MAX_MESSAGE));
      int left = error.getCause() == null ? Integer.MAX_VALUE : FRAMES_BEFORE_CAUSE;
      for (StackTraceElement frame : error.getStackTrace()) {
        if (left-- == 0 || text.length() >= MAX_STACK) break;
        text.append("\n  at ").append(frame);
      }
    }
    return Redact.cut(text.toString(), MAX_STACK);
  }
}
