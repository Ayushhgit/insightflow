package dev.insightflow;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONObject;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

/** The small decisions: sampling, settings, impatience, names, properties, error reports and what is remembered. */
public class RulesTest {
  @Rule public final TemporaryFolder folder = new TemporaryFolder();

  @Test
  public void samplingIsFnv1a() {
    assertEquals(0x811c9dc5L / 4294967295.0, Sampling.unit(""), 0);
    assertEquals(0xe40c292cL / 4294967295.0, Sampling.unit("a"), 0);
    assertEquals(0xbf9cf968L / 4294967295.0, Sampling.unit("foobar"), 0);
  }

  @Test
  public void aSampleHasAboutTheSizeItShould() {
    int in = 0;
    for (int i = 0; i < 10_000; i++) if (Sampling.unit(Ids.uuid()) < 0.25) in++;
    assertEquals(2500, in, 300);
  }

  @Test
  public void idsHaveTheShapeTheServerAccepts() {
    assertTrue(Ids.uuid().matches("[A-Za-z0-9_.:-]{8,64}"));
    assertTrue(Ids.session(1_765_432_100_000L).matches("[0-9a-z]{8}-[0-9a-f]{12}"));
  }

  @Test
  public void theStricterSettingWins() {
    JSONObject project = new JSONObject("{\"capture_clicks\":false,\"mask_all_text\":true,\"sample_rate\":0.5,"
        + "\"require_consent\":true,\"replay_sample_rate\":0.1}");
    Settings settings = new Settings(new InsightFlowOptions().captureErrors(false).sampleRate(0.2), project);
    assertFalse(settings.clicks);
    assertFalse(settings.errors);
    assertTrue(settings.performance);
    assertTrue(settings.maskText);
    assertTrue(settings.maskInputs);
    assertTrue(settings.requireConsent);
    assertEquals(0.2, settings.sampleRate, 0);
    assertEquals(0.1, settings.replayRate, 0);

    Settings other = new Settings(new InsightFlowOptions().maskAllInputs(false).maskAllText(true),
        new JSONObject("{\"mask_all_inputs\":false,\"mask_all_text\":false,\"replay_enabled\":false}"));
    assertFalse(other.maskInputs);
    assertTrue(other.maskText);
    assertFalse(other.replay);
  }

  @Test
  public void withoutAnAnswerFromTheServerTheDefaultsApply() {
    Settings settings = new Settings(new InsightFlowOptions(), null);
    assertTrue(settings.clicks && settings.errors && settings.replay && settings.maskInputs && settings.maskWebViews);
    assertFalse(settings.maskText || settings.requireConsent);
    assertEquals(1, settings.sampleRate, 0);
    assertEquals(1, settings.replayRate, 0);
  }

  @Test
  public void impatienceIsThreeTapsOnOneSpotWithinASecond() {
    RageTaps taps = new RageTaps();
    for (int i = 0; i < 3; i++) taps.tap(5000 + i * 400, 100 + i, 100);
    assertEquals(3, taps.end());
    for (int i = 0; i < 3; i++) taps.tap(9000 + i * 600, 100, 100);
    assertEquals("too slow", 0, taps.end());
    for (int i = 0; i < 3; i++) taps.tap(20_000 + i * 100, 100 + i * 40, 100);
    assertEquals("too far apart", 0, taps.end());
    for (int i = 0; i < 5; i++) taps.tap(30_000 + i * 100, 100, 100);
    assertEquals("a tap elsewhere ends it", 5, taps.tap(30_600, 300, 100));
    assertFalse(taps.over(31_000));
    assertTrue(taps.over(31_600));
  }

  @Test
  public void screensAreNamedAfterTheirClasses() {
    assertEquals("Rules", ScreenNames.of(RulesTest.class, "Test"));
    assertEquals("RulesTest", ScreenNames.of(RulesTest.class, "Activity"));
    assertEquals("Entry", ScreenNames.of(Map.Entry.class, "Activity"));
  }

  @Test
  public void destinationsAreNamedAfterTheirPattern() {
    assertEquals("cart", NavigationScreens.ofRoute("cart"));
    assertEquals("user/[id]", NavigationScreens.ofRoute("user/{id}?tab={tab}"));
    assertEquals("Product", NavigationScreens.ofRoute("com.example.shop.Product/{id}"));
    assertEquals("Profile", NavigationScreens.ofRoute("com.example.shop.Routes$Profile?id={id}"));
    assertEquals("v1.2/about", NavigationScreens.ofRoute("v1.2/about"));
    assertEquals("Product", NavigationScreens.ofId("productFragment"));
    assertEquals("Product_details", NavigationScreens.ofId("nav_product_details_fragment"));
    assertEquals("Home", NavigationScreens.ofId("navigation_home"));
  }

  @Test
  public void propertiesAreCopiedWhenTheyAreGiven() {
    Map<String, Object> props = new HashMap<>();
    List<Object> list = new ArrayList<>(Arrays.asList(1, "two", null));
    props.put("items", 1);
    props.put("total", 180.5);
    props.put("list", list);
    props.put("sizes", new int[] {4, 5});
    props.put("nested", Collections.singletonMap("a", true));
    props.put("nan", Double.NaN);
    props.put("type", Thread.State.NEW);
    JSONObject json = Json.from(props);
    list.clear();
    assertEquals(1, json.getInt("items"));
    assertEquals(180.5, json.getDouble("total"), 0);
    assertEquals(3, json.getJSONArray("list").length());
    assertEquals(5, json.getJSONArray("sizes").getInt(1));
    assertTrue(json.getJSONObject("nested").getBoolean("a"));
    assertFalse(json.has("nan"));
    assertEquals("NEW", json.getString("type"));
    assertNull(Json.from(Collections.<String, Object>emptyMap()));
  }

  @Test
  public void propertiesThatAreTooLargeOrEndlessAreCut() {
    Map<String, Object> props = new HashMap<>();
    props.put("text", new String(new char[20_000]).replace('\0', 'x'));
    assertEquals("{\"_truncated\":true}", Json.from(props).toString());

    Object deep = "deepest";
    for (int i = 0; i < 50; i++) deep = Collections.singletonList(deep);
    props.put("text", deep);
    assertTrue(Json.from(props).toString().startsWith("{\"text\":[[[[[["));
  }

  @Test
  public void anErrorReportSaysWhatAndWhere() {
    JSONObject report = ErrorReport.of(new IllegalStateException("Cart total is not a number"), true, null);
    assertEquals("IllegalStateException: Cart total is not a number", report.getString("message"));
    assertTrue(report.getString("source"), report.getString("source").startsWith("RulesTest.java:"));
    assertTrue(report.getString("stack").startsWith("java.lang.IllegalStateException: Cart total is not a number\n  at "));
    assertTrue(report.getBoolean("fatal"));
  }

  @Test
  public void aCaughtErrorIsNotFatalAndKeepsTheAppsProperties() {
    JSONObject props = new JSONObject().put("orderId", 7).put("message", "mine").put("fatal", true);
    JSONObject report = ErrorReport.of(new RuntimeException("theirs"), false, props);
    assertEquals(7, report.getInt("orderId"));
    assertEquals("RuntimeException: theirs", report.getString("message"));
    assertFalse(report.has("fatal"));
  }

  @Test
  public void theReasonIsMoreInterestingThanItsWrapping() {
    Throwable cause = new IllegalArgumentException("No such coffee");
    RuntimeException wrapper = new RuntimeException("Unable to start activity: " + cause, cause);
    wrapper.setStackTrace(new StackTraceElement[] {
      new StackTraceElement("android.app.ActivityThread", "performLaunchActivity", "ActivityThread.java", 4280),
    });
    assertEquals("IllegalArgumentException: No such coffee", ErrorReport.of(wrapper, true, null).getString("message"));

    JSONObject own = ErrorReport.of(new RuntimeException("Checkout failed", cause), true, null);
    assertEquals("RuntimeException: Checkout failed", own.getString("message"));
    assertTrue(own.getString("stack").contains("\nCaused by: java.lang.IllegalArgumentException: No such coffee\n  at "));
  }

  @Test
  public void longStacksAreCut() {
    StackTraceElement[] stack = new StackTraceElement[1000];
    Arrays.fill(stack, new StackTraceElement("com.example.Recursion", "again", "Recursion.java", 12));
    StackOverflowError error = new StackOverflowError();
    error.setStackTrace(stack);
    JSONObject report = ErrorReport.of(error, true, null);
    assertEquals("StackOverflowError", report.getString("message"));
    assertEquals("Recursion.java:12", report.getString("source"));
    assertEquals(2000, report.getString("stack").length());
  }

  @Test
  public void theAnswerToTheConsentQuestionIsAllThatStays() {
    File file = new File(folder.getRoot(), "state");
    State state = new State(file);
    assertNull(state.consent);
    new Identity(state, 1000).touch(1000);
    state.user = "user-42";
    state.consent = false;
    state.forget();
    state.save();
    State after = new State(file);
    assertEquals(Boolean.FALSE, after.consent);
    assertNull(after.visitor);
    assertNull(after.user);
    assertNull(after.session);
  }

  @Test
  public void anotherProcessSharesTheVisitorButNotTheVisit() {
    State main = new State(new File(folder.getRoot(), "main"));
    new Identity(main, 1000).touch(1000);
    main.user = "user-42";
    main.consent = true;
    State other = new State(new File(folder.getRoot(), "other"));
    other.adopt(main);
    assertEquals(main.visitor, other.visitor);
    assertEquals("user-42", other.user);
    assertEquals(Boolean.TRUE, other.consent);
    assertNull(other.session);
    new Identity(other, 2000).touch(2000);
    String own = other.session;
    other.adopt(main);
    assertEquals("the same visitor, so its own visit goes on", own, other.session);
  }
}
