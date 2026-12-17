package dev.insightflow;

import org.json.JSONObject;

/** An event as it waits to be sent: the JSON the server gets, and what is needed to put it in the right upload. */
final class Event {
  final String visitor;
  final long firstSeen;
  /** Number of the session for this install: 1 for the first. */
  final int visit;
  final String session;
  final long time;
  final String json;

  Event(String visitor, long firstSeen, int visit, String session, long time, String json) {
    this.visitor = visitor;
    this.firstSeen = firstSeen;
    this.visit = visit;
    this.session = session;
    this.time = time;
    this.json = json;
  }

  /** One line of the queue file. JSON escapes line breaks, so there are none in it. */
  String line() {
    return "{\"v\":\"" + visitor + "\",\"fs\":" + firstSeen + ",\"vn\":" + visit + ",\"e\":" + json + "}";
  }

  /** Null for a line that was only half written when the process died. */
  static Event parse(String line) {
    JSONObject saved = Json.parse(line);
    JSONObject event = saved == null ? null : saved.optJSONObject("e");
    if (event == null) return null;
    String visitor = saved.optString("v");
    String session = event.optString("s");
    if (visitor.isEmpty() || session.isEmpty()) return null;
    return new Event(visitor, saved.optLong("fs"), saved.optInt("vn", 1), session, event.optLong("t"), event.toString());
  }
}
