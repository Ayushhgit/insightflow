package dev.insightflow;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Iterator;
import java.util.List;

/**
 * Events that still have to be sent, in memory and in a file with one event per line, so that they outlive the process.
 * Holds at most 500 of them and none older than three days: the server re-dates anything older.
 */
final class EventQueue {
  static final int MAX_EVENTS = 500;
  static final long MAX_AGE_MS = 3 * 24 * 60 * 60_000L;

  private final File file;
  private final ArrayDeque<Event> events = new ArrayDeque<>();
  private FileOutputStream out;
  /** Lines in the file; events that were dropped or sent stay in it until it is rewritten. */
  private int lines;

  EventQueue(File file) {
    this.file = file;
  }

  void load(long now) {
    for (String line : Disk.lines(file)) {
      lines++;
      Event event = Event.parse(line);
      if (event != null && now - event.time < MAX_AGE_MS) events.addLast(event);
    }
    while (events.size() > MAX_EVENTS) events.removeFirst();
    if (lines != events.size()) rewrite();
  }

  void add(Event event) {
    events.addLast(event);
    if (events.size() > MAX_EVENTS) events.removeFirst();
    if (lines >= 2 * MAX_EVENTS) rewrite();
    else append(event);
  }

  int size() {
    return events.size();
  }

  /** The oldest events that can travel in one upload: all of one session, in the order they happened. */
  List<Event> batch(long now, int maxEvents, int maxChars) {
    for (Iterator<Event> i = events.iterator(); i.hasNext(); ) if (now - i.next().time >= MAX_AGE_MS) i.remove();
    List<Event> batch = new ArrayList<>();
    int chars = 0;
    for (Event event : events) {
      if (!batch.isEmpty() && !event.session.equals(batch.get(0).session)) break;
      chars += event.json.length();
      if (batch.size() == maxEvents || (chars > maxChars && !batch.isEmpty())) break;
      batch.add(event);
    }
    Collections.sort(batch, (a, b) -> Long.compare(a.time, b.time));
    return batch;
  }

  void remove(Collection<Event> sent) {
    if (sent.isEmpty()) return;
    events.removeAll(sent);
    rewrite();
  }

  void clear() {
    events.clear();
    rewrite();
  }

  private void append(Event event) {
    try {
      if (out == null) {
        File folder = file.getParentFile();
        if (folder != null) folder.mkdirs();
        out = new FileOutputStream(file, true);
      }
      out.write((event.line() + "\n").getBytes(Disk.UTF8));
      lines++;
    } catch (IOException e) {
      close(); // the disk is full: the event is still in memory
    }
  }

  private void rewrite() {
    close();
    if (events.isEmpty()) {
      Disk.delete(file);
    } else {
      StringBuilder text = new StringBuilder();
      for (Event event : events) text.append(event.line()).append('\n');
      Disk.write(file, text.toString().getBytes(Disk.UTF8), false);
    }
    lines = events.size();
  }

  private void close() {
    if (out == null) return;
    try {
      out.close();
    } catch (IOException e) {
      // Nothing left to do with it.
    }
    out = null;
  }
}
