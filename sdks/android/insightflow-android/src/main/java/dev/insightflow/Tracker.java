package dev.insightflow;

import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/**
 * The rules of the protocol (docs/app-protocol.md): when a session starts, what it begins with, which screen an event
 * belongs to and how foreground time is counted. It has no clock and knows nothing about Android: every call says when it
 * happened. Belongs to the worker thread.
 */
final class Tracker {
  /** Where finished events go. */
  interface Out {
    void add(Event event);
  }

  private static final int MAX_HELD = 100;
  /** A crash within this time after the process was made is a crash of the app's start. */
  private static final long LAUNCH_MS = 60_000;

  private static final class Screen {
    final String id = Ids.hex(20);
    final String name;
    final String props;
    final String url;
    /** Foreground time so far, and how much of it has been reported. */
    long active;
    long reported;

    Screen(String name, String props, String url) {
      this.name = name;
      this.props = props;
      this.url = url;
    }

    boolean is(String otherName, String otherProps) {
      return name.equals(otherName) && (props == null ? otherProps == null : props.equals(otherProps));
    }
  }

  /** The app came to the front. Reported together with the first screen, so that a session begins with both. */
  private static final class Opening {
    final Moment at;
    final boolean cold;
    final long startMs;
    final Arrival arrival;

    Opening(Moment at, boolean cold, long startMs, Arrival arrival) {
      this.at = at;
      this.cold = cold;
      this.startMs = startMs;
      this.arrival = arrival;
    }
  }

  /** Something that has to wait: an event for its screen, or a screen for the app to be in front. */
  private static final class Held {
    final Moment at;
    final String name;
    final JSONObject props;

    Held(Moment at, String name, JSONObject props) {
      this.at = at;
      this.name = name;
      this.props = props;
    }
  }

  private final String appId;
  private final Identity identity;
  private final Out out;

  private Opening opening;
  private boolean openedBefore;
  /** Goes with the next screen view. */
  private Arrival arrival = Arrival.NONE;

  private Screen screen;
  private Held earlyScreen;
  /** Monotonic time up to which foreground time has been counted; -1 while the app is in the background. */
  private long counted = -1;
  private int width;
  private int height;

  /** A new screen is on its way and events wait for it. At the start of the process that is always so. */
  private boolean expecting = true;
  private final List<Held> held = new ArrayList<>();

  private final RageTaps rage = new RageTaps();
  private Tap lastTap;
  private Moment lastTapAt;
  private Screen lastTapScreen;
  private boolean maskText;

  Tracker(String appId, Identity identity, Out out) {
    this.appId = appId;
    this.identity = identity;
    this.out = out;
  }

  // ------------------------------------------------------------------ the app comes and goes

  /** The app came to the front. A screen follows, unless the one from before is still there. */
  void open(Moment at, boolean cold, long startMs, Arrival from) {
    counted = at.mono;
    openedBefore = true;
    opening = new Opening(at, cold, startMs, from);
    if (identity.expired(at.wall)) screen = null;
    if (screen == null) expecting = true;
    else touch(at);
    if (earlyScreen != null) {
      Held early = earlyScreen;
      earlyScreen = null;
      screen(early.at, early.name, early.props);
    }
  }

  /** The app left the front. What it showed is not "left": it is still there when the user comes back. */
  void background(Moment at) {
    endRage();
    release(null);
    engage(at);
    touch(at);
    add("$app_background", at, null);
    counted = -1;
    earlyScreen = null;
  }

  /** Reports the foreground time since the last report. */
  void engage(Moment at) {
    if (counted < 0 || screen == null) return;
    touch(at);
    count(at);
    long fresh = screen.active - screen.reported;
    if (fresh <= 0) return;
    screen.reported = screen.active;
    add("$engagement", at, Json.of("engaged_ms", fresh));
  }

  /**
   * The process is about to die: whatever was waiting for something goes out as it is.
   *
   * @param launched when the process was made
   */
  void lastWords(Moment at, Moment launched) {
    if (!openedBefore) { // it has not shown anything
      boolean starting = at.mono - launched.mono < LAUNCH_MS;
      open(starting ? launched : at, true, 0, Arrival.NONE);
    }
    endRage();
    release(null);
    engage(at);
    touch(at);
  }

  /** The event for a crash. Changes nothing, because the thread that asks is the one that crashed. */
  Event crash(Moment at, JSONObject report) {
    return identity.state.session == null ? null : event("$exception", at.wall, report, screen, Arrival.NONE);
  }

  // ------------------------------------------------------------------ screens

  /** Size of the window in logical pixels. */
  void size(int width, int height) {
    this.width = width;
    this.height = height;
  }

  /** A new screen is being built. Events the app sends meanwhile belong to it, not to the one before. */
  void expectScreen() {
    expecting = true;
  }

  /** A screen is showing. Only the waiting ends if it is the one that was there already. */
  void screen(Moment at, String name, JSONObject props) {
    if (counted < 0) {
      earlyScreen = new Held(at, name, props);
      return;
    }
    if (opening != null) at = at.notBefore(opening.at);
    if (identity.expired(at.wall)) screen = null;
    touch(at);
    String extra = props == null || props.length() == 0 ? null : props.toString();
    if (screen == null || !screen.is(name, extra)) {
      leave(at);
      show(at, name, extra);
    }
    release(at);
  }

  /**
   * Stops waiting for a screen and lets the held events go.
   *
   * @param floor when the screen appeared, so that its events aren't dated before it; null if none did
   */
  void release(Moment floor) {
    if (opening != null) {
      floor = opening.at;
      touch(floor);
    }
    expecting = false;
    if (held.isEmpty()) return;
    List<Held> waiting = new ArrayList<>(held);
    held.clear();
    for (Held event : waiting) track(event.at.notBefore(floor), event.name, event.props);
  }

  private void show(Moment at, String name, String props) {
    screen = new Screen(name, props, Redact.screen(appId, name));
    counted = Math.max(counted, at.mono);
    out.add(event("$pageview", at.wall, Json.parse(props), screen, arrival));
    arrival = Arrival.NONE;
  }

  private void leave(Moment at) {
    if (screen == null) return;
    count(at);
    add("$pageleave", at, Json.of(
        "engaged_ms", screen.active - screen.reported, "total_engaged_ms", screen.active, "duration_ms", screen.active));
    screen = null;
  }

  /** Adds the time since the last count to the screen that is showing. */
  private void count(Moment at) {
    if (counted < 0 || screen == null || at.mono <= counted) return;
    screen.active += at.mono - counted;
    counted = at.mono;
  }

  // ------------------------------------------------------------------ what the app and its user do

  /** An event of the app's own, or an error it caught. */
  void track(Moment at, String name, JSONObject props) {
    if (expecting) {
      if (held.size() < MAX_HELD) held.add(new Held(at, name, props));
      return;
    }
    touch(at);
    add(name, at, props);
  }

  void identify(Moment at, String user, JSONObject traits) {
    identity.state.user = user;
    track(at, "$identify", traits);
  }

  /** Somebody signed out: from here on it is another visitor, in another session. */
  void reset(Moment at) {
    Screen showing = null;
    if (openedBefore && opening == null) {
      endRage();
      release(null);
      if (counted >= 0) {
        showing = screen;
        leave(at);
      }
    }
    screen = null;
    identity.renew(at.wall);
    // A visit that has not been reported yet simply becomes the new visitor's. Only one that has begun is split.
    if (openedBefore && opening == null && counted >= 0) startOver(at, showing);
  }

  void tap(Moment at, Tap tap, boolean maskText) {
    touch(at);
    reportRage(rage.tap(at.mono, tap.x, tap.y));
    this.maskText = maskText;
    lastTap = tap;
    lastTapAt = at;
    lastTapScreen = screen;
    add("$click", at, tap.props(maskText));
  }

  /** Reports a burst of taps once it is clear that no more follow. */
  void settleTaps(Moment now) {
    if (rage.over(now.mono)) endRage();
  }

  private void endRage() {
    reportRage(rage.end());
  }

  /** The report belongs to the last tap of the burst: where that was, and when. */
  private void reportRage(int taps) {
    if (taps == 0) return;
    JSONObject props = lastTap.props(maskText);
    Json.put(props, "clicks", taps);
    out.add(event("$rageclick", lastTapAt.wall, props, lastTapScreen, Arrival.NONE));
  }

  // ------------------------------------------------------------------ sessions

  /** Every event is activity. This reports an opening that is still waiting, and begins a new session when the last one is over. */
  private void touch(Moment at) {
    if (opening != null) {
      Opening o = opening;
      opening = null;
      identity.touch(o.at.wall);
      arrival = o.arrival;
      add("$app_open", o.at, Json.of("cold", o.cold, "start_ms", o.startMs > 0 ? o.startMs : null, "link", o.arrival.link));
    } else if (identity.expired(at.wall)) {
      Screen showing = screen;
      screen = null;
      if (counted >= 0) startOver(at, showing);
      else identity.touch(at.wall); // in the background nothing opens and nothing shows
    } else {
      identity.touch(at.wall);
    }
  }

  /** Begins a session while the app is in use. */
  private void startOver(Moment at, Screen showing) {
    identity.touch(at.wall);
    add("$app_open", at, Json.of("cold", false));
    if (showing != null) show(at, showing.name, showing.props);
  }

  // ------------------------------------------------------------------ events

  private void add(String name, Moment at, JSONObject props) {
    out.add(event(name, at.wall, props, screen, Arrival.NONE));
  }

  private Event event(String name, long time, JSONObject props, Screen on, Arrival from) {
    State s = identity.state;
    String url = on == null ? Redact.screen(appId, "") : on.url;
    JSONObject event = Json.of(
        "u", Ids.uuid(), "n", name, "t", time, "s", s.session, "p", on == null ? null : on.id, "i", s.user,
        "url", from.campaign == null ? url : url + "?" + from.campaign, "r", from.referrer,
        "dw", width > 0 ? width : null, "dh", height > 0 ? height : null, "vh", height > 0 ? height : null,
        "nv", identity.firstVisit() ? 1 : null,
        "pr", props == null || props.length() == 0 ? null : props);
    return new Event(s.visitor, s.firstSeen, s.visits, s.session, time, event.toString());
  }
}
