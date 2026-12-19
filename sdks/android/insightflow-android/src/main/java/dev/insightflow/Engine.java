package dev.insightflow;

import android.app.Activity;
import android.app.Application;
import android.content.res.Resources;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import dev.insightflow.Gate.Phase;
import java.io.File;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;
import org.json.JSONObject;

/**
 * Ties the parts together and decides whether anything may be recorded at all. What happens in the app comes in on the main
 * thread or whichever thread the app calls from; all the work is done on the worker thread.
 */
final class Engine implements Camera.Result, Uploader.Link, Tracker.Out {
  private static final long CONFIG_MAX_AGE_MS = 24 * 60 * 60_000L;
  private static final long BEAT_MS = 15_000;
  /** How long events wait for the screen they belong to: after the start of the process, while the app opens, in the app. */
  private static final long NO_ACTIVITY_MS = 5000;
  private static final long NO_OPENING_MS = 12_000;
  private static final long NO_SCREEN_MS = 2000;
  /** How long events from the background wait for others before they are sent. */
  private static final long GATHER_MS = 3000;
  private static final long GPU_AFTER_MS = 3000;
  /** How long a crash may wait until everything is on the disk, and then for an upload that is on its way. */
  private static final long CRASH_WAIT_MS = 2000;
  private static final long LAST_UPLOAD_MS = 1000;
  /** A caught error in a loop would push everything else out of the queue. */
  private static final int MAX_SAME_ERROR = 5;
  private static final int MAX_DIFFERENT_ERRORS = 50;
  private static final int MAX_BACKGROUND_TRIES = 3;

  final InsightFlowOptions options;
  private final Application app;
  private final String appId;
  private final String key;
  private final Http http;
  private final Handler main = new Handler(Looper.getMainLooper());
  private final Worker worker = new Worker();
  private final ActivityWatcher watcher;
  private final Gate gate = new Gate(this::checkRecording);
  private final Moment launched = Moment.now();

  /** What may be recorded. Replaced, never changed, so every thread can read it. */
  private volatile Settings settings;
  /** The settings to take pictures with, or null while this session isn't recorded. */
  private volatile Settings recorded;

  // From here on everything belongs to the worker thread.
  private final Map<String, Integer> errors = new HashMap<>();
  private final Painter painter = new Painter();
  private File folder;
  private State state;
  private Tracker tracker;
  private EventQueue queue;
  private FrameStore frames;
  private Recording replay;
  private Uploader uploader;
  private JSONObject appInfo;
  private JSONObject device;
  private String deviceSession;
  private String savedSession;
  private String recordedSession;
  private int width;
  private int height;
  private boolean inFront;
  private boolean justLaunched;
  private boolean gathering;
  /** Timers can't be cancelled; one that finds another number here is out of date. */
  private int beat;
  private int expectation;

  Engine(Application app, String key, String host, InsightFlowOptions options) {
    this.app = app;
    this.key = key;
    this.options = options;
    appId = app.getPackageName();
    http = new Http(host);
    settings = new Settings(options, null);
    watcher = new ActivityWatcher(this, main, worker);
  }

  void start() {
    if (options.captureErrors) CrashHandler.install(this);
    worker.post(this::load);
    app.registerActivityLifecycleCallbacks(watcher);
    main.post(() -> safely(watcher::catchUp));
  }

  // ------------------------------------------------------------------ whether to record at all

  private void load() {
    boolean isMain = Processes.isMain(app);
    File root = app.getNoBackupFilesDir(); // not backed up: a restored backup would make two devices one visitor
    folder = new File(root, "insightflow");
    state = new State(new File(folder, "state"));
    if (!isMain) {
      State shared = state;
      folder = new File(root, "insightflow-" + Processes.name().replaceAll("[^A-Za-z0-9.]", "-"));
      state = new State(new File(folder, "state"));
      state.adopt(shared);
    }
    prepare();
  }

  private void prepare() {
    settings = new Settings(options, state.config);
    // Nothing is sent before the user agrees, so nobody would notice that the project has stopped asking for it.
    boolean outdated = needsConsent() && isConfigOld();
    if (Boolean.FALSE.equals(state.consent)) {
      enter(Phase.OFF);
    } else if (options.requireConsent && needsConsent()) {
      awaitConsent();
    } else if (state.config == null || outdated) {
      enter(Phase.STARTING);
      http.post(Uploader.askForConfig(key, System.currentTimeMillis()), reply -> worker.post(() -> onFirstConfig(reply)));
    } else {
      begin();
    }
  }

  private boolean needsConsent() {
    return settings.requireConsent && !Boolean.TRUE.equals(state.consent);
  }

  private boolean isConfigOld() {
    return System.currentTimeMillis() - state.configAt > CONFIG_MAX_AGE_MS;
  }

  /** Nothing about the user stays on the device until they have agreed, not even from a time when nobody asked them. */
  private void awaitConsent() {
    erase();
    if (state.config != null) state.save(); // so that the next launch knows the settings from its first moment
    enter(Phase.WAITING);
  }

  private void onFirstConfig(Uploader.Reply reply) {
    if (gate.isOpen() && reply.config() != null) onConfig(reply.config()); // a crash couldn't wait for them
    if (gate.phase() != Phase.STARTING) return;
    if (reply.status == 404) {
      onUnknownProject();
      return;
    }
    if (reply.config() != null) {
      state.config = reply.config();
      state.configAt = System.currentTimeMillis();
    }
    begin(); // with the defaults if the server didn't answer; the settings come with the first upload then
  }

  private void begin() {
    settings = new Settings(options, state.config);
    if (needsConsent()) {
      awaitConsent();
      return;
    }
    long now = System.currentTimeMillis();
    Identity identity = new Identity(state, now);
    state.save();
    queue = new EventQueue(new File(folder, "queue"));
    queue.load(now);
    List<String> reports = Disk.lines(crashes());
    for (String line : reports) {
      Event crash = Event.parse(line);
      if (crash != null && settings.errors) queue.add(crash);
    }
    Disk.delete(crashes());
    frames = new FrameStore(new File(folder, "frames"));
    frames.load(now);
    if (!isInSample()) {
      enter(Phase.OFF);
      return;
    }
    replay = new Recording(state, frames);
    tracker = new Tracker(appId, identity, this);
    uploader = new Uploader(key, TimeZone.getDefault().getID(), queue, frames, this);
    if (isConfigOld()) uploader.refreshConfigFirst();
    appInfo = DeviceInfo.app(app);
    expect(NO_ACTIVITY_MS);
    enter(Phase.ON);
    if (!reports.isEmpty()) uploader.flush(); // at once, because the app may well crash again in a moment
    worker.postLater(this::askForGpu, GPU_AFTER_MS);
    main.post(() -> safely(watcher::announce));
  }

  /** Whether this install is one of those the project wants to hear from. If not, what is waiting isn't sent either. */
  private boolean isInSample() {
    if (Sampling.unit(state.visitor) < settings.sampleRate) return true;
    Log.d("this install is not part of the sample");
    queue.clear();
    frames.clear();
    return false;
  }

  private File crashes() {
    return new File(folder, "crashes");
  }

  private void enter(Phase next) {
    Log.d("phase " + next);
    gate.enter(next, Moment.now());
    checkRecording();
  }

  /** Nothing is recorded or sent from here on. */
  private void stop() {
    if (uploader != null) uploader.stop();
    beat++;
    expectation++;
    inFront = false;
  }

  /** Removes everything there is about the person from the device. */
  private void erase() {
    if (queue != null) queue.clear();
    state.forget();
    Disk.delete(folder);
  }

  /** Something the app called for. */
  private void asked(Moment at, Gate.Step step) {
    worker.post(() -> gate.submit(true, at, step));
  }

  /** Something that happened in the app. */
  private void happened(Moment at, Gate.Step step) {
    worker.post(() -> gate.submit(false, at, step));
  }

  private static void safely(Runnable job) {
    try {
      job.run();
    } catch (Throwable t) {
      Log.failed("a step", t);
    }
  }

  // ------------------------------------------------------------------ what the app asks for

  void screen(String name, JSONObject props) {
    onMain(() -> watcher.names().give(null, new ScreenNames.Named(name, props, true)));
  }

  /** @param activity the one the destination is shown in; null if it has gone in the meantime */
  void onDestination(Activity activity, String name) {
    if (activity != null) watcher.names().give(activity, new ScreenNames.Named(name, null, false));
  }

  /** The activity in front, or null. */
  Activity activity() {
    return watcher.activity();
  }

  Resources resources() {
    return app.getResources();
  }

  void onMain(Runnable job) {
    if (Looper.myLooper() == Looper.getMainLooper()) safely(job);
    else main.post(() -> safely(job));
  }

  void track(Moment at, String event, JSONObject props) {
    asked(at, when -> tracker.track(when, event, props));
  }

  void identify(Moment at, String user, JSONObject traits) {
    asked(at, when -> tracker.identify(when, user, traits));
  }

  void captureError(Moment at, JSONObject report) {
    asked(at, when -> {
      if (!settings.errors) return;
      String what = report.optString("message") + report.optString("source");
      Integer before = errors.get(what);
      if (before == null ? errors.size() >= MAX_DIFFERENT_ERRORS : before >= MAX_SAME_ERROR) return;
      errors.put(what, before == null ? 1 : before + 1);
      tracker.track(when, "$exception", report);
    });
  }

  void reset(Moment at) {
    asked(at, when -> {
      tracker.reset(when);
      state.save();
    });
  }

  void flush() {
    asked(Moment.now(), when -> {
      tracker.engage(when);
      replay.flush();
      uploader.flush();
    });
  }

  void setConsent(boolean granted) {
    worker.post(() -> {
      boolean refused = Boolean.FALSE.equals(state.consent);
      state.consent = granted;
      if (!granted) {
        stop();
        erase();
        enter(Phase.OFF);
      }
      state.save();
      if (granted && (gate.phase() == Phase.WAITING || (gate.phase() == Phase.OFF && refused))) prepare();
    });
  }

  // ------------------------------------------------------------------ what happens in the app

  /** Address of a screen, as events and pictures name it. */
  String url(String screen) {
    return Redact.screen(appId, screen);
  }

  /** The settings to take pictures with, or null when there should be none. */
  Settings recorded() {
    return recorded;
  }

  void onOpen(Moment at, boolean cold, long startMs, Arrival arrival, int width, int height) {
    happened(at, when -> {
      inFront = true;
      size(width, height);
      tracker.open(when, cold, settings.performance ? startMs : 0, arrival);
      justLaunched = cold;
      expect(NO_SCREEN_MS);
      beatLater(++beat);
    });
  }

  /** Recording begins while the app is in use. Unless its opening was recorded, it begins with what is showing now. */
  void onInUse(Moment at, long startMs, Arrival arrival, ScreenNames.Named screen, int width, int height) {
    happened(at, when -> {
      if (inFront) return;
      onOpen(when, true, startMs, arrival, width, height);
      if (screen != null) onScreen(when, screen, width, height);
    });
  }

  void onScreenExpected() {
    happened(Moment.now(), when -> {
      tracker.expectScreen();
      expect(inFront ? NO_SCREEN_MS : NO_OPENING_MS);
    });
  }

  void onScreen(Moment at, ScreenNames.Named screen, int width, int height) {
    happened(at, when -> {
      size(width, height);
      tracker.screen(when, screen.name, screen.props);
      uploadAfterLaunch();
    });
  }

  void onTap(Moment at, Tap tap, int width, int height) {
    happened(at, when -> {
      if (!inFront) return;
      size(width, height);
      if (recorded != null) replay.tap(when.wall, tap.x, tap.y);
      if (!settings.clicks) return;
      tracker.tap(when, tap, settings.maskText);
      worker.postLater(() -> {
        if (gate.isOpen()) tracker.settleTaps(Moment.now());
      }, RageTaps.WINDOW_MS + 50);
    });
  }

  void onDrag(Moment from, List<int[]> path) {
    happened(from, when -> {
      if (inFront && recorded != null) replay.drag(when.wall, path);
    });
  }

  void onBackground(Moment at) {
    happened(at, when -> {
      if (!inFront) return; // its opening was not to be recorded either
      beat++;
      expectation++;
      tracker.background(when);
      inFront = false;
      replay.flush();
      state.save();
      painter.release();
      uploader.flush();
    });
  }

  /** On the thread that crashed, right before the process ends. */
  void onCrash(Moment at, Throwable error) {
    if (!settings.errors) return;
    JSONObject report = ErrorReport.of(error, true, null);
    if (Looper.myLooper() == Looper.getMainLooper()) safely(() -> watcher.names().settle());
    worker.finish(() -> {
      // The project's settings haven't come yet. If they forbid any of this, the next launch deletes it.
      if (gate.phase() == Phase.STARTING) begin();
      if (!gate.isOpen()) return;
      tracker.lastWords(at, launched);
      replay.flush();
      state.save();
    }, CRASH_WAIT_MS);
    Event crash = gate.isOpen() ? tracker.crash(at, report) : null;
    if (crash != null) Disk.append(crashes(), crash.line());
    // An app that crashes at every start would never get to say so, if what is on its way couldn't arrive. Twice, because
    // that can be the question for the project's settings, and the report only follows the answer.
    long until = SystemClock.uptimeMillis() + LAST_UPLOAD_MS;
    for (int i = 0; i < 2; i++) {
      http.finish(until - SystemClock.uptimeMillis());
      worker.finish(() -> {}, until - SystemClock.uptimeMillis());
    }
  }

  private void size(int width, int height) {
    if (width <= 0 || height <= 0) return;
    this.width = width;
    this.height = height;
    tracker.size(width, height);
  }

  // ------------------------------------------------------------------ timers

  private void beatLater(int mine) {
    worker.postLater(() -> {
      if (mine != beat || !gate.isOpen()) return;
      tracker.engage(Moment.now());
      replay.flush();
      state.save();
      uploader.flush();
      checkRecording();
      beatLater(mine);
    }, BEAT_MS);
  }

  /** Lets events go that wait for a screen, if none has turned up by then. */
  private void expect(long ms) {
    int mine = ++expectation;
    worker.postLater(() -> {
      if (mine != expectation || !gate.isOpen()) return;
      tracker.release(null);
      justLaunched = false;
      uploader.flush();
    }, ms);
  }

  private void uploadAfterLaunch() {
    if (!justLaunched) return;
    justLaunched = false;
    uploader.flush();
  }

  private void askForGpu() {
    if (!gate.isOpen()) return;
    if (state.gpu != null && Build.FINGERPRINT.equals(state.gpu.optString("build"))) return;
    JSONObject gpu = Gpu.read();
    if (gpu == null) gpu = new JSONObject();
    Json.put(gpu, "build", Build.FINGERPRINT); // an update of the system can bring another driver
    state.gpu = gpu;
    state.save();
  }

  // ------------------------------------------------------------------ pictures

  /** Starts or stops taking pictures, as the session, the settings and the space that is left say. */
  private void checkRecording() {
    boolean on = gate.isOpen() && settings.replay && state.session != null && !replay.full()
        && Sampling.unit(state.session + ":replay") < settings.replayRate;
    Settings now = on ? settings : null;
    if (on && recorded == null) replay.restart();
    if (now != recorded) {
      recorded = now;
      main.post(() -> safely(watcher::updateRecorder));
    }
    if (on && !state.session.equals(recordedSession)) {
      recordedSession = state.session;
      main.post(() -> safely(() -> watcher.recorder().onScreen())); // every session needs a first picture
    }
  }

  @Override
  public void onTaken(Shot shot) {
    // A picture from before the session began shows what another user was doing.
    boolean counts = gate.isOpen() && recorded != null && shot.at.wall >= state.sessionStart;
    String image = counts ? painter.paint(shot, !replay.shows(shot.url, shot.width, shot.height)) : null;
    if (image != null) replay.picture(shot.at.wall, shot.url, shot.width, shot.height, image);
    main.post(() -> watcher.recorder().onDeveloped(image != null));
    checkRecording();
  }

  // ------------------------------------------------------------------ events and uploads

  @Override
  public void add(Event event) {
    queue.add(event);
    if (!event.session.equals(savedSession)) {
      savedSession = event.session;
      state.save(); // a session that isn't on the disk would be split by a restart
    }
    if (queue.size() >= Uploader.MAX_EVENTS) uploader.flush();
    else if (!inFront) flushSoon();
  }

  /** In the background there is no heartbeat, and the process can end any time. */
  private void flushSoon() {
    if (gathering) return;
    gathering = true;
    worker.postLater(() -> {
      gathering = false;
      if (gate.isOpen()) uploader.flush();
    }, GATHER_MS);
  }

  @Override
  public void post(byte[] body, Uploader.Done done) {
    http.post(body, reply -> worker.post(() -> done.with(reply)));
  }

  @Override
  public void flushLater(long ms) {
    // In the background the process can stop at any moment. What is left goes out at the next launch.
    if (!inFront && uploader.failures() > MAX_BACKGROUND_TRIES) return;
    worker.postLater(() -> uploader.flush(), ms);
  }

  @Override
  public JSONObject app() {
    return appInfo;
  }

  /** Battery, network and the like are those at the beginning of a session: the server keeps the first value it sees. */
  @Override
  public JSONObject device() {
    if (device == null || !state.session.equals(deviceSession)) {
      device = DeviceInfo.device(app);
      deviceSession = state.session;
    }
    JSONObject copy = Json.parse(device.toString());
    if (width > 0) Json.put(copy, "vp", width + "x" + height);
    if (state.gpu != null) {
      Json.put(copy, "gpu", state.gpu.opt("gpu"));
      Json.put(copy, "gv", state.gpu.opt("gv"));
    }
    return copy;
  }

  @Override
  public Moment now() {
    return Moment.now();
  }

  @Override
  public void onConfig(JSONObject config) {
    boolean same = state.config != null && config.toString().equals(state.config.toString());
    state.config = config;
    state.configAt = System.currentTimeMillis();
    if (!same) {
      settings = new Settings(options, config);
      if (needsConsent()) {
        stop();
        awaitConsent();
        return;
      }
      if (!isInSample()) {
        stop();
        enter(Phase.OFF);
      }
      checkRecording();
    }
    state.save();
  }

  @Override
  public void onUnknownProject() {
    Log.setup("The server does not know this project id. Nothing is recorded until the next launch.");
    stop();
    enter(Phase.OFF);
  }
}
