package dev.insightflow;

import android.os.SystemClock;

/** A point in time on two clocks: the one people set, and one that only ever runs forward. */
final class Moment {
  /** Epoch ms: when something happened. */
  final long wall;
  /** Ms since boot: for how long something took. */
  final long mono;

  Moment(long wall, long mono) {
    this.wall = wall;
    this.mono = mono;
  }

  static Moment now() {
    return new Moment(System.currentTimeMillis(), SystemClock.elapsedRealtime());
  }

  /** This moment, or the other one if that came later. */
  Moment notBefore(Moment other) {
    return other != null && other.wall > wall ? other : this;
  }
}
