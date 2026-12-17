package dev.insightflow;

import java.util.UUID;

/** Random ids in the shapes the server accepts. */
final class Ids {
  private Ids() {}

  static String uuid() {
    return UUID.randomUUID().toString();
  }

  /** At most 12 characters are fully random; that is enough for ids that only have to differ within a session. */
  static String hex(int length) {
    return uuid().replace("-", "").substring(0, length);
  }

  /** Begins with the time in base 36, from which the server reads the day the session belongs to. */
  static String session(long startedAt) {
    return Long.toString(startedAt, 36) + "-" + hex(12);
  }
}
