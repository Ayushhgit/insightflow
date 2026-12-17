import 'package:flutter/foundation.dart';

/// An event on its way to the server, as [InsightFlowOptions.beforeSend] sees it.
class InsightFlowEvent {
  /// Creates an event. The SDK does this; an app only needs it in tests of its own `beforeSend`.
  InsightFlowEvent(this.name, {required this.url, required this.timestamp, required this.props});

  /// The event's name. Names of automatic events start with `$`.
  final String name;

  /// When it happened, in milliseconds since the epoch.
  final int timestamp;

  /// The screen it happened on, as `app://{bundle id}/{screen name}`.
  String url;

  /// Its properties. Change them, or put another map in their place.
  Map<String, Object?> props;
}

/// Looks at an event before it is queued. Returns it, changed or not, or null to drop it.
typedef InsightFlowBeforeSend = InsightFlowEvent? Function(InsightFlowEvent event);

/// What the SDK records. The project's settings in the dashboard apply too, and the stricter of the two wins.
@immutable
class InsightFlowOptions {
  /// Creates options; everything is optional.
  const InsightFlowOptions({
    this.captureClicks = true,
    this.captureErrors = true,
    this.capturePerformance = true,
    this.captureSessions = true,
    this.maskAllInputs = true,
    this.maskAllText = false,
    this.sampleRate = 1,
    this.replaySampleRate = 1,
    this.requireConsent = false,
    this.excludeEvents = const [],
    this.beforeSend,
    this.sessionTimeoutMinutes = 30,
    this.debug = false,
  });

  /// Record taps and rage taps.
  final bool captureClicks;

  /// Record uncaught errors.
  final bool captureErrors;

  /// Record how long the app takes to start.
  final bool capturePerformance;

  /// Take pictures of the screens, for heatmaps and session replay.
  final bool captureSessions;

  /// Cover every text field that has content in pictures. When this is false here and in the project's settings, only
  /// passwords, payment details, email addresses and phone numbers are covered.
  final bool maskAllInputs;

  /// Cover all text in pictures, and send taps without the label of what was tapped.
  final bool maskAllText;

  /// The share of installs to track, from 0 to 1. An install is either always or never tracked.
  final double sampleRate;

  /// The share of sessions to take pictures of, from 0 to 1.
  final double replaySampleRate;

  /// Store and send nothing until `InsightFlow.setConsent(true)` is called.
  final bool requireConsent;

  /// Events to drop: a String matches the whole name, a RegExp any part of it.
  final List<Pattern> excludeEvents;

  /// Looks at every event before it is queued; see [InsightFlowBeforeSend].
  final InsightFlowBeforeSend? beforeSend;

  /// A new session starts after this many minutes without activity.
  final int sessionTimeoutMinutes;

  /// Print what the SDK does to the console.
  final bool debug;
}
