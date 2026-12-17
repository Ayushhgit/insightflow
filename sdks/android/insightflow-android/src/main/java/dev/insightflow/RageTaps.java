package dev.insightflow;

/** Recognises impatience: three or more taps on one spot within a second. */
final class RageTaps {
  static final long WINDOW_MS = 1000;
  private static final double RADIUS = 30;
  private static final int MIN_TAPS = 3;

  /** Times of the last three taps, as a ring. */
  private final long[] times = new long[MIN_TAPS];
  private int count;
  private long last;
  private double x;
  private double y;
  private boolean rage;

  /** Adds a tap. Returns the size of the burst that ended because this tap isn't part of it, or 0. */
  int tap(long at, double x, double y) {
    boolean apart = at - last > WINDOW_MS || Math.hypot(x - this.x, y - this.y) > RADIUS;
    int ended = count > 0 && apart ? end() : 0;
    if (count == 0) {
      this.x = x;
      this.y = y;
    }
    times[count % MIN_TAPS] = at;
    count++;
    last = at;
    if (count >= MIN_TAPS && at - times[count % MIN_TAPS] <= WINDOW_MS) rage = true;
    return ended;
  }

  /** Ends the current burst. Returns how many taps it had, or 0 when they were nothing special. */
  int end() {
    int taps = rage ? count : 0;
    count = 0;
    rage = false;
    return taps;
  }

  /** True when a tap now would no longer belong to the burst. */
  boolean over(long now) {
    return count > 0 && now - last >= WINDOW_MS;
  }
}
