package dev.insightflow;

/** Who is using the app, and when one visit ends and the next begins. */
final class Identity {
  static final long IDLE_MS = 30 * 60_000L;
  static final long MAX_MS = 24 * 60 * 60_000L;
  /** A phone's clock that was set back by more than this would otherwise keep a session alive for good. */
  private static final long CLOCK_SLACK_MS = 60_000;

  final State state;

  Identity(State state, long now) {
    this.state = state;
    if (state.visitor == null) renew(now);
  }

  /** True when the last session is over by now, or there has been none. */
  boolean expired(long now) {
    return state.session == null
        || now - state.lastActive > IDLE_MS
        || now - state.sessionStart > MAX_MS
        || now < state.sessionStart - CLOCK_SLACK_MS;
  }

  /** Counts as activity. Returns true when that began a new session. */
  boolean touch(long now) {
    boolean fresh = expired(now);
    if (fresh) {
      state.session = Ids.session(now);
      state.sessionStart = now;
      state.visits++;
      state.nextFrame = 0;
      state.replayBytes = 0;
      state.lastActive = now;
    }
    state.lastActive = Math.max(state.lastActive, now);
    return fresh;
  }

  /** Somebody else is using the app from here on. */
  void renew(long now) {
    state.forget();
    state.visitor = Ids.uuid();
    state.firstSeen = now;
  }

  boolean firstVisit() {
    return state.visits <= 1;
  }
}
