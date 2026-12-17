package dev.insightflow;

import java.io.IOException;
import java.util.List;
import org.json.JSONObject;

/**
 * Writes pictures and touches down in the replay format (docs/replay-format.md): a page that holds nothing but an image, and
 * then changes of that image. Belongs to the worker thread.
 */
final class Recording {
  static final long MAX_SESSION_BYTES = 8 * 1024 * 1024;
  private static final int IMAGE_ID = 5;

  private final State state;
  private final FrameStore store;

  /** Events that aren't in a frame yet, and the session they belong to. */
  private final StringBuilder events = new StringBuilder();
  private String session;
  /** Screen and size of the last snapshot. Null as long as this process has not made one in this session. */
  private String page;

  Recording(State state, FrameStore store) {
    this.state = state;
    this.store = store;
  }

  boolean full() {
    return state.replayBytes >= MAX_SESSION_BYTES || store.full();
  }

  /** The next picture begins with a full snapshot again, because something was not recorded in between. */
  void restart() {
    page = null;
  }

  /** Whether the replay is already at this screen. If not, it needs a picture even if that looks like the last one. */
  boolean shows(String url, int width, int height) {
    sameSession();
    return page(url, width, height).equals(page);
  }

  private static String page(String url, int width, int height) {
    return url + " " + width + "x" + height;
  }

  void picture(long time, String url, int width, int height, String image) {
    if (shows(url, width, height)) {
      add(time, 3, "{\"r\":[],\"a\":[],\"t\":[],\"at\":[{\"id\":" + IMAGE_ID + ",\"k\":\"src\",\"v\":\"" + image + "\"}]}");
    } else {
      add(time, 1, "{\"v\":1,\"href\":" + JSONObject.quote(url) + ",\"width\":" + width + ",\"height\":" + height + "}");
      add(time, 2, "{\"scroll\":[0,0],\"node\":{\"id\":1,\"t\":9,\"c\":[{\"id\":2,\"t\":1,\"g\":\"html\",\"a\":{},\"c\":["
          + "{\"id\":3,\"t\":1,\"g\":\"head\",\"a\":{},\"c\":[]},"
          + "{\"id\":4,\"t\":1,\"g\":\"body\",\"a\":{\"style\":\"margin:0;background:#000\"},\"c\":["
          + "{\"id\":" + IMAGE_ID + ",\"t\":1,\"g\":\"img\",\"a\":{\"src\":\"" + image + "\",\"style\":\"display:block;width:"
          + width + "px;height:" + height + "px\"},\"c\":[]}]}]}]}}");
      page = page(url, width, height);
    }
    flush();
  }

  void tap(long time, int x, int y) {
    sameSession();
    if (page != null) add(time, 5, "{\"id\":" + IMAGE_ID + ",\"x\":" + x + ",\"y\":" + y + "}");
  }

  /** A finger moving over the screen: x, y and ms after the given time for each point. */
  void drag(long time, List<int[]> points) {
    sameSession();
    if (page == null || points.isEmpty()) return;
    StringBuilder path = new StringBuilder("{\"p\":[");
    for (int[] p : points) {
      if (path.length() > 6) path.append(',');
      path.append('[').append(p[0]).append(',').append(p[1]).append(',').append(p[2]).append(']');
    }
    add(time, 4, path.append("]}").toString());
  }

  /** Puts what there is into a frame. */
  void flush() {
    if (events.length() == 0) return;
    try {
      byte[] frame = FrameStore.encode(state.nextFrame, "[" + events + "]");
      store.add(state.visitor, session, state.nextFrame, frame);
      state.nextFrame++;
      state.replayBytes += frame.length;
    } catch (IOException e) {
      page = null; // can't happen while writing to memory; if it did, the next picture would start over
    }
    events.setLength(0);
  }

  private void sameSession() {
    if (state.session.equals(session)) return;
    session = state.session;
    events.setLength(0);
    page = null;
  }

  private void add(long time, int type, String data) {
    if (events.length() > 0) events.append(',');
    events.append("{\"type\":").append(type).append(",\"timestamp\":").append(time).append(",\"data\":").append(data).append('}');
  }
}
