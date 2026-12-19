package dev.insightflow;

import android.annotation.SuppressLint;
import android.os.Build;
import android.os.Looper;
import android.os.MessageQueue;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.view.Window;
import android.view.WindowManager;
import android.view.inspector.WindowInspector;
import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * The windows the app has on screen: activities, and the dialogs, sheets and popups above them. Android doesn't say when one
 * opens. So they are counted whenever the main thread has nothing left to do, which is right after a new one was drawn for
 * the first time, and {@link #look} is called when a window won or lost the focus or a finger went up. Main thread only.
 */
final class Windows implements MessageQueue.IdleHandler {
  interface Listener {
    /** A frame is about to be drawn. Called for every one, so this must cost next to nothing. */
    void onDraw(View root);

    /** A window came, went, or changed places with another. */
    void onWindowsChanged();
  }

  /**
   * Apps set callbacks of their own while ours is in place, so this may have to be done again. But some libraries put theirs
   * around ours whenever the activity comes back, and taking turns with them has to end somewhere.
   */
  private static final int MAX_CALLBACKS = 10;

  private static Object manager;
  private static Field views;
  private static boolean hidden;

  private final Listener listener;
  private final Touches touches;
  /** Enough of the windows there were at the last count to tell whether they are still the same. */
  private long counted;
  private boolean counting;
  private boolean idling;

  Windows(Listener listener, Touches touches) {
    this.listener = listener;
    this.touches = touches;
  }

  /** Whether to tell the listener when a window comes or goes without a touch, as a tooltip does. */
  void keepCounting(boolean on) {
    counting = on;
    if (!on || idling) return;
    idling = true;
    Looper.myQueue().addIdleHandler(this);
  }

  /** Called very often, so it only does what a few field reads can tell. */
  @Override
  public boolean queueIdle() {
    try {
      long now = counting ? count() : counted;
      if (now != counted) {
        counted = now;
        listener.onWindowsChanged();
      }
    } catch (Throwable t) {
      Log.failed("counting windows", t);
    }
    idling = counting;
    return counting;
  }

  private static long count() {
    long sum = 0;
    for (View root : all()) if (isOurs(root)) sum = sum * 31 + System.identityHashCode(root);
    return sum;
  }

  /** Starts watching the windows that are new. */
  void look() {
    for (View root : all()) watch(root, null);
  }

  /** @param window the window of this root view, or null if it has yet to be found out */
  void watch(View root, Window window) {
    if (root.getTag(R.id.insightflow_window) == null && isOurs(root)) new Watch(root, window);
  }

  /** The window of a root view that is being watched. Null for a popup, which has none. */
  static Window of(View root) {
    Object watch = root.getTag(R.id.insightflow_window);
    return watch instanceof Watch ? ((Watch) watch).window : null;
  }

  /** What is visible, from back to front, beginning with the given window. Empty when that isn't on screen. */
  static List<View> from(View base) {
    List<View> visible = new ArrayList<>();
    for (View root : all()) {
      boolean shows = isOurs(root) && isVisible(root);
      if (root == base && !shows) return Collections.emptyList();
      if (shows && (root == base || !visible.isEmpty())) visible.add(root);
    }
    return visible;
  }

  private static boolean isVisible(View root) {
    return root.isAttachedToWindow() && root.getWindowVisibility() == View.VISIBLE && root.isShown() && root.getWidth() > 0;
  }

  /** Not a toast or an overlay over other apps, and not a window that another thread draws. */
  private static boolean isOurs(View root) {
    ViewGroup.LayoutParams params = root.getLayoutParams();
    boolean system = params instanceof WindowManager.LayoutParams
        && ((WindowManager.LayoutParams) params).type >= WindowManager.LayoutParams.FIRST_SYSTEM_WINDOW;
    boolean foreign = root.getHandler() != null && root.getHandler().getLooper() != Looper.getMainLooper();
    return !system && !foreign;
  }

  @SuppressWarnings("unchecked")
  @SuppressLint({"PrivateApi", "DiscouragedPrivateApi"})
  static List<View> all() {
    if (Build.VERSION.SDK_INT >= 29) return WindowInspector.getGlobalWindowViews();
    // Before Android 10 there is no public list. This one is open to apps on all the versions it is used on.
    if (hidden) return Collections.emptyList();
    try {
      if (views == null) {
        Class<?> type = Class.forName("android.view.WindowManagerGlobal");
        manager = type.getMethod("getInstance").invoke(null);
        Field field = type.getDeclaredField("mViews");
        field.setAccessible(true);
        views = field;
      }
      return new ArrayList<>((List<View>) views.get(manager));
    } catch (Throwable t) {
      Log.failed("finding windows", t);
      hidden = true; // asking again would cost time whenever the main thread comes to rest
      return Collections.emptyList();
    }
  }

  /**
   * The window behind a dialog's root view. There is no public way to ask, so this uses a field that Android keeps open to
   * apps. Without it, dialogs would be drawn instead of copied, and taps in them would go unnoticed.
   */
  private static Window find(View root) {
    try {
      for (Class<?> type = root.getClass(); type != null; type = type.getSuperclass()) {
        String name = type.getName();
        if (!name.startsWith("com.android.internal.policy") || !name.endsWith("DecorView")) continue;
        // Until Android 6 the view was an inner class of the window.
        Field field = type.getDeclaredField(Build.VERSION.SDK_INT >= 24 ? "mWindow" : "this$0");
        field.setAccessible(true);
        return (Window) field.get(root);
      }
    } catch (Throwable t) {
      Log.failed("finding the window of a dialog", t);
    }
    return null;
  }

  /** Listens to one window. */
  private final class Watch
      implements View.OnAttachStateChangeListener, ViewTreeObserver.OnDrawListener, ViewTreeObserver.OnWindowFocusChangeListener {
    private final View root;
    final Window window;
    private int callbacks;

    Watch(View root, Window known) {
      this.root = root;
      window = known != null ? known : find(root);
      root.setTag(R.id.insightflow_window, this);
      root.addOnAttachStateChangeListener(this);
      // Older versions of Android forget listeners that were added before the view was attached.
      if (root.isAttachedToWindow()) listen();
    }

    private void listen() {
      ViewTreeObserver observer = root.getViewTreeObserver();
      observer.addOnDrawListener(this);
      observer.addOnWindowFocusChangeListener(this);
      hearTouches();
      listener.onWindowsChanged();
    }

    private void hearTouches() {
      if (window != null && callbacks < MAX_CALLBACKS && TouchCallback.install(window, touches)) callbacks++;
    }

    @Override
    public void onViewAttachedToWindow(View view) {
      try {
        listen();
      } catch (Throwable t) {
        Log.failed("watching a window", t);
      }
    }

    @Override
    public void onViewDetachedFromWindow(View view) {
      listener.onWindowsChanged();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
      listener.onWindowsChanged();
    }

    @Override
    public void onDraw() {
      hearTouches();
      listener.onDraw(root);
    }
  }
}
