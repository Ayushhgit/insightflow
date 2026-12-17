import 'dart:math';

import 'options.dart';

/// The app's own options and the project's settings as one: whichever is stricter wins.
class Settings {
  /// [project] is the `config` object of a server reply, empty when there is none yet.
  factory Settings(InsightFlowOptions options, [Map<String, Object?> project = const {}]) {
    bool allowed(String key) => project[key] != false;
    bool demanded(String key) => project[key] == true;
    double share(String key, double own) {
      final value = project[key];
      return value is num ? min(own, value.toDouble()) : own;
    }

    return Settings._(
      captureClicks: options.captureClicks && allowed('capture_clicks'),
      captureErrors: options.captureErrors && allowed('capture_errors'),
      capturePerformance: options.capturePerformance && allowed('capture_performance'),
      captureSessions: options.captureSessions && allowed('replay_enabled'),
      maskAllInputs: options.maskAllInputs || demanded('mask_all_inputs'),
      maskAllText: options.maskAllText || demanded('mask_all_text'),
      sampleRate: share('sample_rate', options.sampleRate),
      replaySampleRate: share('replay_sample_rate', options.replaySampleRate),
      requireConsent: options.requireConsent || demanded('require_consent'),
    );
  }

  Settings._({
    required this.captureClicks,
    required this.captureErrors,
    required this.capturePerformance,
    required this.captureSessions,
    required this.maskAllInputs,
    required this.maskAllText,
    required this.sampleRate,
    required this.replaySampleRate,
    required this.requireConsent,
  });

  final bool captureClicks;
  final bool captureErrors;
  final bool capturePerformance;
  final bool captureSessions;
  final bool maskAllInputs;
  final bool maskAllText;
  final double sampleRate;
  final double replaySampleRate;
  final bool requireConsent;
}
