package dev.insightflow;

import android.os.Build;
import android.view.MotionEvent;
import android.view.View;
import java.util.ArrayList;
import java.util.List;

/** Follows the finger: a short touch that stays in one place is a tap, everything that moves is a drag. Main thread only. */
final class Touches {
  interface Listener {
    /** The window that positions are measured in: the activity's, also for touches in a dialog above it. Null if there is none. */
    View base();

    void onFinger(boolean down);

    void onTap(Moment at, Tap tap);

    /** @param path x, y and ms after the given time for each point */
    void onDrag(Moment from, List<int[]> path);
  }

  /** Logical pixels a finger may move, and how long it may stay, for a tap. */
  private static final int SLOP = 10;
  private static final long MAX_TAP_MS = 500;
  private static final long SAMPLE_MS = 100;
  private static final int MAX_POINTS = 100;

  private final Listener listener;
  private final int[] origin = new int[2];
  private final int[] inWindow = new int[2];
  private float density = 1;

  private Moment start;
  private float startX;
  private float startY;
  private boolean moved;
  private boolean severalFingers;
  private List<int[]> path = new ArrayList<>();
  private long sampledAt;
  private int lastAction = -1;
  private long lastAt;

  Touches(Listener listener) {
    this.listener = listener;
  }

  /** @param root the view the event is for; its own positions are relative to that */
  void onTouch(View root, MotionEvent event) {
    try {
      // When an app has put a callback of its own around ours, we are behind that one and in front of it.
      if (event.getAction() == lastAction && event.getEventTime() == lastAt) return;
      lastAction = event.getAction();
      lastAt = event.getEventTime();
      View base = listener.base();
      if (root == null || base == null) return;
      follow(root, base, event);
    } catch (Throwable t) {
      Log.failed("following a touch", t);
    }
  }

  private void follow(View root, View base, MotionEvent event) {
    switch (event.getActionMasked()) {
      case MotionEvent.ACTION_DOWN:
        locate(base);
        start = Moment.now();
        startX = event.getRawX();
        startY = event.getRawY();
        moved = false;
        severalFingers = false;
        sampledAt = 0;
        listener.onFinger(true);
        break;
      case MotionEvent.ACTION_POINTER_DOWN:
        severalFingers = true;
        break;
      case MotionEvent.ACTION_MOVE:
        if (start != null) move(event);
        break;
      case MotionEvent.ACTION_UP:
        if (start == null) break;
        move(event);
        if (!moved && !severalFingers && event.getEventTime() - event.getDownTime() <= MAX_TAP_MS) {
          Target target = TapFinder.find(root, event.getX(), event.getY());
          listener.onTap(Moment.now(), new Tap(x(event), y(event), target));
        }
        end();
        break;
      case MotionEvent.ACTION_CANCEL:
        if (start != null) end();
        break;
      default:
        break;
    }
  }

  private void move(MotionEvent event) {
    if (Math.hypot(event.getRawX() - startX, event.getRawY() - startY) / density >= SLOP) moved = true;
    long now = event.getEventTime();
    if (!moved || now - sampledAt < SAMPLE_MS) return;
    sampledAt = now;
    path.add(new int[] {x(event), y(event), (int) (Moment.now().mono - start.mono)});
    if (path.size() >= MAX_POINTS) sendPath();
  }

  private void end() {
    sendPath();
    start = null;
    listener.onFinger(false);
  }

  private void sendPath() {
    if (path.isEmpty()) return;
    listener.onDrag(start, path);
    path = new ArrayList<>();
  }

  /** Where the picture of the app begins on the screen. */
  private void locate(View base) {
    density = base.getResources().getDisplayMetrics().density;
    base.getLocationOnScreen(origin);
    if (Build.VERSION.SDK_INT < Camera.COPIES_SINCE) return;
    // A copy of the window shows what was moved up for the keyboard where it is now, not where the views think it is.
    base.getLocationInWindow(inWindow);
    origin[1] -= inWindow[1];
  }

  private int x(MotionEvent event) {
    return Math.round((event.getRawX() - origin[0]) / density);
  }

  private int y(MotionEvent event) {
    return Math.round((event.getRawY() - origin[1]) / density);
  }
}
