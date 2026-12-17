package dev.insightflow;

import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Sends what is waiting, one session per upload, and decides from the reply what to do next. Belongs to the worker thread;
 * the network itself is somebody else's business.
 */
final class Uploader {
  static final int MAX_EVENTS = 100;
  static final int MAX_FRAMES = 100;
  /** Together well below the server's limit of 1 MB for an upload. */
  private static final int MAX_EVENT_CHARS = 200 * 1024;
  private static final long MAX_FRAME_BYTES = 600 * 1024;
  private static final long QUOTA_PAUSE_MS = 60 * 60_000;
  private static final long MAX_WAIT_MS = 120_000;

  /** The server's answer. */
  static final class Reply {
    static final Reply NONE = new Reply(0, null);

    /** HTTP status, or 0 when there was no answer. */
    final int status;
    final JSONObject body;

    Reply(int status, JSONObject body) {
      this.status = status;
      this.body = body;
    }

    JSONObject config() {
      return body == null ? null : body.optJSONObject("config");
    }

    /** A hotel's login page also answers 200. Only our server says "ok". */
    private boolean isOurs() {
      return body != null && body.optInt("ok") == 1;
    }

    boolean tryAgain() {
      return status < 200 || (status < 400 && !isOurs()) || status == 429 || status >= 500;
    }
  }

  interface Done {
    void with(Reply reply);
  }

  /** What the uploader needs from the outside. */
  interface Link {
    /** Posts in the background and brings the reply back to this thread. */
    void post(byte[] body, Done done);

    /** Calls {@link #flush} again after this time. */
    void flushLater(long ms);

    /** The app's and the device's part of an upload. */
    JSONObject app();

    JSONObject device();

    Moment now();

    /** The project's settings, which come with every reply. */
    void onConfig(JSONObject config);

    /** The server doesn't know the project: there is nothing to do here until the next launch. */
    void onUnknownProject();
  }

  private final String key;
  private final String timeZone;
  private final EventQueue queue;
  private final FrameStore frames;
  private final Link link;

  private boolean busy;
  private boolean stopped;
  private boolean configFirst;
  private int failures;
  private long pausedUntil;

  Uploader(String key, String timeZone, EventQueue queue, FrameStore frames, Link link) {
    this.key = key;
    this.timeZone = timeZone;
    this.queue = queue;
    this.frames = frames;
    this.link = link;
  }

  /** A request that says nothing about the user, only to learn the project's settings. */
  static byte[] askForConfig(String key, long now) {
    return (Json.of("k", key, "t", now, "e", new JSONArray()) + "\n").getBytes(Disk.UTF8);
  }

  /** The settings on the device are old: ask for the current ones before sending anything else. */
  void refreshConfigFirst() {
    configFirst = true;
  }

  /** How often in a row it has failed. */
  int failures() {
    return failures;
  }

  /** Nothing is sent from here on, not even what is waiting. */
  void stop() {
    stopped = true;
  }

  void flush() {
    Moment now = link.now();
    if (busy || stopped || now.mono < pausedUntil) return;
    List<Event> events = queue.batch(now.wall, MAX_EVENTS, MAX_EVENT_CHARS);
    String session = events.isEmpty() ? frames.oldestSession() : events.get(0).session;
    if (session == null) return;
    if (configFirst) {
      send(askForConfig(key, now.wall), Collections.<Event>emptyList(), Collections.<FrameStore.Frame>emptyList());
      return;
    }
    List<FrameStore.Frame> pictures = frames.batch(session, MAX_FRAMES, MAX_FRAME_BYTES);
    send(body(now, session, events, pictures), events, pictures);
  }

  private void send(byte[] body, final List<Event> events, final List<FrameStore.Frame> pictures) {
    busy = true;
    link.post(body, reply -> {
      busy = false;
      done(reply, events, pictures);
    });
  }

  private void done(Reply reply, List<Event> events, List<FrameStore.Frame> pictures) {
    if (stopped) return; // while this was on its way; what it was about may be gone already
    if (reply.tryAgain()) {
      failures = Math.min(failures + 1, 30);
      long wait = Math.min(MAX_WAIT_MS, 1000L << Math.min(failures, 10));
      pausedUntil = link.now().mono + wait;
      Log.d("upload failed (" + reply.status + "), next try in " + wait / 1000 + " s");
      link.flushLater(wait);
      return;
    }
    failures = 0;
    configFirst = false;
    if (reply.status == 404) {
      link.onUnknownProject();
      return;
    }
    if (reply.status == 413 && !pictures.isEmpty()) {
      frames.remove(pictures); // the events can still make it
    } else {
      queue.remove(events);
      frames.remove(pictures);
    }
    Log.d("sent " + events.size() + " events and " + pictures.size() + " replay frames (" + reply.status + ")");
    if (reply.config() != null) link.onConfig(reply.config());
    if (reply.body != null && reply.body.optInt("quota") == 1) pausedUntil = link.now().mono + QUOTA_PAUSE_MS;
    flush(); // until nothing is left
  }

  private byte[] body(Moment now, String session, List<Event> events, List<FrameStore.Frame> pictures) {
    List<byte[]> frameBytes = new ArrayList<>();
    for (FrameStore.Frame picture : pictures) {
      byte[] bytes = Disk.read(picture.file);
      // One broken frame would make the server reject all of them.
      if (bytes != null && FrameStore.isWhole(bytes)) frameBytes.add(bytes);
    }
    JSONObject head = Json.of("k", key, "t", now.wall, "tz", timeZone, "a", link.app());
    if (events.isEmpty()) {
      Json.put(head, "v", pictures.get(0).visitor);
    } else {
      Event first = events.get(0);
      Json.put(head, "v", first.visitor);
      Json.put(head, "fs", first.firstSeen);
      JSONObject device = link.device();
      Json.put(device, "vn", first.visit);
      Json.put(head, "d", device);
    }
    if (!frameBytes.isEmpty()) Json.put(head, "rs", session);

    // The events are JSON already; putting them in as text saves parsing them all again.
    StringBuilder line = new StringBuilder(head.toString());
    line.setLength(line.length() - 1);
    line.append(",\"e\":[");
    for (int i = 0; i < events.size(); i++) line.append(i == 0 ? "" : ",").append(events.get(i).json);
    line.append("]}\n");

    ByteArrayOutputStream body = new ByteArrayOutputStream();
    byte[] text = line.toString().getBytes(Disk.UTF8);
    body.write(text, 0, text.length);
    for (byte[] frame : frameBytes) body.write(frame, 0, frame.length);
    return body.toByteArray();
  }
}
