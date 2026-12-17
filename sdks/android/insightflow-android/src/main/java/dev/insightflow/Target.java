package dev.insightflow;

/** What was tapped: how to recognise it next time, and what the user sees on it. */
final class Target {
  /** "Button", "Checkbox"… never the app's own class names, which change with every obfuscated build. */
  final String type;
  /** The developer's name for it, or null. */
  final String id;
  /** The name of the nearest thing around it that has one, or null. */
  final String within;
  /** What is written on it, or an empty string. */
  final String label;
  /** Where in it the finger was, 0 to 1. */
  final float x;
  final float y;

  Target(String type, String id, String within, String label, float x, float y) {
    this.type = type;
    this.id = id;
    this.within = within;
    this.label = label;
    this.x = Math.max(0, Math.min(1, x));
    this.y = Math.max(0, Math.min(1, y));
  }

  /** The same target without what is written on it, because the developer masked it. */
  Target hidden() {
    return new Target(type, id, within, "", x, y);
  }

  /** The same for every tap on the same control, also after a restart. */
  String selector(boolean withLabel) {
    if (id != null) return "#" + id;
    if (withLabel && !label.isEmpty()) return type + " \"" + label + "\"";
    return within == null ? type : "#" + within + " " + type;
  }
}
