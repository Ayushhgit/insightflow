package dev.insightflow;

import android.net.TrafficStats;
import android.os.Process;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/** Posts uploads to {host}/i, one at a time, on a thread that goes away when there is nothing to send. */
final class Http {
  private static final int CONNECT_MS = 10_000;
  private static final int READ_MS = 20_000;
  private static final int MAX_REPLY = 64 * 1024;
  /** Marks our traffic for the system's statistics. StrictMode complains about connections without a tag. */
  private static final int TRAFFIC_TAG = 0x1F10;

  private final String url;
  private boolean explained;
  private final ExecutorService thread = new ThreadPoolExecutor(0, 1, 30, TimeUnit.SECONDS, new LinkedBlockingQueue<Runnable>(),
      job -> new Thread(job, "InsightFlow network"));

  Http(String host) {
    url = host + "/i";
  }

  /** @param then gets the reply on the network thread */
  void post(final byte[] body, final Uploader.Done then) {
    thread.execute(() -> {
      Uploader.Reply reply = Uploader.Reply.NONE;
      try {
        Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND);
        reply = send(body);
      } catch (Throwable t) { // no network, or the app took the INTERNET permission away
        Log.failed("upload", t);
        explain(t);
      }
      then.with(reply);
    });
  }

  /** Waits for what is on its way, but not longer than this. */
  void finish(long ms) {
    CountDownLatch done = new CountDownLatch(1);
    thread.execute(done::countDown);
    Worker.await(done, ms);
  }

  /** Having no network is normal. Being forbidden to use it is a mistake in the setup that nobody would find otherwise. */
  private void explain(Throwable t) {
    if (explained || !String.valueOf(t.getMessage()).contains("leartext")) return;
    explained = true;
    Log.setup("Android keeps apps from using " + url + " because it doesn't begin with https. Use https, or allow it with"
        + " android:usesCleartextTraffic=\"true\" while you develop.");
  }

  private Uploader.Reply send(byte[] body) throws IOException {
    TrafficStats.setThreadStatsTag(TRAFFIC_TAG);
    HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
    try {
      connection.setConnectTimeout(CONNECT_MS);
      connection.setReadTimeout(READ_MS);
      connection.setRequestMethod("POST");
      connection.setRequestProperty("Content-Type", "text/plain");
      connection.setRequestProperty("User-Agent", "InsightFlow-Android/" + BuildConfig.VERSION);
      connection.setUseCaches(false);
      connection.setDoOutput(true);
      connection.setFixedLengthStreamingMode(body.length);
      try (OutputStream out = connection.getOutputStream()) {
        out.write(body);
      }
      int status = connection.getResponseCode();
      return new Uploader.Reply(status, Json.parse(read(status < 400 ? connection.getInputStream() : connection.getErrorStream())));
    } finally {
      connection.disconnect();
      TrafficStats.clearThreadStatsTag();
    }
  }

  private static String read(InputStream stream) throws IOException {
    if (stream == null) return null;
    try (InputStream in = stream) {
      ByteArrayOutputStream text = new ByteArrayOutputStream();
      byte[] buffer = new byte[4096];
      for (int n; text.size() < MAX_REPLY && (n = in.read(buffer)) > 0; ) text.write(buffer, 0, n);
      return new String(text.toByteArray(), Disk.UTF8);
    }
  }
}
