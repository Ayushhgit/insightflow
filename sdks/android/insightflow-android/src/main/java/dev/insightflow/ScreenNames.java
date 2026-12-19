package dev.insightflow;

import android.app.Activity;
import android.os.Handler;
import android.view.View;
import java.util.Map;
import java.util.WeakHashMap;
import org.json.JSONObject;

/**
 * Works out what to call the screen that is showing. A name the app gives with screen() always wins, then the destination of
 * a NavController, then a fragment that fills the window, then the activity. Main thread only.
 */
final class ScreenNames {
  /** A screen and what is known about it. */
  static final class Named {
    final String name;
    final JSONObject props;
    /** Given with screen(). */
    final boolean byHand;

    Named(String name, JSONObject props, boolean byHand) {
      this.name = name;
      this.props = props;
      this.byHand = byHand;
    }
  }

  interface Listener {
    /** A screen is showing; possibly the same as before, when its activity came back. */
    void onScreen(Moment at, Named screen);
  }

  /**
   * An activity's own name is the last resort. It waits this long for something better: a fragment that is still being added,
   * a navigation graph that is still being set up, a call of screen().
   */
  private static final long PATIENCE_MS = 200;
  /** If nothing is drawn after a change, such as behind the lock screen, the name is settled anyway. */
  private static final long NO_FRAME_MS = 1000;

  private final boolean automatic;
  private final Handler main;
  private final Listener listener;

  /** The activity that has the user's attention, whether or not it has been drawn yet. */
  private Activity top;
  /** It can be used. Not so while it is being made, or while something like a permission dialog is in front of it. */
  private boolean resumed;
  private final Map<Activity, Named> given = new WeakHashMap<>();
  /** Named before there was any activity. */
  private Named orphan;

  private boolean changing;
  /** When the changed screen was first seen. Null until then. */
  private Moment since;
  private final Runnable giveUpWaiting = () -> safely(() -> settle());

  ScreenNames(boolean automatic, Handler main, Listener listener) {
    this.automatic = automatic;
    this.main = main;
    this.listener = listener;
  }

  /** "HomeActivity" is "Home". */
  static String of(Class<?> type, String suffix) {
    String name = type.getName();
    name = name.substring(Math.max(name.lastIndexOf('.'), name.lastIndexOf('$')) + 1);
    return name.length() > suffix.length() && name.endsWith(suffix) ? name.substring(0, name.length() - suffix.length()) : name;
  }

  boolean isChanging() {
    return changing;
  }

  /** This activity is the one in front from now on. */
  void onTop(Activity activity) {
    if (top != activity) resumed = false;
    top = activity;
    if (orphan != null) {
      given.put(activity, orphan);
      orphan = null;
    }
  }

  void onResumed() {
    resumed = true;
    check();
  }

  void onPaused(Activity activity) {
    if (top == activity) resumed = false;
  }

  void onGone(Activity activity) {
    if (top == activity) top = null;
  }

  /** Something happened that can have changed the screen. The name is looked up when it has been drawn. */
  void check() {
    // When an activity pauses, so do its fragments. That doesn't make it another screen.
    if (top == null || (!resumed && !changing)) return;
    if (!changing) {
      changing = true;
      since = null;
    }
    main.removeCallbacks(giveUpWaiting);
    main.postDelayed(giveUpWaiting, NO_FRAME_MS);
    main.post(() -> safely(this::look));
  }

  /** Called after a frame while {@link #isChanging}. */
  void afterFrame() {
    look();
  }

  /** A name from the app or from its navigation. */
  void give(Activity activity, Named screen) {
    if (activity == null) activity = top;
    if (activity == null) {
      orphan = screen;
      return;
    }
    Named before = given.get(activity);
    if (before != null && before.byHand && !screen.byHand) return;
    given.put(activity, screen);
    if (activity == top) show(Moment.now(), screen);
  }

  /** Decides now, with what is known now. */
  void settle() {
    if (!changing) return;
    Named best = best();
    if (best == null && automatic && top != null) best = new Named(of(top.getClass(), "Activity"), null, false);
    if (best != null) show(since == null ? Moment.now() : since, best);
    else stopWaiting();
  }

  private void look() {
    if (!changing || top == null) return;
    View root = top.getWindow().peekDecorView();
    // Before it has been laid out, nobody knows how much of the window a fragment fills.
    if (root == null || root.getWidth() == 0 || root.isLayoutRequested()) return;
    Named best = best();
    if (since == null) {
      since = Moment.now();
      main.removeCallbacks(giveUpWaiting);
      main.postDelayed(giveUpWaiting, PATIENCE_MS);
    }
    if (best != null) show(since, best);
  }

  /** The best name there is, or null when only the activity's own is left. */
  private Named best() {
    if (top == null) return null;
    Named named = given.get(top);
    if (named != null || !automatic) return named;
    String fragment = Fragments.screenIn(top, resumed);
    return fragment == null ? null : new Named(fragment, null, false);
  }

  private void show(Moment at, Named screen) {
    stopWaiting();
    listener.onScreen(at, screen);
  }

  private void stopWaiting() {
    changing = false;
    since = null;
    main.removeCallbacks(giveUpWaiting);
  }

  private static void safely(Runnable job) {
    try {
      job.run();
    } catch (Throwable t) {
      Log.failed("naming the screen", t);
    }
  }
}
