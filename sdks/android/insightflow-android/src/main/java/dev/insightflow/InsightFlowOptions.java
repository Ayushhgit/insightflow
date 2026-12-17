package dev.insightflow;

import androidx.annotation.NonNull;

/**
 * Options for {@link InsightFlow#start}. The project's settings on the dashboard can switch the same things off: whichever of
 * the two records less wins.
 *
 * <pre>{@code new InsightFlowOptions().requireConsent(true).maskAllText(true)}</pre>
 */
public final class InsightFlowOptions {
  boolean captureScreens = true;
  boolean captureClicks = true;
  boolean captureErrors = true;
  boolean capturePerformance = true;
  boolean captureSessions = true;
  boolean maskAllInputs = true;
  boolean maskAllText;
  boolean maskWebViews = true;
  boolean requireConsent;
  boolean allProcesses;
  boolean debug;
  double sampleRate = 1;

  /** Names screens after activities and fragments. Without this, only {@link InsightFlow#screen} reports them. */
  @NonNull
  public InsightFlowOptions captureScreens(boolean on) {
    captureScreens = on;
    return this;
  }

  /** Reports taps, with the label of what was tapped. */
  @NonNull
  public InsightFlowOptions captureClicks(boolean on) {
    captureClicks = on;
    return this;
  }

  /** Reports uncaught exceptions. */
  @NonNull
  public InsightFlowOptions captureErrors(boolean on) {
    captureErrors = on;
    return this;
  }

  /** Measures how long the app takes to start. */
  @NonNull
  public InsightFlowOptions capturePerformance(boolean on) {
    capturePerformance = on;
    return this;
  }

  /** Takes pictures of the app, for session replay and as the background of heatmaps. */
  @NonNull
  public InsightFlowOptions captureSessions(boolean on) {
    captureSessions = on;
    return this;
  }

  /** Covers text inputs that have content. Passwords are covered even when this is off. */
  @NonNull
  public InsightFlowOptions maskAllInputs(boolean on) {
    maskAllInputs = on;
    return this;
  }

  /** Covers all text in pictures, and reports taps without labels. */
  @NonNull
  public InsightFlowOptions maskAllText(boolean on) {
    maskAllText = on;
    return this;
  }

  /** Covers web views, whose inputs the SDK can't see. On unless you turn it off. */
  @NonNull
  public InsightFlowOptions maskWebViews(boolean on) {
    maskWebViews = on;
    return this;
  }

  /** Stores and sends nothing until {@link InsightFlow#setConsent setConsent(true)}. */
  @NonNull
  public InsightFlowOptions requireConsent(boolean on) {
    requireConsent = on;
    return this;
  }

  /** Share of installs that are tracked, from 0 to 1. */
  @NonNull
  public InsightFlowOptions sampleRate(double rate) {
    sampleRate = rate;
    return this;
  }

  /** Also tracks activities that run in other processes of the app, each process with visits of its own. */
  @NonNull
  public InsightFlowOptions allProcesses(boolean on) {
    allProcesses = on;
    return this;
  }

  /** Writes what the SDK does to logcat, under the tag InsightFlow. */
  @NonNull
  public InsightFlowOptions debug(boolean on) {
    debug = on;
    return this;
  }

  InsightFlowOptions copy() {
    InsightFlowOptions copy = new InsightFlowOptions();
    copy.captureScreens = captureScreens;
    copy.captureClicks = captureClicks;
    copy.captureErrors = captureErrors;
    copy.capturePerformance = capturePerformance;
    copy.captureSessions = captureSessions;
    copy.maskAllInputs = maskAllInputs;
    copy.maskAllText = maskAllText;
    copy.maskWebViews = maskWebViews;
    copy.requireConsent = requireConsent;
    copy.allProcesses = allProcesses;
    copy.debug = debug;
    copy.sampleRate = sampleRate;
    return copy;
  }
}
