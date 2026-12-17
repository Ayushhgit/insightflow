package dev.insightflow;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;

import java.io.File;
import java.util.List;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

/** What waits to be sent: how much, how long, and through which accidents. */
public class EventQueueTest {
  private static final long NOW = 1_765_432_100_000L;
  private static final long DAY = 24 * 60 * 60_000L;

  @Rule public final TemporaryFolder folder = new TemporaryFolder();
  private File file;
  private EventQueue queue;

  @Before
  public void setUp() {
    file = new File(folder.getRoot(), "insightflow/queue");
    queue = new EventQueue(file);
  }

  private static Event event(int number, String session, long time) {
    String json = "{\"u\":\"" + number + "\",\"t\":" + time + ",\"s\":\"" + session + "\"}";
    return new Event("visitor-1", NOW, 1, session, time, json);
  }

  private EventQueue restarted(long now) {
    EventQueue after = new EventQueue(file);
    after.load(now);
    return after;
  }

  private static long oldest(EventQueue queue) {
    return queue.batch(NOW, 1, 10_000).get(0).time;
  }

  @Test
  public void eventsOutliveTheProcess() {
    for (int i = 0; i < 3; i++) queue.add(event(i, "session-a", NOW + i));
    EventQueue after = restarted(NOW);
    assertEquals(3, after.size());
    Event event = after.batch(NOW, 10, 10_000).get(2);
    assertEquals("visitor-1", event.visitor);
    assertEquals("session-a", event.session);
    assertEquals(NOW + 2, event.time);
    assertEquals(1, event.visit);
  }

  @Test
  public void whatWasSentStaysGone() {
    for (int i = 0; i < 3; i++) queue.add(event(i, "session-a", NOW + i));
    queue.remove(queue.batch(NOW, 2, 10_000));
    queue.add(event(3, "session-a", NOW + 3));
    EventQueue after = restarted(NOW);
    assertEquals(2, after.size());
    assertEquals(NOW + 2, oldest(after));
  }

  @Test
  public void theOldestMakeRoomAfterFiveHundred() {
    for (int i = 0; i < 1700; i++) queue.add(event(i, "session-a", NOW + i));
    assertEquals(500, queue.size());
    assertEquals(NOW + 1200, oldest(queue));
    assertEquals(500, restarted(NOW).size());
    assertEquals(NOW + 1200, oldest(restarted(NOW)));
  }

  @Test
  public void nothingIsKeptLongerThanThreeDays() {
    queue.add(event(1, "session-a", NOW - 3 * DAY));
    queue.add(event(2, "session-a", NOW - 3 * DAY + 1000));
    assertEquals(1, restarted(NOW).size());
    assertEquals(1, queue.batch(NOW, 10, 10_000).size());
    assertEquals(0, queue.batch(NOW + DAY, 10, 10_000).size());
  }

  @Test
  public void aHalfWrittenLineCostsOnlyThatEvent() {
    queue.add(event(1, "session-a", NOW));
    Disk.append(file, "{\"v\":\"visitor-1\",\"fs\":17654");
    queue = restarted(NOW);
    assertEquals(1, queue.size());
    queue.add(event(2, "session-a", NOW));
    assertEquals(2, restarted(NOW).size());
  }

  @Test
  public void anUploadIsOneSessionInTheOrderThingsHappened() {
    queue.add(event(1, "session-a", NOW + 200));
    queue.add(event(2, "session-a", NOW + 100));
    queue.add(event(3, "session-b", NOW + 300));
    List<Event> batch = queue.batch(NOW, 10, 10_000);
    assertEquals(2, batch.size());
    assertEquals(NOW + 100, batch.get(0).time);
  }

  @Test
  public void anUploadStaysSmallButHasAtLeastOneEvent() {
    for (int i = 0; i < 5; i++) queue.add(event(i, "session-a", NOW));
    int size = event(0, "session-a", NOW).json.length();
    assertEquals(3, queue.batch(NOW, 10, 3 * size).size());
    assertEquals(1, queue.batch(NOW, 10, 1).size());
  }

  @Test
  public void clearingLeavesNothingOnTheDevice() {
    queue.add(event(1, "session-a", NOW));
    queue.clear();
    assertEquals(0, queue.size());
    assertFalse(file.exists());
  }
}
