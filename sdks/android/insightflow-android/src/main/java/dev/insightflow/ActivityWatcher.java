package dev.insightflow;

import android.app.Activity;
import android.app.Application;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.view.View;
import java.lang.ref.WeakReference;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.WeakHashMap;

/**
 * Watches the app from the outside: whether it is in front, what opened it, which screen shows, what is touched and when to
 * take a picture. Passes it all on to the engine. Main thread only.
 */
final class ActivityWatcher
    implements Application.ActivityLifecycleCallbacks, Windows.Listener, Touches.Listener, ScreenNames.Listener, Recorder.Scene {
  /** An app that shows nothing for this long after it came to the front is reported without a start time. */
  private static final long NO_FRAME_MS = 10_000;
  /** When an activity is rebuilt, for example because the phone was turned, the new one is there well before this. */
  private static final long REBUILD_MS = 2000;

  private final Engine engine;
  private final Handler main;
  private final Startup startup = new Startup();
  private final ScreenNames names;
  private final Windows windows;
  private final Recorder recorder;

  /** The activities there are, with the intent each of them had when we last looked. */
  private final Map<Activity, WeakReference<Intent>> known = new WeakHashMap<>();
  /** Those the user can see at least a part of. */
  private final Set<Activity> visible = Collections.newSetFromMap(new IdentityHashMap<Activity, Boolean>());
  private WeakReference<Activity> top = new WeakReference<>(null);

  /** The app is in front. Since when, what opened it, and whether the engine knows already. */
  private boolean front;
  private Moment frontSince;
  private Arrival arrival;
  private boolean announced;
  /** It is the first time since the process began. */
  private boolean coldStart = true;
  private long startMs;

  private WeakReference<Activity> shownIn = new WeakReference<>(null);
  private ScreenNames.Named shown;
  private int width;
  private int height;
  private boolean frameHooked;

  private final Runnable afterFrame = () -> {
    frameHooked = false;
    safely("after a frame", this::afterFrame);
  };
  private final Runnable opened = () -> safely("opening", () -> opened(0));
  private final Runnable notRebuilt = () -> safely("leaving", this::leaveIfNothingShows);

  ActivityWatcher(Engine engine, Handler main, Worker worker) {
    this.engine = engine;
    this.main = main;
    names = new ScreenNames(engine.options.captureScreens, main, this);
    windows = new Windows(this, new Touches(this));
    recorder = new Recorder(this, main, new Camera(main, worker, engine));
    startup.begin(main, worker);
  }

  private static void safely(String what, Runnable job) {
    try {
      job.run();
    } catch (Throwable t) {
      Log.failed(what, t);
    }
  }

  // ------------------------------------------------------------------ the engine asks

  Recorder recorder() {
    return recorder;
  }

  ScreenNames names() {
    return names;
  }

  @Override
  public Activity activity() {
    return top.get();
  }

  /** start() came late: the app is already in use, so the callbacks that should have told us are missed. */
  void catchUp() {
    if (front) return;
    Activity showing = null;
    for (View root : Windows.all()) {
      Activity activity = activityIn(root);
      if (activity == null || root.getVisibility() != View.VISIBLE) continue; // a stopped activity hides its window
      meet(activity);
      visible.add(activity);
      windows.watch(root, activity.getWindow());
      showing = activity; // the last one is on top
    }
    if (showing == null) return;
    onTop(showing);
    arrival = Arrival.of(showing, false);
    front = true;
    windows.keepCounting(true);
    frontSince = Moment.now();
    engine.onScreenExpected();
    opened(0);
    names.onResumed();
    updateRecorder();
  }

  /** The root view of a window doesn't know the activity, but the views in it do. */
  private static Activity activityIn(View root) {
    View content = root.findViewById(android.R.id.content);
    Activity activity = Activities.of((content == null ? root : content).getContext());
    return activity != null && activity.getWindow().peekDecorView() == root ? activity : null;
  }

  /** Recording has just begun. Until now, what was passed on may have been dropped. */
  void announce() {
    if (front && announced) engine.onInUse(Moment.now(), startMs, arrival, shown, width, height);
  }

  // ------------------------------------------------------------------ activities

  @Override
  public void onActivityCreated(Activity activity, Bundle saved) {
    safely("onActivityCreated", () -> {
      meet(activity);
      // With a saved state, the system brings back what it had removed. Then the intent is an old one.
      if (!front && arrival == null) arrival = saved != null ? Arrival.NONE : Arrival.of(activity, false);
      onTop(activity);
      engine.onScreenExpected();
    });
  }

  @Override
  public void onActivityStarted(Activity activity) {
    safely("onActivityStarted", () -> {
      if (meet(activity) && !front && arrival == null) arrival = Arrival.of(activity, false);
      visible.add(activity);
      main.removeCallbacks(notRebuilt);
      if (front) return;
      front = true;
      windows.keepCounting(true);
      frontSince = Moment.now();
      engine.onScreenExpected(); // what the app reports from here on belongs after the opening
      // A new intent is delivered only after this, but before the next message. The first time, a frame comes first.
      main.postDelayed(opened, coldStart ? NO_FRAME_MS : 0);
      updateRecorder();
    });
  }

  @Override
  public void onActivityResumed(Activity activity) {
    safely("onActivityResumed", () -> {
      meet(activity);
      onTop(activity);
      windows.watch(activity.getWindow().getDecorView(), activity.getWindow());
      names.onResumed();
    });
  }

  @Override
  public void onActivityPaused(Activity activity) {
    names.onPaused(activity);
  }

  @Override
  public void onActivityStopped(Activity activity) {
    safely("onActivityStopped", () -> {
      known.put(activity, new WeakReference<>(activity.getIntent()));
      visible.remove(activity);
      if (activity.isChangingConfigurations()) main.postDelayed(notRebuilt, REBUILD_MS);
      else leaveIfNothingShows();
    });
  }

  @Override
  public void onActivitySaveInstanceState(Activity activity, Bundle out) {}

  @Override
  public void onActivityDestroyed(Activity activity) {
    visible.remove(activity);
    names.onGone(activity);
  }

  /** Does what has to be done once for every activity. Returns false for one that is known. */
  private boolean meet(Activity activity) {
    startup.onActivity();
    if (known.containsKey(activity)) return false;
    known.put(activity, new WeakReference<>(activity.getIntent()));
    Fragments.watch(activity, names::check);
    return true;
  }

  private void onTop(Activity activity) {
    if (top.get() != activity) top = new WeakReference<>(activity);
    names.onTop(activity);
  }

  /** The app is in front and, if this is the first time, has shown something. */
  private void opened(long afterMs) {
    if (!front || announced) return;
    announced = true;
    main.removeCallbacks(opened);
    if (coldStart) startMs = afterMs;
    if (arrival == null) arrival = broughtBackBy(top.get());
    measure();
    engine.onOpen(frontSince, coldStart, coldStart ? startMs : 0, arrival, width, height);
    coldStart = false;
  }

  /** Why an activity that was there before is in front again. Unless it has a new intent, the user simply came back. */
  private Arrival broughtBackBy(Activity activity) {
    WeakReference<Intent> before = activity == null ? null : known.get(activity);
    return before == null || before.get() == activity.getIntent() ? Arrival.NONE : Arrival.of(activity, true);
  }

  private void leaveIfNothingShows() {
    if (!front || !visible.isEmpty()) return;
    opened(0); // in case it was too short for a frame
    names.settle();
    front = false;
    windows.keepCounting(false);
    announced = false;
    arrival = null;
    updateRecorder();
    engine.onBackground(Moment.now());
  }

  // ------------------------------------------------------------------ windows and frames

  @Override
  public void onDraw(View root) {
    recorder.onDraw();
    if (frameHooked || !(names.isChanging() || recorder.needsFrame() || (front && !announced))) return;
    frameHooked = true;
    main.postAtFrontOfQueue(afterFrame); // runs when this frame has been drawn
  }

  private void afterFrame() {
    opened(startup.elapsed());
    if (names.isChanging()) names.afterFrame();
    if (recorder.needsFrame()) recorder.afterFrame();
  }

  @Override
  public void onWindowsChanged() {
    main.post(() -> safely("looking for windows", () -> {
      windows.look();
      recorder.onDraw(); // a window that closes isn't drawn any more, but the picture has changed
    }));
  }

  void updateRecorder() {
    Settings settings = front ? engine.recorded() : null;
    if (settings != null) recorder.start(settings);
    else recorder.stop();
  }

  // ------------------------------------------------------------------ screens

  @Override
  public void onScreen(Moment at, ScreenNames.Named screen) {
    Activity activity = top.get();
    boolean resized = measure();
    boolean same = shown != null && shown.name.equals(screen.name) && shownIn.get() == activity && !resized;
    shown = screen;
    shownIn = new WeakReference<>(activity);
    engine.onScreen(at, screen, width, height);
    if (!same) recorder.onScreen();
  }

  @Override
  public String url() {
    return shown == null ? null : engine.url(shown.name);
  }

  @Override
  public boolean isChanging() {
    return names.isChanging();
  }

  /** Reads the size of the window. Returns true when it isn't what it was. */
  private boolean measure() {
    View base = base();
    if (base == null || base.getWidth() == 0) return false;
    float density = base.getResources().getDisplayMetrics().density;
    int nowWidth = Math.round(base.getWidth() / density);
    int nowHeight = Math.round(base.getHeight() / density);
    boolean changed = nowWidth != width || nowHeight != height;
    width = nowWidth;
    height = nowHeight;
    return changed;
  }

  // ------------------------------------------------------------------ touches

  @Override
  public View base() {
    Activity activity = top.get();
    return activity == null ? null : activity.getWindow().peekDecorView();
  }

  @Override
  public void onFinger(boolean down) {
    recorder.onFinger(down);
    if (!down) onWindowsChanged(); // the touch may have opened something
  }

  @Override
  public void onTap(Moment at, Tap tap) {
    names.settle(); // so that the tap belongs to the screen the user saw
    measure();
    engine.onTap(at, tap, width, height);
    recorder.onTap();
    names.check(); // showing and hiding fragments isn't announced
  }

  @Override
  public void onDrag(Moment from, List<int[]> path) {
    engine.onDrag(from, path);
    recorder.onDrag();
  }
}
