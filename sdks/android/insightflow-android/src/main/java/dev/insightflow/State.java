package dev.insightflow;

import java.io.File;
import org.json.JSONObject;

/** What the SDK remembers from one launch to the next. Belongs to the worker thread. */
final class State {
  /** Frames made after the last save, if the process died, stay below this; a repeated number would be dropped. */
  private static final int FRAME_GAP = 100;

  private final File file;

  /** The user's answer, or null as long as nobody asked. */
  Boolean consent;

  String visitor;
  long firstSeen;
  String user;
  /** Sessions so far, including the current one. */
  int visits;

  String session;
  long sessionStart;
  long lastActive;
  /** Number of the next replay frame of this session, and the bytes recorded in it so far. */
  int nextFrame;
  long replayBytes;

  /** The project's settings as the server last sent them, and when that was. */
  JSONObject config;
  long configAt;

  /** Name and maker of the graphics chip; asked for once, because it takes a moment. */
  JSONObject gpu;

  State(File file) {
    this.file = file;
    JSONObject saved = Json.parse(Disk.text(file));
    if (saved == null) return;
    consent = saved.has("consent") ? (Boolean) saved.optBoolean("consent") : null;
    visitor = text(saved, "visitor");
    firstSeen = saved.optLong("firstSeen");
    user = text(saved, "user");
    visits = saved.optInt("visits");
    session = text(saved, "session");
    sessionStart = saved.optLong("sessionStart");
    lastActive = saved.optLong("lastActive");
    nextFrame = saved.optInt("nextFrame") + FRAME_GAP;
    replayBytes = saved.optLong("replayBytes");
    config = saved.optJSONObject("config");
    configAt = saved.optLong("configAt");
    gpu = saved.optJSONObject("gpu");
  }

  /**
   * For a further process of the app, which keeps its own visits in its own file: the user's answer, the settings and the
   * user are those of the main process.
   */
  void adopt(State main) {
    consent = main.consent;
    if (main.config != null) {
      config = main.config;
      configAt = main.configAt;
    }
    if (main.visitor == null) return;
    if (!main.visitor.equals(visitor)) {
      forget();
      visitor = main.visitor;
      firstSeen = main.firstSeen;
      visits = main.visits;
    }
    user = main.user;
  }

  void save() {
    Disk.write(file, Json.of(
        "consent", consent,
        "visitor", visitor, "firstSeen", firstSeen, "user", user, "visits", visits,
        "session", session, "sessionStart", sessionStart, "lastActive", lastActive,
        "nextFrame", nextFrame, "replayBytes", replayBytes,
        "config", config, "configAt", configAt,
        "gpu", gpu).toString().getBytes(Disk.UTF8), true);
  }

  /** Forgets everything about the person. Only the answer to the consent question stays. */
  void forget() {
    visitor = null;
    firstSeen = 0;
    user = null;
    visits = 0;
    session = null;
    sessionStart = 0;
    lastActive = 0;
    nextFrame = 0;
    replayBytes = 0;
  }

  private static String text(JSONObject saved, String key) {
    String value = saved.optString(key);
    return value.isEmpty() ? null : value;
  }
}
