package dev.insightflow;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.zip.GZIPInputStream;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

/** Replay frames, as docs/app-protocol.md and docs/replay-format.md describe them. */
public class RecordingTest {
  private static final long NOW = System.currentTimeMillis();
  private static final String IMAGE = "data:image/webp;base64,AAAA";
  private static final String CART = "app://shop/Cart";

  @Rule public final TemporaryFolder folder = new TemporaryFolder();
  private State state;
  private FrameStore store;
  private Recording recording;

  @Before
  public void launch() {
    state = new State(new File(folder.getRoot(), "state"));
    new Identity(state, NOW).touch(NOW);
    store = new FrameStore(new File(folder.getRoot(), "frames"));
    store.load(NOW);
    recording = new Recording(state, store);
  }

  private static JSONArray events(byte[] frame) throws IOException {
    ByteArrayOutputStream text = new ByteArrayOutputStream();
    try (GZIPInputStream in = new GZIPInputStream(new ByteArrayInputStream(frame, 8, frame.length - 8))) {
      for (int b; (b = in.read()) >= 0; ) text.write(b);
    }
    return new JSONArray(new String(text.toByteArray(), Disk.UTF8));
  }

  private List<JSONObject> recorded() throws IOException {
    List<JSONObject> all = new ArrayList<>();
    for (FrameStore.Frame frame : store.batch(state.session, 1000, Long.MAX_VALUE)) {
      JSONArray events = events(Disk.read(frame.file));
      for (int i = 0; i < events.length(); i++) all.add(events.getJSONObject(i));
    }
    return all;
  }

  private static List<Integer> types(List<JSONObject> events) {
    List<Integer> types = new ArrayList<>();
    for (JSONObject event : events) types.add(event.getInt("type"));
    return types;
  }

  @Test
  public void aFrameIsItsNumberItsLengthAndGzippedJson() throws IOException {
    byte[] frame = FrameStore.encode(258, "[{\"type\":1}]");
    ByteBuffer numbers = ByteBuffer.wrap(frame);
    assertEquals(258, numbers.getInt());
    assertEquals(frame.length - 8, numbers.getInt());
    assertEquals(1, events(frame).getJSONObject(0).getInt("type"));
    assertTrue(FrameStore.isWhole(frame));
    assertFalse(FrameStore.isWhole(Arrays.copyOf(frame, frame.length - 1)));
  }

  @Test
  public void aScreenBeginsWithASnapshotAndGoesOnWithChanges() throws IOException {
    recording.picture(NOW + 400, CART, 412, 915, IMAGE);
    recording.tap(NOW + 600, 206, 640);
    recording.picture(NOW + 900, CART, 412, 915, IMAGE + "BB");
    recording.drag(NOW + 1000, Arrays.asList(new int[] {10, 20, 0}, new int[] {11, 30, 100}));
    recording.picture(NOW + 2000, "app://shop/Home", 412, 915, IMAGE);
    List<JSONObject> events = recorded();
    assertEquals(Arrays.asList(1, 2, 5, 3, 4, 1, 2), types(events));

    JSONObject meta = events.get(0).getJSONObject("data");
    assertEquals(CART, meta.getString("href"));
    assertEquals(412, meta.getInt("width"));
    JSONObject html = events.get(1).getJSONObject("data").getJSONObject("node").getJSONArray("c").getJSONObject(0);
    JSONObject image = html.getJSONArray("c").getJSONObject(1).getJSONArray("c").getJSONObject(0);
    assertEquals(5, image.getInt("id"));
    assertEquals(IMAGE, image.getJSONObject("a").getString("src"));
    assertEquals("display:block;width:412px;height:915px", image.getJSONObject("a").getString("style"));
    JSONObject change = events.get(3).getJSONObject("data").getJSONArray("at").getJSONObject(0);
    assertEquals(5, change.getInt("id"));
    assertEquals("src", change.getString("k"));
    assertEquals(IMAGE + "BB", change.getString("v"));
    assertEquals(100, events.get(4).getJSONObject("data").getJSONArray("p").getJSONArray(1).getInt(2));
  }

  @Test
  public void aTurnedPhoneBeginsWithASnapshotAgain() throws IOException {
    recording.picture(NOW, CART, 412, 915, IMAGE);
    assertTrue(recording.shows(CART, 412, 915));
    assertFalse(recording.shows(CART, 915, 412));
    recording.picture(NOW + 500, CART, 915, 412, IMAGE);
    assertEquals(Arrays.asList(1, 2, 1, 2), types(recorded()));
  }

  @Test
  public void numbersGoOnAfterARestartInTheSameSession() throws IOException {
    for (int i = 0; i < 3; i++) recording.picture(NOW + i * 500, CART, 412, 915, IMAGE + i);
    state.save();
    recording.picture(NOW + 2000, CART, 412, 915, IMAGE); // made after the last save
    String session = state.session;
    launch();
    assertEquals(session, state.session);
    assertFalse("a new process has to show the whole screen again", recording.shows(CART, 412, 915));
    recording.picture(NOW + 5000, CART, 412, 915, IMAGE);
    List<FrameStore.Frame> frames = store.batch(session, 100, Long.MAX_VALUE);
    assertEquals(5, frames.size());
    for (int i = 1; i < frames.size(); i++) assertTrue(frames.get(i).index > frames.get(i - 1).index);
    assertEquals(Arrays.asList(1, 2), types(recorded()).subList(5, 7));
  }

  @Test
  public void anotherSessionCountsFromZero() {
    recording.picture(NOW, CART, 412, 915, IMAGE);
    new Identity(state, NOW).touch(NOW + 2 * Identity.IDLE_MS);
    assertFalse(recording.shows(CART, 412, 915));
    recording.picture(NOW + 2 * Identity.IDLE_MS, CART, 412, 915, IMAGE);
    assertEquals(0, store.batch(state.session, 10, Long.MAX_VALUE).get(0).index);
  }

  @Test
  public void touchesNeedAPictureToBeShownOn() throws IOException {
    recording.tap(NOW, 1, 1);
    recording.flush();
    assertEquals(0, recorded().size());
  }

  @Test
  public void recordingStopsAfterEightMegabytes() {
    assertFalse(recording.full());
    state.replayBytes = 8 * 1024 * 1024;
    assertTrue(recording.full());
  }

  @Test
  public void recordingPausesWhenTheDeviceHoldsFourMegabytes() {
    byte[] frame = new byte[1024 * 1024];
    for (int i = 0; i < 4; i++) store.add("visitor-1", "session-a", i, frame);
    assertTrue(recording.full());
    store.remove(store.batch("session-a", 1, Long.MAX_VALUE));
    assertFalse(recording.full());
  }

  @Test
  public void framesAreSentInTheOrderTheyWereMade() {
    for (int i : new int[] {10, 2, 101}) store.add("visitor-1", "session-b", i, new byte[10]);
    store.add("visitor-1", "session-a", 5, new byte[10]);
    launch();
    assertEquals("session-a", store.oldestSession());
    List<Integer> order = new ArrayList<>();
    for (FrameStore.Frame frame : store.batch("session-b", 100, Long.MAX_VALUE)) order.add(frame.index);
    assertEquals(Arrays.asList(2, 10, 101), order);
    assertEquals("at least one, however large", 1, store.batch("session-b", 100, 5).size());
  }
}
