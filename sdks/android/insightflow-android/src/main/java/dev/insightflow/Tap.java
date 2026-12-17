package dev.insightflow;

import org.json.JSONObject;

/** A short touch that stayed in one place. */
final class Tap {
  /** Position in the window, in logical pixels. */
  final int x;
  final int y;
  final Target target;

  Tap(int x, int y, Target target) {
    this.x = x;
    this.y = y;
    this.target = target;
  }

  JSONObject props(boolean maskText) {
    return Json.of(
        "x", x, "y", y,
        "ex", round(target.x), "ey", round(target.y),
        "selector", target.selector(!maskText),
        "text", maskText || target.label.isEmpty() ? null : target.label,
        "tag", target.type);
  }

  private static double round(float share) {
    return Math.round(share * 10_000) / 10_000.0;
  }
}
