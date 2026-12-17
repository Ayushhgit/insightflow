package dev.insightflow;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.nio.ByteBuffer;
import java.util.Arrays;
import java.util.HashSet;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

/** What is sent when, and what happens with it after each answer the server can give. */
public class UploaderTest {
  private static final long START = 1_765_432_100_000L;
  private static final String OK = "{\"ok\":1,\"config\":{\"capture_clicks\":true}}";

  @Rule public final TemporaryFolder folder = new TemporaryFolder();
  private final Server server = new Server();
  private EventQueue queue;
  private FrameStore frames;
  private Uploader uploader;

  /** Stands between the uploader and the network, and answers when the test says so. */
  private static final class Server implements Uploader.Link {
    long clock = 1000;
    byte[] body;
    Uploader.Done done;
    long later = -1;
    JSONObject config;
    boolean unknown;

    private int lineEnd() {
      int end = 0;
      while (body[end] != '\n') end++;
      return end;
    }

    JSONObject head() {
      return new JSONObject(new String(body, 0, lineEnd(), Disk.UTF8));
    }

    ByteBuffer frames() {
      int from = lineEnd() + 1;
      return ByteBuffer.wrap(body, from, body.length - from).slice();
    }

    void answer(int status, String text) {
      Uploader.Done then = done;
      done = null;
      body = null;
      then.with(new Uploader.Reply(status, Json.parse(text)));
    }

    @Override
    public void post(byte[] body, Uploader.Done done) {
      assertNull("one upload at a time", this.done);
      this.body = body;
      this.done = done;
    }

    @Override
    public void flushLater(long ms) {
      later = ms;
    }

    @Override
    public JSONObject app() {
      return Json.of("pl", "android", "id", "com.example.shop");
    }

    @Override
    public JSONObject device() {
      return Json.of("mdl", "Pixel 8");
    }

    @Override
    public Moment now() {
      return new Moment(START + clock, clock);
    }

    @Override
    public void onConfig(JSONObject config) {
      this.config = config;
    }

    @Override
    public void onUnknownProject() {
      unknown = true;
    }
  }

  @Before
  public void setUp() {
    queue = new EventQueue(new File(folder.getRoot(), "queue"));
    frames = new FrameStore(new File(folder.getRoot(), "frames"));
    uploader = new Uploader("if_key", "Asia/Kolkata", queue, frames, server);
  }

  private void event(String session, int number) {
    String json = Json.of("u", "event-" + number, "n", "ping", "t", START + number, "s", session).toString();
    queue.add(new Event("visitor-1", START, 3, session, START + number, json));
  }

  private void events(String session, int count) {
    for (int i = 0; i < count; i++) event(session, i);
  }

  private void frame(int number, int... bytes) {
    byte[] frame = new byte[bytes.length];
    for (int i = 0; i < bytes.length; i++) frame[i] = (byte) bytes[i];
    frames.add("visitor-1", "session-a", number, frame);
  }

  @Test
  public void theFirstLineSaysWhoAndWhat() {
    event("session-a", 1);
    frame(7, 0, 0, 0, 7, 0, 0, 0, 2, 5, 6);
    uploader.flush();
    JSONObject head = server.head();
    assertEquals("if_key", head.getString("k"));
    assertEquals("visitor-1", head.getString("v"));
    assertEquals(START, head.getLong("fs"));
    assertEquals(START + 1000, head.getLong("t"));
    assertEquals("Asia/Kolkata", head.getString("tz"));
    assertEquals("android", head.getJSONObject("a").getString("pl"));
    assertEquals("Pixel 8", head.getJSONObject("d").getString("mdl"));
    assertEquals(3, head.getJSONObject("d").getInt("vn"));
    assertEquals("session-a", head.getString("rs"));
    assertEquals("event-1", head.getJSONArray("e").getJSONObject(0).getString("u"));
    ByteBuffer frame = server.frames();
    assertEquals(10, frame.remaining());
    assertEquals(7, frame.getInt());
    assertEquals(2, frame.getInt());
  }

  @Test
  public void nothingToSendSendsNothing() {
    uploader.refreshConfigFirst();
    uploader.flush();
    assertNull(server.body);
  }

  @Test
  public void aHundredEventsPerUploadUntilNothingIsLeft() {
    events("session-a", 230);
    uploader.flush();
    for (int expected : new int[] {100, 100, 30}) {
      assertEquals(expected, server.head().getJSONArray("e").length());
      server.answer(200, OK);
    }
    assertNull(server.done);
    assertEquals(0, queue.size());
    assertNotNull(server.config);
  }

  @Test
  public void sessionsTravelSeparately() {
    events("session-a", 2);
    events("session-b", 3);
    uploader.flush();
    assertEquals(2, server.head().getJSONArray("e").length());
    server.answer(200, OK);
    assertEquals(3, server.head().getJSONArray("e").length());
  }

  @Test
  public void failuresAreRetriedAfterTwoFourEightSecondsUpToTwoMinutes() {
    event("session-a", 1);
    int[] statuses = {0, 429, 500, 503, 0, 429, 500, 503};
    int[] pauses = {2, 4, 8, 16, 32, 64, 120, 120};
    for (int i = 0; i < pauses.length; i++) {
      uploader.flush();
      assertNotNull("asks after the pause", server.done);
      server.answer(statuses[i], null);
      assertEquals(pauses[i] * 1000, server.later);
      server.clock += pauses[i] * 1000 - 1;
      uploader.flush();
      assertNull("not before", server.done);
      server.clock++;
    }
    assertEquals(1, queue.size());
    uploader.flush();
    server.answer(200, OK);
    assertEquals(0, queue.size());
    assertEquals(0, uploader.failures());
  }

  @Test
  public void aLoginPageInsteadOfTheServerIsAFailure() {
    event("session-a", 1);
    uploader.flush();
    server.answer(200, "<html>Welcome to our hotel</html>");
    assertEquals(1, queue.size());
    assertEquals(2000, server.later);
  }

  @Test
  public void whatTheServerRejectsForGoodIsDropped() {
    event("session-a", 1);
    uploader.flush();
    server.answer(400, "{\"detail\":\"Invalid payload\"}");
    assertEquals(0, queue.size());
    assertNull(server.done);
  }

  @Test
  public void tooLargeMeansWithoutPictures() {
    event("session-a", 1);
    frame(0, 0, 0, 0, 0, 0, 0, 0, 1, 9);
    uploader.flush();
    assertTrue(server.head().has("rs"));
    server.answer(413, "{\"detail\":\"Payload too large\"}");
    assertEquals("the events are sent again", 1, server.head().getJSONArray("e").length());
    assertFalse(server.head().has("rs"));
    server.answer(200, OK);
    assertEquals(0, queue.size());
  }

  @Test
  public void anUnknownProjectIsReportedAndTheEventsAreKept() {
    event("session-a", 1);
    uploader.flush();
    server.answer(404, "{\"detail\":\"Unknown project key\"}");
    assertTrue(server.unknown);
    assertEquals(1, queue.size());
  }

  @Test
  public void whenTheQuotaIsUsedUpThereIsAnHourOfSilence() {
    events("session-a", 150);
    uploader.flush();
    server.answer(200, "{\"ok\":1,\"quota\":1}");
    assertEquals(50, queue.size());
    server.clock += 59 * 60_000;
    uploader.flush();
    assertNull(server.done);
    server.clock += 60_000;
    uploader.flush();
    assertNotNull(server.done);
  }

  @Test
  public void oldSettingsAreRefreshedBeforeAnythingElse() {
    event("session-a", 1);
    uploader.refreshConfigFirst();
    uploader.flush();
    assertEquals("only what is needed to ask", 3, server.head().length());
    assertEquals(0, server.head().getJSONArray("e").length());
    server.answer(503, null);
    server.clock += 2000;
    uploader.flush();
    assertEquals("asks again", 0, server.head().getJSONArray("e").length());
    server.answer(200, OK);
    assertEquals(1, server.head().getJSONArray("e").length());
  }

  @Test
  public void nothingHappensAfterStop() {
    event("session-a", 1);
    uploader.flush();
    uploader.stop();
    server.answer(200, OK);
    assertNull(server.config);
    uploader.flush();
    assertNull(server.done);
  }

  @Test
  public void aBrokenFrameDoesNotSpoilTheOthers() {
    event("session-a", 1);
    frame(0, 0, 0, 0, 0, 0, 0, 0, 9, 1, 2);
    frame(1, 0, 0, 0, 1, 0, 0, 0, 1, 9);
    uploader.flush();
    ByteBuffer rest = server.frames();
    assertEquals(9, rest.remaining());
    assertEquals(1, rest.getInt());
  }

  @Test
  public void askingForSettingsSaysNothingAboutTheUser() {
    String line = new String(Uploader.askForConfig("if_key", START), Disk.UTF8);
    assertEquals(new HashSet<>(Arrays.asList("k", "t", "e")), new JSONObject(line).keySet());
    assertTrue(line.endsWith("\n"));
  }
}
