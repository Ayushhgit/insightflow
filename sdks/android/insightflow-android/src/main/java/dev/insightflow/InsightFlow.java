package dev.insightflow;

import android.app.Application;
import android.content.Context;
import android.content.ContextWrapper;
import android.os.Build;
import android.os.UserManager;
import android.view.View;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.navigation.NavController;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.json.JSONObject;

/**
 * InsightFlow: who uses your app, on which device, for how long, and what they do in it.
 *
 * <p>With {@code dev.insightflow.PROJECT_ID} and {@code dev.insightflow.API_HOST} in the manifest, the SDK starts by itself
 * and records screens, taps, errors and time without any code. Everything here can be called from any thread and at any
 * time, also before {@link #start}. Nothing here ever throws or blocks.
 */
public final class InsightFlow {
  /** Something the app asked for. */
  private interface Call {
    void on(Engine engine);
  }

  private static final int MAX_EARLY = 100;
  private static final int MAX_NAME = 200;

  private static final Object LOCK = new Object();
  private static volatile Engine engine;
  /** Calls that came before start(). Null when there will be no start in this process. */
  private static List<Call> early = new ArrayList<>();

  private InsightFlow() {}

  // ------------------------------------------------------------------ starting

  /** Starts the SDK with everything on. Not needed when the project is in the manifest. */
  public static void start(@NonNull Context context, @NonNull String projectId, @NonNull String apiHost) {
    start(context, projectId, apiHost, new InsightFlowOptions());
  }

  /**
   * Starts the SDK. The best place is {@link Application#onCreate}. A second call does nothing.
   *
   * @param projectId the key shown in the dashboard under Settings → App, such as {@code if_…}
   * @param apiHost address of your InsightFlow server, such as {@code https://insights.example.com}
   */
  public static void start(@NonNull Context context, @NonNull String projectId, @NonNull String apiHost,
      @NonNull InsightFlowOptions options) {
    safely("start", () -> {
      InsightFlowOptions own = options.copy(); // what the app changes later has no effect
      if (own.debug) Log.debug = true;
      String key = projectId == null ? "" : projectId.trim();
      String host = host(apiHost);
      if (key.isEmpty() || host == null) {
        Log.setup("Not started: " + (key.isEmpty() ? "the project id is missing." : "\"" + apiHost + "\" is not a server address."));
        return;
      }
      synchronized (LOCK) {
        begin(context, key, host, own);
      }
    });
  }

  private static void begin(Context context, String key, String host, InsightFlowOptions options) {
    if (engine != null || early == null) {
      Log.d("already started");
      return;
    }
    if (!options.allProcesses && !Processes.isMain(context)) {
      early = null;
      return;
    }
    if (isLocked(context)) return;
    Engine started = new Engine(application(context), key, host, options);
    started.start();
    for (Call call : early) call.on(started);
    early = null;
    engine = started;
  }

  /** Right after the phone was switched on, before its owner has unlocked it, nobody uses the app and its files are closed. */
  private static boolean isLocked(Context context) {
    if (Build.VERSION.SDK_INT < 24) return false;
    UserManager users = (UserManager) context.getSystemService(Context.USER_SERVICE);
    return users != null && !users.isUserUnlocked();
  }

  private static Application application(Context context) {
    Context app = context.getApplicationContext();
    if (app == null) app = context; // an Application that is still being set up
    while (!(app instanceof Application)) app = ((ContextWrapper) app).getBaseContext();
    return (Application) app;
  }

  /** "https://host" without anything after it, or null. */
  private static String host(String address) {
    String host = address == null ? "" : address.trim();
    while (host.endsWith("/")) host = host.substring(0, host.length() - 1);
    if (host.isEmpty()) return null;
    if (!host.contains("://")) host = "https://" + host;
    return host.startsWith("http://") || host.startsWith("https://") ? host : null;
  }

  // ------------------------------------------------------------------ what the app can report

  /** Reports a screen by name. From then on, the current activity's screens are no longer named automatically. */
  public static void screen(@NonNull String name) {
    screen(name, null);
  }

  /**
   * Reports a screen by name.
   *
   * @param props more about the screen. The same name with other properties counts as another screen.
   */
  public static void screen(@NonNull String name, @Nullable Map<String, ?> props) {
    safely("screen", () -> {
      String screen = name(name);
      JSONObject copy = Json.from(props);
      if (screen != null) tell(engine -> engine.screen(screen, copy));
    });
  }

  /** Reports an event of your own. */
  public static void track(@NonNull String event) {
    track(event, null);
  }

  /** Reports an event of your own, with numbers, texts, lists or maps that describe it. */
  public static void track(@NonNull String event, @Nullable Map<String, ?> props) {
    safely("track", () -> {
      String name = name(event);
      if (name == null || name.startsWith("$")) {
        Log.d("track() needs a name that doesn't begin with $: " + event);
        return;
      }
      Moment at = Moment.now();
      JSONObject copy = Json.from(props);
      tell(engine -> engine.track(at, name, copy));
    });
  }

  /** Says who is using the app, with an id of your own. Call it when somebody signs in. */
  public static void identify(@NonNull String userId) {
    identify(userId, null);
  }

  /** Says who is using the app, and more about them, such as their plan. */
  public static void identify(@NonNull String userId, @Nullable Map<String, ?> traits) {
    safely("identify", () -> {
      String user = name(userId);
      Moment at = Moment.now();
      JSONObject copy = Json.from(traits);
      if (user != null) tell(engine -> engine.identify(at, user, copy));
    });
  }

  /** Call it when somebody signs out: from then on it is another visitor, in a session of their own. */
  public static void reset() {
    safely("reset", () -> {
      Moment at = Moment.now();
      tell(engine -> engine.reset(at));
    });
  }

  /** Reports an error the app has dealt with. Uncaught ones are reported without this. */
  public static void captureError(@NonNull Throwable error) {
    captureError(error, null);
  }

  /** Reports an error the app has dealt with, and more about it. */
  public static void captureError(@NonNull Throwable error, @Nullable Map<String, ?> props) {
    safely("captureError", () -> {
      Moment at = Moment.now();
      JSONObject report = ErrorReport.of(error, false, Json.from(props));
      tell(engine -> engine.captureError(at, report));
    });
  }

  /**
   * Names screens after the destinations of the Navigation component, with fragments and with Compose. Call it once for each
   * NavController, where you create it. Calling it again does nothing.
   */
  public static void trackNavigation(@NonNull NavController navController) {
    safely("trackNavigation", () -> {
      WeakReference<NavController> controller = new WeakReference<>(navController); // it may have to wait for start()
      tell(engine -> engine.onMain(() -> NavigationScreens.follow(controller.get(), engine)));
    });
  }

  // ------------------------------------------------------------------ privacy

  /**
   * Records the user's answer, which is remembered. With {@code false}, recording stops and everything that is stored on the
   * device about the user is deleted.
   */
  public static void setConsent(boolean granted) {
    safely("setConsent", () -> tell(engine -> engine.setConsent(granted)));
  }

  /**
   * Covers a view in pictures, and reports taps in it without saying what was written there. In a layout,
   * {@code android:tag="if-mask"} does the same; in Compose, a {@code testTag} that begins with {@code if-mask}.
   */
  public static void mask(@NonNull View view) {
    safely("mask", () -> Privacy.mask(view));
  }

  /** Like {@link #mask}, and nothing inside the view is ever looked at. In layouts and in Compose: {@code if-block}. */
  public static void block(@NonNull View view) {
    safely("block", () -> Privacy.block(view));
  }

  /** Sends what is waiting now, instead of within the next 15 seconds. */
  public static void flush() {
    safely("flush", () -> tell(Engine::flush));
  }

  // ------------------------------------------------------------------

  /** A name as it is sent. Null when there is nothing in it. */
  private static String name(String raw) {
    String name = raw == null ? "" : raw.trim();
    return name.isEmpty() ? null : Redact.cut(name, MAX_NAME);
  }

  private static void tell(Call call) {
    if (engine == null) {
      synchronized (LOCK) {
        if (engine == null) {
          if (early != null && early.size() < MAX_EARLY) early.add(call);
          return;
        }
      }
    }
    call.on(engine);
  }

  private static void safely(String what, Runnable job) {
    try {
      job.run();
    } catch (Throwable t) {
      Log.failed(what + "()", t);
    }
  }
}
