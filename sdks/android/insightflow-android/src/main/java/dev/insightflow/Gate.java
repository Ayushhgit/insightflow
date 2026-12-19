package dev.insightflow;

import java.util.ArrayList;
import java.util.List;

/**
 * Decides what becomes of everything that comes in: it is done at once, it waits until it is clear whether it may be done, or
 * it is dropped. Belongs to the worker thread, except for the phase, which every thread may read.
 */
final class Gate {
  enum Phase {
    /** Reading what is on the device, or asking the server for the project's settings. Everything waits. */
    STARTING,
    /** The user has to agree first. Nothing is stored or sent, and only what the app asked for is remembered. */
    WAITING,
    ON,
    /** Until the next launch, or until the user changes their mind. */
    OFF
  }

  interface Step {
    /** @param at when it happened or, if it had to wait long for the user to agree, when they did */
    void run(Moment at);
  }

  private static final class Held {
    final boolean asked;
    final Moment at;
    final Step step;

    Held(boolean asked, Moment at, Step step) {
      this.asked = asked;
      this.at = at;
      this.step = step;
    }
  }

  private static final int MAX_HELD = 300;
  /** After a wait for the user's answer that was longer than this, what the app reported counts from the answer on. */
  private static final long LONG_WAIT_MS = 60_000;

  private final Runnable afterStep;
  private final List<Held> held = new ArrayList<>();
  private volatile Phase phase = Phase.STARTING;

  /** @param afterStep called after each step that was done */
  Gate(Runnable afterStep) {
    this.afterStep = afterStep;
  }

  Phase phase() {
    return phase;
  }

  boolean isOpen() {
    return phase == Phase.ON;
  }

  /** @param asked the app called for it. Only such calls wait for the user to agree; what happened until then is dropped. */
  void submit(boolean asked, Moment at, Step step) {
    if (phase == Phase.ON) {
      try {
        step.run(at);
      } catch (Throwable t) {
        Log.failed("a step", t);
      }
      afterStep.run();
    } else if (phase == Phase.STARTING || (phase == Phase.WAITING && asked)) {
      if (held.size() < MAX_HELD) held.add(new Held(asked, at, step));
    }
  }

  void enter(Phase next, Moment now) {
    // With its own time, what the app reported long before the user agreed would become a visit of its own.
    boolean late = phase == Phase.WAITING && !held.isEmpty() && now.mono - held.get(0).at.mono > LONG_WAIT_MS;
    phase = next;
    List<Held> waiting = new ArrayList<>(held);
    held.clear();
    for (Held h : waiting) submit(h.asked, late ? now : h.at, h.step);
  }
}
