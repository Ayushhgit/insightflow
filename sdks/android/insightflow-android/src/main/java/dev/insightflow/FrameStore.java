package dev.insightflow;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.zip.GZIPOutputStream;

/**
 * Replay frames that still have to be sent, one file each. They are too large to keep in memory and, right before a crash,
 * the most interesting ones, so they go to the disk first and are read back for the upload.
 */
final class FrameStore {
  /** A few minutes of recording without a connection. When this is full, recording pauses. */
  static final long MAX_BYTES = 4 * 1024 * 1024;

  /** A frame on the disk. Its file is called visitor_session_index. */
  static final class Frame {
    final File file;
    final String visitor;
    final String session;
    final int index;
    final long size;

    Frame(File file, String visitor, String session, int index, long size) {
      this.file = file;
      this.visitor = visitor;
      this.session = session;
      this.index = index;
      this.size = size;
    }
  }

  private final File folder;
  private final List<Frame> frames = new ArrayList<>();
  private long bytes;

  FrameStore(File folder) {
    this.folder = folder;
  }

  void load(long now) {
    File[] files = folder.listFiles();
    if (files == null) return;
    for (File file : files) {
      String[] name = file.getName().split("_");
      if (name.length != 3 || now - file.lastModified() > EventQueue.MAX_AGE_MS) {
        file.delete();
        continue;
      }
      try {
        hold(new Frame(file, name[0], name[1], Integer.parseInt(name[2]), file.length()));
      } catch (NumberFormatException e) {
        file.delete(); // a half-written frame
      }
    }
    Collections.sort(frames, (a, b) -> {
      int bySession = a.session.compareTo(b.session); // begins with the time, so this is the order they were made in
      return bySession != 0 ? bySession : Integer.compare(a.index, b.index);
    });
  }

  boolean full() {
    return bytes >= MAX_BYTES;
  }

  void add(String visitor, String session, int index, byte[] frame) {
    File file = new File(folder, visitor + "_" + session + "_" + index);
    if (Disk.write(file, frame, false)) hold(new Frame(file, visitor, session, index, frame.length));
  }

  private void hold(Frame frame) {
    frames.add(frame);
    bytes += frame.size;
  }

  /** The session that has waited longest, or null when there are no frames. */
  String oldestSession() {
    return frames.isEmpty() ? null : frames.get(0).session;
  }

  /** The oldest frames of a session that fit into one upload, but at least one. */
  List<Frame> batch(String session, int maxFrames, long maxBytes) {
    List<Frame> batch = new ArrayList<>();
    long size = 0;
    for (Frame frame : frames) {
      if (!frame.session.equals(session)) continue;
      size += frame.size;
      if (batch.size() == maxFrames || (size > maxBytes && !batch.isEmpty())) break;
      batch.add(frame);
    }
    return batch;
  }

  void remove(Collection<Frame> sent) {
    for (Frame frame : sent) {
      if (!frames.remove(frame)) continue;
      bytes -= frame.size;
      frame.file.delete();
    }
  }

  void clear() {
    frames.clear();
    bytes = 0;
    Disk.delete(folder);
  }

  /** A frame as it travels and is stored: [u32 index][u32 length][gzip], big-endian. */
  static byte[] encode(int index, String events) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream(events.length() / 2 + 64);
    out.write(new byte[8]); // the two numbers, once the length is known
    try (GZIPOutputStream gzip = new GZIPOutputStream(out)) {
      gzip.write(events.getBytes(Disk.UTF8));
    }
    byte[] frame = out.toByteArray();
    ByteBuffer.wrap(frame).putInt(index).putInt(frame.length - 8);
    return frame;
  }

  /** False for a frame that lost its end, such as in a power cut. */
  static boolean isWhole(byte[] frame) {
    return frame.length > 8 && ByteBuffer.wrap(frame).getInt(4) == frame.length - 8;
  }
}
