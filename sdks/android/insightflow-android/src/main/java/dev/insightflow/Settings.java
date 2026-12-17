package dev.insightflow;

import org.json.JSONObject;

/** What may be recorded: the stricter of the app's own options and the project's settings. Never changes once made. */
final class Settings {
  final boolean clicks;
  final boolean errors;
  final boolean performance;
  final boolean replay;
  final boolean maskInputs;
  final boolean maskText;
  final boolean maskWebViews;
  final boolean requireConsent;
  final double sampleRate;
  final double replayRate;

  /** @param project the "config" object of a server reply, or null when there has been none */
  Settings(InsightFlowOptions app, JSONObject project) {
    JSONObject p = project == null ? new JSONObject() : project;
    clicks = app.captureClicks && p.optBoolean("capture_clicks", true);
    errors = app.captureErrors && p.optBoolean("capture_errors", true);
    performance = app.capturePerformance && p.optBoolean("capture_performance", true);
    replay = app.captureSessions && p.optBoolean("replay_enabled", true);
    maskInputs = app.maskAllInputs || p.optBoolean("mask_all_inputs", true);
    maskText = app.maskAllText || p.optBoolean("mask_all_text", false);
    maskWebViews = app.maskWebViews;
    requireConsent = app.requireConsent || p.optBoolean("require_consent", false);
    sampleRate = Math.min(app.sampleRate, p.optDouble("sample_rate", 1));
    replayRate = p.optDouble("replay_sample_rate", 1);
  }
}
