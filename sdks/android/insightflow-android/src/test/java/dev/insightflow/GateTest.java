package dev.insightflow;

import static org.junit.Assert.assertEquals;

import dev.insightflow.Gate.Phase;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import org.junit.Test;

/** What becomes of calls and events as long as it isn't clear whether anything may be recorded. */
public class GateTest {
  private static final long HOUR = 60 * 60_000;

  private final List<String> done = new ArrayList<>();
  private final Gate gate = new Gate(() -> {});

  private static Moment at(long ms) {
    return new Moment(ms, ms);
  }

  private void submit(boolean asked, long ms, String what) {
    gate.submit(asked, at(ms), when -> done.add(what + " at " + when.wall));
  }

  @Test
  public void whileTheSdkStartsEverythingWaitsAndKeepsItsTime() {
    submit(false, 10, "open");
    submit(true, 20, "track");
    assertEquals(0, done.size());
    gate.enter(Phase.ON, at(5000));
    submit(true, 6000, "track");
    assertEquals(Arrays.asList("open at 10", "track at 20", "track at 6000"), done);
  }

  @Test
  public void whatWaitedLongForConsentIsDatedWhenItWasGiven() {
    submit(false, 10, "open");
    submit(true, 20, "identify");
    gate.enter(Phase.WAITING, at(100));
    submit(true, 3 * HOUR, "track");
    submit(false, 3 * HOUR, "tap");
    assertEquals(0, done.size());
    gate.enter(Phase.STARTING, at(5 * HOUR)); // now the project's settings are asked for
    submit(true, 5 * HOUR + 10, "flush");
    gate.enter(Phase.ON, at(5 * HOUR + 400));
    assertEquals(Arrays.asList("identify at 18000000", "track at 18000000", "flush at 18000010"), done);
  }

  @Test
  public void whatWaitedForConsentForAMomentKeepsItsTime() {
    gate.enter(Phase.WAITING, at(0));
    submit(true, 1000, "identify");
    submit(true, 2000, "track");
    gate.enter(Phase.ON, at(31_000));
    assertEquals(Arrays.asList("identify at 1000", "track at 2000"), done);
  }

  @Test
  public void whenTheUserRefusesNothingIsKept() {
    gate.enter(Phase.WAITING, at(0));
    submit(true, 10, "track");
    gate.enter(Phase.OFF, at(20));
    submit(true, 30, "track");
    gate.enter(Phase.ON, at(40));
    assertEquals(Collections.emptyList(), done);
  }

  @Test
  public void aStepThatFailsDoesNotHoldUpTheNext() {
    gate.submit(true, at(0), when -> {
      throw new IllegalStateException();
    });
    submit(true, 10, "track");
    gate.enter(Phase.ON, at(20));
    assertEquals(Collections.singletonList("track at 10"), done);
  }
}
