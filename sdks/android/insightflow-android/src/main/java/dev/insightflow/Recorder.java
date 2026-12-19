package dev.insightflow;

import android.app.Activity;
import android.os.Build;
import android.os.Handler;
import android.os.SystemClock;
import android.view.View;
import java.util.List;

/**
 * Decides when to take a picture: shortly after a screen appeared or something was tapped, once a second while something
 * moves, and once more when it has come to rest. Never more than two a second, and fewer where pictures are expensive or
 * keep turning out the same. Main thread only.
 */
final class Recorder {
  private static final long AFTER_SCREEN_MS = 400;
  private static final long AFTER_TAP_MS = 350;
  private static final long SETTLED_MS = 350;
  private static final long MOVING_MS = 1000;
  private static final long MIN_GAP_MS = 500;
  private static final long MAX_GAP_MS = 4000;
  private static final long RETRY_MS = 100;
  /** A list that was thrown has come to rest after this time. */
  private static final long THROW_MS = 4000;
  /** Drawing all views may take at most one part in this many of the main thread's time. */
  private static final int DRAWING_SHARE = 40;
  /** From this on, drawing would be noticed while something moves, so those pictures are left out. */
  private static final long SLOW_MS = 4;
  private static final long NEVER = Long.MAX_VALUE;

  /** What the recorder needs to know about the app. */
  interface Scene {
    Activity activity();

    /** Address of the screen that is showing, or null if it has no name. */
    String url();

    /** Another screen is coming up and has no name yet. */
    boolean isChanging();
  }

  private final Scene scene;
  private final Handler main;
  private final Camera camera;

  /** Null while nothing is recorded. */
  private Settings settings;
  /** A screen appeared or something was tapped: when to take the picture. */
  private long wanted = NEVER;
  /** When drawing began that no picture shows yet, and when the last frame of it was. */
  private long movedSince = NEVER;
  private long movedAt;
  private long lastAt;
  private int unchanged;
  private boolean fingerDown;
  private long fingerAt;
  /** The last touch moved something. */
  private boolean dragged;
  private boolean waitsForFrame;
  private boolean scheduled;
  private final Runnable tick = () -> {
    scheduled = false;
    try {
      tick();
    } catch (Throwable t) {
      Log.failed("taking a picture", t);
    }
  };

  Recorder(Scene scene, Handler main, Camera camera) {
    this.scene = scene;
    this.main = main;
    this.camera = camera;
  }

  void start(Settings settings) {
    boolean fresh = this.settings == null;
    this.settings = settings;
    if (fresh) want(AFTER_TAP_MS);
  }

  void stop() {
    settings = null;
    wanted = NEVER;
    movedSince = NEVER;
    waitsForFrame = false;
  }

  /** Another screen is showing, or the same one in a window of another size. */
  void onScreen() {
    unchanged = 0;
    wanted = NEVER; // a tap that led here no longer needs a picture of its own
    want(AFTER_SCREEN_MS);
  }

  void onTap() {
    unchanged = 0;
    want(AFTER_TAP_MS);
  }

  void onFinger(boolean down) {
    fingerDown = down;
    fingerAt = SystemClock.uptimeMillis();
    if (down) dragged = false;
    unchanged = 0;
  }

  void onDrag() {
    dragged = true;
  }

  /** Called for every frame. */
  void onDraw() {
    if (settings == null) return;
    movedAt = SystemClock.uptimeMillis();
    if (movedSince == NEVER) movedSince = movedAt;
    if (!scheduled) schedule(SETTLED_MS);
  }

  /** True when {@link #afterFrame} should be called right after the frame that is being drawn. */
  boolean needsFrame() {
    return settings != null && (waitsForFrame || camera.isBusy());
  }

  void afterFrame() {
    camera.afterFrame();
    if (waitsForFrame) take(true);
  }

  /** The last picture was developed. */
  void onDeveloped(boolean changed) {
    unchanged = changed ? 0 : unchanged + 1;
  }

  private void want(long ms) {
    wanted = Math.min(wanted, SystemClock.uptimeMillis() + ms);
    if (settings != null) schedule(ms);
  }

  private void schedule(long ms) {
    main.removeCallbacks(tick);
    main.postDelayed(tick, Math.max(0, ms));
    scheduled = true;
  }

  private long due() {
    long due = wanted;
    if (movedSince != NEVER) {
      long settled = movedAt + SETTLED_MS;
      boolean slow = camera.drawMs() > SLOW_MS;
      due = Math.min(due, slow ? settled : Math.min(settled, Math.max(movedSince, lastAt) + MOVING_MS));
    }
    if (due == NEVER) return NEVER;
    long gap = Math.max(Math.min(MIN_GAP_MS << Math.min(unchanged, 10), MAX_GAP_MS), camera.drawMs() * DRAWING_SHARE);
    return Math.max(due, lastAt + gap);
  }

  private void tick() {
    if (settings == null) return;
    long due = due();
    if (due == NEVER) return;
    long wait = due - SystemClock.uptimeMillis();
    if (wait > 0) schedule(wait);
    else take(false);
  }

  private void take(boolean justDrawn) {
    waitsForFrame = false;
    if (settings == null) return;
    if (camera.isBusy() || scene.isChanging()) {
      schedule(RETRY_MS);
      return;
    }
    Activity activity = scene.activity();
    String url = scene.url();
    View base = activity == null ? null : activity.getWindow().peekDecorView();
    // When there is nothing to see yet, the first frame brings us back here.
    if (base == null || url == null || isTiny(activity)) return;
    List<View> roots = Windows.from(base);
    if (roots.isEmpty()) return;
    if (!camera.take(url, roots, settings, isStretched(), justDrawn)) {
      waitsForFrame = true;
      schedule(MOVING_MS); // in case no frame comes
      return;
    }
    lastAt = SystemClock.uptimeMillis();
    wanted = NEVER;
    movedSince = NEVER;
  }

  /** Since Android 12, a list that is pulled or thrown beyond its end may be stretched, until it doesn't move any more. */
  private boolean isStretched() {
    if (Build.VERSION.SDK_INT < 31) return false;
    long now = SystemClock.uptimeMillis();
    return fingerDown || (dragged && now - fingerAt < THROW_MS && now - movedAt < SETTLED_MS);
  }

  /** In a picture-in-picture window there is nothing to see and nothing to tap. */
  private static boolean isTiny(Activity activity) {
    return Build.VERSION.SDK_INT >= 24 && activity.isInPictureInPictureMode();
  }
}
