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
    for (Event event : sent) names.add(json(event).optString("n"));
    return names;
  }

  private static JSONObject json(Event event) {
    return Json.parse(event.json);
  }

  private JSONObject last(String name) {
    for (int i = sent.size() - 1; i >= 0; i--) if (json(sent.get(i)).optString("n").equals(name)) return json(sent.get(i));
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
    JSONObject open = last("$app_open").optJSONObject("pr");
    assertTrue(open.optBoolean("cold"));
    assertEquals(420, open.optInt("start_ms"));
    JSONObject view = last("$pageview");
    assertEquals("app://com.example.shop/Product%20details", view.optString("url"));
    assertEquals(1, view.optInt("nv"));
    assertEquals(412, view.optInt("dw"));
    assertEquals(915, view.optInt("dh"));
    assertTrue(view.optString("s").matches(Long.toString(START, 36) + "-[0-9a-f]{12}"));
  }

  @Test
  public void aLinkFillsTheTrafficSource() {
    tracker.open(at(0), true, 0, new Arrival("https://shop.example/sale", "android-app://com.whatsapp", "utm_source=mail"));
    tracker.screen(at(10), "Home", null);
    assertEquals("https://shop.example/sale", last("$app_open").optJSONObject("pr").optString("link"));
    assertFalse(last("$app_open").optJSONObject("pr").has("start_ms"));
    assertEquals("app://com.example.shop/Home?utm_source=mail", last("$pageview").optString("url"));
    assertEquals("android-app://com.whatsapp", last("$pageview").optString("r"));
    tracker.screen(at(500), "Sale", null);
    assertEquals("app://com.example.shop/Sale", last("$pageview").optString("url"));
    assertFalse(last("$pageview").has("r"));
  }

  @Test
  public void anotherScreenEndsTheOneBefore() {
    openWith("Home");
    tracker.engage(at(1010));
    tracker.screen(at(3010), "Cart", null);
    assertEquals(Arrays.asList("$app_open", "$pageview", "$engagement", "$pageleave", "$pageview"), names());
    JSONObject leave = last("$pageleave");
    assertEquals("app://com.example.shop/Home", leave.optString("url"));
    assertEquals(2000, leave.optJSONObject("pr").optInt("engaged_ms"));
    assertEquals(3000, leave.optJSONObject("pr").optInt("total_engaged_ms"));
    assertEquals(3000, leave.optJSONObject("pr").optInt("duration_ms"));
    assertNotEquals(leave.optString("p"), last("$pageview").optString("p"));
  }

  @Test
  public void theSameScreenAgainIsNotAnotherView() {
    openWith("Home");
    tracker.screen(at(2000), "Home", null);
    tracker.screen(at(3000), "Home", new JSONObject());
    assertEquals(Arrays.asList("$app_open", "$pageview"), names());
    tracker.screen(at(4000), "Home", Json.of("tab", "new"));
    assertEquals("new", last("$pageview").optJSONObject("pr").optString("tab"));
  }

  @Test
  public void timeAwayDoesNotCount() {
    openWith("Home");
    tracker.background(at(5010));
    assertEquals(Arrays.asList("$app_open", "$pageview", "$engagement", "$app_background"), names());
    tracker.open(at(11_000), false, 0, Arrival.NONE);
    tracker.screen(at(11_050), "Home", null);
    assertEquals("coming back is not another view", 1, names().lastIndexOf("$pageview"));
    assertEquals(false, last("$app_open").optJSONObject("pr").opt("cold"));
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
    assertEquals("app://com.example.shop/Cart", last("$pageview").optString("url"));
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
    assertEquals(false, last("$app_open").optJSONObject("pr").opt("cold"));
    assertEquals("app://com.example.shop/Radio", last("$pageview").optString("url"));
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
    assertEquals("user-42", last("$pageview").optString("i"));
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
    assertEquals("app://com.example.shop/Account", last("$pageview").optString("url"));
    assertFalse(last("$pageview").has("i"));
  }

  @Test
  public void callsWhileTheAppStartsDoNotSplitTheVisit() {
    tracker.reset(at(0));
    tracker.identify(at(5), "user-42", Json.of("plan", "pro"));
    tracker.track(at(10), "config_loaded", null);
    assertEquals("nothing before the opening", 0, sent.size());
    tracker.open(at(100), true, 420, Arrival.NONE);
    tracker.track(at(110), "first_frame", null);
    tracker.screen(at(200), "Home", null);
    assertEquals(Arrays.asList("$app_open", "$pageview", "$identify", "config_loaded", "first_frame"), names());
    assertEquals(1, sessions());
    assertEquals("pro", last("$identify").optJSONObject("pr").optString("plan"));
    assertTrue("not before its screen", last("config_loaded").optLong("t") >= last("$pageview").optLong("t"));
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
    assertEquals(last("$pageview").optString("p"), last("product_viewed").optString("p"));
  }

  @Test
  public void eventsDoNotWaitForeverForAScreen() {
    tracker.track(at(0), "sync_finished", null);
    tracker.release(null);
    assertEquals(Collections.singletonList("sync_finished"), names());
    assertEquals("app://com.example.shop/", last("sync_finished").optString("url"));
  }

  @Test
  public void theOpeningIsNeverDatedAfterTheFirstScreen() {
    tracker.screen(at(0), "Home", null);
    assertEquals("named before the app is in front", 0, sent.size());
    tracker.open(at(50), true, 0, Arrival.NONE);
    assertEquals(Arrays.asList("$app_open", "$pageview"), names());
    assertEquals(at(50).wall, last("$app_open").optLong("t"));
    assertTrue(last("$app_open").optLong("t") <= last("$pageview").optLong("t"));
    assertTrue(last("$app_open").optString("s").startsWith(Long.toString(at(50).wall, 36) + "-"));
  }

  @Test
  public void aCrashBelongsToTheScreenItHappenedOn() {
    openWith("Cart");
    tracker.lastWords(at(1010), at(-400));
    Event crash = tracker.crash(at(1010), Json.of("message", "boom"));
    assertEquals(sent.get(0).session, crash.session);
    assertEquals("app://com.example.shop/Cart", json(crash).optString("url"));
    assertEquals(1000, engaged());
  }

  /** The app crashes right after its process was made, and is opened again after this time. */
  private void crashAtLaunch(long openedAgain) {
    tracker.track(at(90), "config_loaded", null);
    tracker.lastWords(at(100), at(0));
    sent.add(tracker.crash(at(100), Json.of("message", "boom", "fatal", true)));
    state.save();
    launch(openedAgain);
    tracker.open(at(openedAgain), true, 300, Arrival.NONE);
    tracker.screen(at(openedAgain + 5), "Home", null);
    assertEquals(Arrays.asList("$app_open", "config_loaded", "$exception", "$app_open", "$pageview"), names());
  }

  @Test
  public void aCrashAtLaunchIsPartOfTheVisitThatFollowsSoon() {
    crashAtLaunch(10 * MINUTE);
    assertEquals(1, sessions());
    assertEquals(true, json(sent.get(0)).optJSONObject("pr").opt("cold"));
    assertEquals("the opening comes first", at(0).wall, sent.get(0).time);
    assertEquals("with its own time", at(90).wall, sent.get(1).time);
    assertEquals("with its own time", at(100).wall, last("$exception").optLong("t"));
  }

  @Test
  public void orAVisitOfItsOwn() {
    crashAtLaunch(31 * MINUTE);
    assertEquals(2, sessions());
    assertEquals(sent.get(0).session, sent.get(2).session);
    assertNotEquals(sent.get(2).session, sent.get(3).session);
  }

  @Test
  public void aCrashInTheBackgroundLongAfterTheStartIsOneVisitToo() {
    tracker.lastWords(at(120 * MINUTE), at(0));
    Event crash = tracker.crash(at(120 * MINUTE), new JSONObject());
    assertEquals(Collections.singletonList("$app_open"), names());
    assertEquals(sent.get(0).session, crash.session);
    assertEquals(crash.time, sent.get(0).time);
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
    JSONObject rage = last("$rageclick").optJSONObject("pr");
    assertEquals(4, rage.optInt("clicks"));
    assertEquals("Size guide", rage.optString("text"));
    assertEquals(at(1600).wall, last("$rageclick").optLong("t"));
  }

  @Test
  public void aTapSaysWhatWasTapped() {
    openWith("Product");
    tracker.tap(at(1000), tap("Add to cart"), false);
    JSONObject props = last("$click").optJSONObject("pr");
    assertEquals("Button \"Add to cart\"", props.optString("selector"));
    assertEquals("Add to cart", props.optString("text"));
    assertEquals("Button", props.optString("tag"));
    assertEquals(206, props.optInt("x"));
    assertEquals(0.25, props.optDouble("ey"), 0.0001);
  }

  @Test
  public void withMaskedTextATapHasNoLabelAnywhere() {
    openWith("Product");
    tracker.tap(at(1000), tap("Add to cart"), true);
    assertNull(last("$click").optJSONObject("pr").opt("text"));
    assertFalse(last("$click").toString().contains("Add to cart"));
    assertEquals("#toolbar Button", last("$click").optJSONObject("pr").optString("selector"));
  }
}
