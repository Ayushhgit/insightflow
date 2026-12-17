package dev.insightflow;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Small files. A full or failing disk costs some statistics, never the app: nothing here throws. */
final class Disk {
  static final Charset UTF8 = Charset.forName("UTF-8");

  private Disk() {}

  /** Null when the file doesn't exist or can't be read. */
  static byte[] read(File file) {
    if (!file.isFile()) return null;
    try (InputStream in = new FileInputStream(file)) {
      ByteArrayOutputStream out = new ByteArrayOutputStream((int) file.length());
      byte[] buffer = new byte[8192];
      for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
      return out.toByteArray();
    } catch (IOException e) {
      return null;
    }
  }

  static String text(File file) {
    byte[] bytes = read(file);
    return bytes == null ? null : new String(bytes, UTF8);
  }

  static List<String> lines(File file) {
    String text = text(file);
    if (text == null) return Collections.emptyList();
    List<String> lines = new ArrayList<>();
    for (String line : text.split("\n")) if (!line.isEmpty()) lines.add(line);
    return lines;
  }

  /**
   * Replaces the whole file or, if that fails, leaves the old one as it was.
   *
   * @param sync wait until the disk has it. Only needed to survive a power cut, not the end of the process.
   */
  static boolean write(File file, byte[] bytes, boolean sync) {
    File draft = new File(file.getPath() + ".new");
    return save(draft, bytes, false, sync) && draft.renameTo(file);
  }

  /** Adds a line to the end of the file and waits until the disk has it. */
  static boolean append(File file, String line) {
    return save(file, (line + "\n").getBytes(UTF8), true, true);
  }

  private static boolean save(File file, byte[] bytes, boolean append, boolean sync) {
    File folder = file.getParentFile();
    if (folder != null && !folder.isDirectory() && !folder.mkdirs() && !folder.isDirectory()) return false;
    try (FileOutputStream out = new FileOutputStream(file, append)) {
      out.write(bytes);
      if (sync) out.getFD().sync();
      return true;
    } catch (IOException e) {
      return false;
    }
  }

  /** Deletes a file, or a folder with everything in it. */
  static void delete(File file) {
    File[] children = file.listFiles();
    if (children != null) for (File child : children) delete(child);
    file.delete();
  }
}
