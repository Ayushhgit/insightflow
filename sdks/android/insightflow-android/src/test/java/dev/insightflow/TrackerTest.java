package dev.insightflow;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

/** Sessions, screens and time, as docs/app-protocol.md describes them. */
public class TrackerTest {
  private static final long START = 1_765_432_100_000L;
  private static final long MINUTE = 60_000;

  @Rule public final TemporaryFolder folder = new TemporaryFolder();
  private final List<Event> sent = new ArrayList<>();
  private State state;
  private Tracker tracker;

  @Before
  public void launch() {
    launch(0);
  }

  private void launch(long ms) {
    state = new State(new File(folder.getRoot(), "state"));
    tracker = new Tracker("com.example.shop", new Identity(state, START + ms), sent::add);
    tracker.size(412, 915);
  }

  private static Moment at(long ms) {
    return new Moment(START + ms, 5000 + ms);
  }

  private void openWith(String screen) {
    tracker.open(at(0), true, 420, Arrival.NONE);
    tracker.screen(at(10), screen, null);
  }

  private List<String> names() {
    List<String> names = new ArrayList<>();
    for (Event event : sent) names.add(json(event).getString("n"));
    return names;
  }

  private static JSONObject json(Event event) {
    return new JSONObject(event.json);
  }

  private JSONObject last(String name) {
    for (int i = sent.size() - 1; i >= 0; i--) if (json(sent.get(i)).getString("n").equals(name)) return json(sent.get(i));
    throw new AssertionError(name + " is not in " + names());
  }

  private long engaged() {
    long ms = 0;
    for (Event event : sent) {
      JSONObject props = json(event).optJSONObject("pr");
      if (props != null) ms += props.optLong("engaged_ms");
    }
    return ms;
  }

  private int sessions() {
    List<String> ids = new ArrayList<>();
    for (Event event : sent) if (!ids.contains(event.session)) ids.add(event.session);
    return ids.size();
  }

  @Test
  public void aVisitBeginsWithTheOpeningAndTheScreen() {
    openWith("Product details");
    assertEquals(Arrays.asList("$app_open", "$pageview"), names());
    JSONObject open = last("$app_open").getJSONObject("pr");
    assertTrue(open.getBoolean("cold"));
    assertEquals(420, open.getInt("start_ms"));
    JSONObject view = last("$pageview");
    assertEquals("app://com.example.shop/Product%20details", view.getString("url"));
    assertEquals(1, view.getInt("nv"));
    assertEquals(412, view.getInt("dw"));
    assertEquals(915, view.getInt("dh"));
    assertTrue(view.getString("s").matches(Long.toString(START, 36) + "-[0-9a-f]{12}"));
  }

  @Test
  public void aLinkFillsTheTrafficSource() {
    tracker.open(at(0), true, 0, new Arrival("https://shop.example/sale", "android-app://com.whatsapp", "utm_source=mail"));
    tracker.screen(at(10), "Home", null);
    assertEquals("https://shop.example/sale", last("$app_open").getJSONObject("pr").getString("link"));
    assertFalse(last("$app_open").getJSONObject("pr").has("start_ms"));
    assertEquals("app://com.example.shop/Home?utm_source=mail", last("$pageview").getString("url"));
    assertEquals("android-app://com.whatsapp", last("$pageview").getString("r"));
    tracker.screen(at(500), "Sale", null);
    assertEquals("app://com.example.shop/Sale", last("$pageview").getString("url"));
    assertFalse(last("$pageview").has("r"));
  }

  @Test
  public void anotherScreenEndsTheOneBefore() {
    openWith("Home");
    tracker.engage(at(1010));
    tracker.screen(at(3010), "Cart", null);
    assertEquals(Arrays.asList("$app_open", "$pageview", "$engagement", "$pageleave", "$pageview"), names());
    JSONObject leave = last("$pageleave");
    assertEquals("app://com.example.shop/Home", leave.getString("url"));
    assertEquals(2000, leave.getJSONObject("pr").getInt("engaged_ms"));
    assertEquals(3000, leave.getJSONObject("pr").getInt("total_engaged_ms"));
    assertEquals(3000, leave.getJSONObject("pr").getInt("duration_ms"));
    assertNotEquals(leave.getString("p"), last("$pageview").getString("p"));
  }

  @Test
  public void theSameScreenAgainIsNotAnotherView() {
    openWith("Home");
    tracker.screen(at(2000), "Home", null);
    tracker.screen(at(3000), "Home", new JSONObject());
    assertEquals(Arrays.asList("$app_open", "$pageview"), names());
    tracker.screen(at(4000), "Home", new JSONObject().put("tab", "new"));
    assertEquals("new", last("$pageview").getJSONObject("pr").getString("tab"));
  }

  @Test
  public void timeAwayDoesNotCount() {
    openWith("Home");
    tracker.background(at(5010));
    assertEquals(Arrays.asList("$app_open", "$pageview", "$engagement", "$app_background"), names());
    tracker.open(at(11_000), false, 0, Arrival.NONE);
    tracker.screen(at(11_050), "Home", null);
    assertEquals("coming back is not another view", 1, names().lastIndexOf("$pageview"));
    assertFalse(last("$app_open").getJSONObject("pr").getBoolean("cold"));
    tracker.background(at(13_000));
    assertEquals(7000, engaged());
    assertEquals(1, sessions());
  }

  @Test
  public void halfAnHourAwayIsAnotherVisit() {
    openWith("Cart");
    tracker.background(at(MINUTE));
    tracker.open(at(31 * MINUTE + 1), false, 0, Arrival.NONE);
    tracker.screen(at(31 * MINUTE + 20), "Cart", null);
    assertEquals(2, sessions());
    assertEquals(Arrays.asList("$app_open", "$pageview"), names().subList(4, 6));
    assertEquals("app://com.example.shop/Cart", last("$pageview").getString("url"));
    assertFalse("only the first visit is new", last("$pageview").has("nv"));
    assertEquals(2, state.visits);
  }

  @Test
  public void lessThanHalfAnHourAwayIsNot() {
    openWith("Cart");
    tracker.background(at(MINUTE));
    tracker.open(at(30 * MINUTE), false, 0, Arrival.NONE);
    tracker.screen(at(30 * MINUTE + 20), "Cart", null);
    assertEquals(1, sessions());
  }

  @Test
  public void aVisitLastsADayAtMost() {
    openWith("Radio");
    long day = 24 * 60 * MINUTE;
    for (long ms = 15_000; ms <= day; ms += 15_000) tracker.engage(at(ms));
    assertEquals(1, sessions());
    sent.clear();
    tracker.engage(at(day + 15_000));
    assertEquals(Arrays.asList("$app_open", "$pageview"), names().subList(0, 2));
    assertFalse(last("$app_open").getJSONObject("pr").getBoolean("cold"));
    assertEquals("app://com.example.shop/Radio", last("$pageview").getString("url"));
  }

  @Test
  public void aClockThatWasSetBackDoesNotKeepAVisitAlive() {
    openWith("Home");
    tracker.track(new Moment(START - 10 * 24 * 60 * MINUTE, 9000), "ping", null);
    assertEquals(2, sessions());
  }

  @Test
  public void aRestartWithinHalfAnHourContinuesTheVisit() {
    openWith("Home");
    tracker.identify(at(500), "user-42", null);
    String visitor = state.visitor;
    state.save();
    launch(10 * MINUTE);
    tracker.open(at(10 * MINUTE), true, 300, Arrival.NONE);
    tracker.screen(at(10 * MINUTE + 5), "Home", null);
    assertEquals(visitor, state.visitor);
    assertEquals(1, sessions());
    assertEquals("user-42", last("$pageview").getString("i"));
    assertEquals(Arrays.asList("$app_open", "$pageview", "$identify", "$app_open", "$pageview"), names());
  }

  @Test
  public void signingOutBeginsAnotherVisitorsVisit() {
    openWith("Account");
    tracker.identify(at(100), "user-42", null);
    String visitor = state.visitor;
    sent.clear();
    tracker.reset(at(2000));
    assertEquals(Arrays.asList("$pageleave", "$app_open", "$pageview"), names());
    assertEquals(visitor, sent.get(0).visitor);
    assertNotEquals(visitor, sent.get(1).visitor);
    assertNotEquals(sent.get(0).session, sent.get(1).session);
    assertEquals("app://com.example.shop/Account", last("$pageview").getString("url"));
    assertFalse(last("$pageview").has("i"));
  }

  @Test
  public void callsWhileTheAppStartsDoNotSplitTheVisit() {
    tracker.reset(at(0));
    tracker.identify(at(5), "user-42", new JSONObject().put("plan", "pro"));
    tracker.track(at(10), "config_loaded", null);
    assertEquals("nothing before the opening", 0, sent.size());
    tracker.open(at(100), true, 420, Arrival.NONE);
    tracker.track(at(110), "first_frame", null);
    tracker.screen(at(200), "Home", null);
    assertEquals(Arrays.asList("$app_open", "$pageview", "$identify", "config_loaded", "first_frame"), names());
    assertEquals(1, sessions());
    assertEquals("pro", last("$identify").getJSONObject("pr").getString("plan"));
    assertTrue("not before its screen", last("config_loaded").getLong("t") >= last("$pageview").getLong("t"));
  }

  @Test
  public void signingOutWhileTheAppOpensDoesNotSplitTheVisitEither() {
    tracker.open(at(0), true, 420, Arrival.NONE);
    tracker.reset(at(10));
    tracker.screen(at(20), "Login", null);
    assertEquals(Arrays.asList("$app_open", "$pageview"), names());
    assertEquals(1, sessions());
  }

  @Test
  public void whatANewScreenReportsWhileItIsBuiltBelongsToIt() {
    openWith("Home");
    tracker.expectScreen();
    tracker.track(at(1000), "product_viewed", null);
    tracker.screen(at(1100), "Product", null);
    assertEquals(Arrays.asList("$pageleave", "$pageview", "product_viewed"), names().subList(2, 5));
    assertEquals(last("$pageview").getString("p"), last("product_viewed").getString("p"));
  }

  @Test
  public void eventsDoNotWaitForeverForAScreen() {
    tracker.track(at(0), "sync_finished", null);
    tracker.release(null);
    assertEquals(Collections.singletonList("sync_finished"), names());
    assertEquals("app://com.example.shop/", last("sync_finished").getString("url"));
  }

  @Test
  public void aScreenNamedBeforeTheAppIsInFrontWaits() {
    tracker.screen(at(0), "Home", null);
    assertEquals(0, sent.size());
    tracker.open(at(50), true, 0, Arrival.NONE);
    assertEquals(Arrays.asList("$app_open", "$pageview"), names());
  }

  @Test
  public void aCrashBelongsToTheScreenItHappenedOn() {
    openWith("Cart");
    tracker.lastWords(at(1010));
    Event crash = tracker.crash(at(1010), new JSONObject().put("message", "boom"));
    assertEquals(sent.get(0).session, crash.session);
    assertEquals("app://com.example.shop/Cart", json(crash).getString("url"));
    assertEquals(1000, engaged());
  }

  @Test
  public void aCrashBeforeTheFirstScreenIsReportedToo() {
    tracker.lastWords(at(100));
    assertEquals(Collections.singletonList("$app_open"), names());
    assertEquals(sent.get(0).session, tracker.crash(at(100), new JSONObject()).session);
  }

  private static Tap tap(String label) {
    return new Tap(206, 640, new Target("Button", null, "toolbar", label, 0.5f, 0.25f));
  }

  @Test
  public void impatienceIsReportedOnceWhenItIsOver() {
    openWith("Product");
    for (int i = 0; i < 4; i++) {
      tracker.tap(at(1000 + i * 200), tap("Size guide"), false);
      tracker.settleTaps(at(1000 + i * 200 + 10));
    }
    assertFalse(names().contains("$rageclick"));
    tracker.settleTaps(at(2700));
    tracker.settleTaps(at(2800));
    assertEquals(4, names().indexOf("$rageclick") - names().indexOf("$click"));
    assertEquals(names().indexOf("$rageclick"), names().lastIndexOf("$rageclick"));
    JSONObject rage = last("$rageclick").getJSONObject("pr");
    assertEquals(4, rage.getInt("clicks"));
    assertEquals("Size guide", rage.getString("text"));
    assertEquals(at(1600).wall, last("$rageclick").getLong("t"));
  }

  @Test
  public void aTapSaysWhatWasTapped() {
    openWith("Product");
    tracker.tap(at(1000), tap("Add to cart"), false);
    JSONObject props = last("$click").getJSONObject("pr");
    assertEquals("Button \"Add to cart\"", props.getString("selector"));
    assertEquals("Add to cart", props.getString("text"));
    assertEquals("Button", props.getString("tag"));
    assertEquals(206, props.getInt("x"));
    assertEquals(0.25, props.getDouble("ey"), 0.0001);
  }

  @Test
  public void withMaskedTextATapHasNoLabelAnywhere() {
    openWith("Product");
    tracker.tap(at(1000), tap("Add to cart"), true);
    assertNull(last("$click").getJSONObject("pr").opt("text"));
    assertFalse(last("$click").toString().contains("Add to cart"));
    assertEquals("#toolbar Button", last("$click").getJSONObject("pr").getString("selector"));
  }
}
