import 'dart:convert';
import 'dart:math';
import 'dart:ui' show Size;

import 'capture/errors.dart';
import 'clean.dart';
import 'identity.dart';
import 'ids.dart';
import 'options.dart';
import 'outbox.dart';
import 'settings.dart';

/// A screen of the app.
class ScreenView {
  const ScreenView(this.name, {this.props = const {}, this.route});

  final String name;
  final Map<String, Object?> props;

  /// What tells two screens of the same name apart: the route they belong to.
  final Object? route;

  bool isSameAs(ScreenView other) =>
      name == other.name && identical(route, other.route) && jsonEncode(props) == jsonEncode(other.props);
}

/// One showing of a screen within a session.
class _Showing {
  _Showing(this.url);

  final String url;
  final String id = randomHex(20);

  /// Time in the foreground, and how much of it has been reported.
  int activeMs = 0;
  int reportedMs = 0;
}

/// The visit: sessions, the screen that is showing, the time spent on it, and everything that happens there
/// (docs/app-protocol.md, "Sessions and time" and "Events").
///
/// Times are passed in, because what happens while the SDK is still starting is replayed once it is ready.
class Tracker {
  Tracker({
    required this.appId,
    required this.firstScreen,
    required this.options,
    required this.settings,
    required this.identity,
    required this.outbox,
    required this.window,
    required this.onEvent,
    required this.onSession,
    required this.onScreen,
  });

  final String appId;

  /// Name of the screen the app starts with, for the events before it is shown.
  final String firstScreen;

  final InsightFlowOptions options;
  Settings settings;
  final Identity identity;
  final Outbox outbox;

  /// Size of the app's window in logical pixels.
  final Size Function() window;

  /// Called after every event: there is something new to keep on the device.
  final void Function() onEvent;

  /// Called when a session begins, and when a new process continues one.
  final void Function(String session) onSession;

  /// Called with the address of every screen shown.
  final void Function(String url) onScreen;

  /// More time than this between two looks at the clock means that the device slept or that its clock was changed.
  static const int _maxStepMs = 60 * 1000;

  /// The app is in the foreground.
  bool _isOpen = false;

  /// The time up to which foreground time has been counted. Null while no time passes.
  int? _countedTo;

  ScreenView? _screen;

  /// The showing of [_screen] in the current session. Null when the session has not seen it yet.
  _Showing? _showing;

  String _campaign = '';
  String? _referrer;

  Sender get sender => (visitor: identity.visitorId, firstSeen: identity.firstSeen);

  /// The app came to the foreground. [cold]: its process has just started. [link] is the address it was opened with and
  /// [referrer] the page or app that did so.
  void open(int at, {required bool cold, int? startMs, String? link, String? referrer}) {
    if (link != null) _campaign = campaignOf(link);
    if (referrer != null) _referrer = cleanUrl(referrer);
    _isOpen = true;
    _countedTo = at;
    final fresh = identity.touch(at);
    _openSession(at, isNew: fresh || cold, {
      'cold': cold,
      if (startMs != null && settings.capturePerformance) 'start_ms': startMs,
      if (link != null) 'link': cleanUrl(link),
    });
  }

  /// The app was opened at [at], but ended before the SDK was ready. All that is left of it are its [errors].
  void failedLaunch(int at, List<AppError> errors) {
    final events = [
      for (final error in errors)
        if (_isWanted(error))
          if (_allowed(r'$exception', max(at, error.at), error.props) case final event?) event,
    ];
    if (events.isEmpty) return; // a visit with nothing in it but its start would only puzzle people
    open(at, cold: true);
    for (final event in events) {
      _keepSession(event.timestamp);
      _add(event);
    }
  }

  /// The app left the foreground. Its screen is not left: it goes on when the person comes back.
  void close(int at) {
    if (!_isOpen) return;
    report(at);
    _write(r'$app_background', at);
    _isOpen = false;
    _countedTo = null;
  }

  /// The app's window lost the focus to another one. Time stops, but the app is not left.
  void pause(int at) {
    report(at);
    _countedTo = null;
  }

  void resume(int at) {
    _countedTo = at;
    _keepSession(at);
  }

  /// [next] is showing now.
  void screen(ScreenView next, int noted) {
    final at = _notBeforeOpening(noted);
    final showing = _showing;
    if (showing != null && _screen!.isSameAs(next)) return;
    _count(at);
    if (showing != null && !_isExpired(at)) _leave(showing, at);
    _screen = next;
    _showing = null;
    _keepSession(at);
    if (_showing == null) _show(at);
  }

  /// An event of the app's own, or one that was captured.
  void event(String name, int noted, [Map<String, Object?> props = const {}]) {
    final at = _notBeforeOpening(noted);
    _keepSession(at);
    _write(name, at, props);
  }

  void error(AppError error) {
    if (_isWanted(error)) event(r'$exception', error.at, error.props);
  }

  bool _isWanted(AppError error) => error.isCall || settings.captureErrors;

  void identify(String user, int at, Map<String, Object?> traits) {
    identity.identify(user);
    event(r'$identify', at, traits);
  }

  /// The person signed out: what follows belongs to somebody else.
  void reset(int noted) {
    final at = _notBeforeOpening(noted);
    _count(at);
    if (_showing case final showing?) _leave(showing, at);
    identity.reset(at);
    identity.touch(at);
    _showing = null;
    if (_isOpen) _openSession(at, isNew: true, const {'cold': false});
  }

  /// Reports the time spent on the screen since the last report.
  void report(int at) {
    _keepSession(at);
    _count(at);
    final showing = _showing;
    if (showing == null || showing.activeMs == showing.reportedMs) return;
    _write(r'$engagement', at, {'engaged_ms': showing.activeMs - showing.reportedMs});
    showing.reportedMs = showing.activeMs;
  }

  // ------------------------------------------------------------------ sessions and screens

  /// Notes activity, and starts a new session when the last one has ended.
  void _keepSession(int at) {
    // What an app does in the background, such as finishing a song, belongs to the last visit and is not a new one.
    if (_countedTo == null || !identity.touch(at)) return;
    _countedTo = at;
    _openSession(at, isNew: true, const {'cold': false});
  }

  bool _isExpired(int at) => _countedTo != null && identity.hasExpired(at);

  /// A call made before the app was open, or while it was away, counts from the moment it opened.
  int _notBeforeOpening(int at) => max(at, _countedTo ?? at);

  /// Every session begins with `$app_open` and the screen that is showing.
  void _openSession(int at, Map<String, Object?> props, {required bool isNew}) {
    if (isNew) {
      _showing = null;
      onSession(identity.session.id);
    }
    _write(r'$app_open', at, props);
    if (_showing == null && _screen != null) _show(at);
  }

  void _show(int at) {
    final screen = _screen!;
    final showing = _showing = _Showing(screenUrl(appId, screen.name));
    final campaign = _campaign.isEmpty ? '' : '?$_campaign';
    _write(r'$pageview', at, screen.props, '${showing.url}$campaign', _referrer);
    _campaign = '';
    _referrer = null;
    onScreen(showing.url);
  }

  void _leave(_Showing showing, int at) => _write(r'$pageleave', at, {
        'engaged_ms': showing.activeMs - showing.reportedMs,
        'total_engaged_ms': showing.activeMs,
        'duration_ms': showing.activeMs,
      });

  void _count(int at) {
    final from = _countedTo;
    if (from == null || at <= from) return;
    _countedTo = at;
    _showing?.activeMs += min(at - from, _maxStepMs);
  }

  // ------------------------------------------------------------------ events

  void _write(String name, int at, [Map<String, Object?> props = const {}, String? url, String? referrer]) {
    final event = _allowed(name, at, props, url);
    if (event != null) _add(event, referrer);
  }

  /// The event as the app lets it go, or null when it must not leave the device.
  InsightFlowEvent? _allowed(String name, int at, Map<String, Object?> props, [String? url]) {
    if (options.excludeEvents.any((pattern) => _matches(pattern, name))) return null;
    final event = InsightFlowEvent(
      shorten(name, 200),
      url: url ?? _showing?.url ?? screenUrl(appId, _screen?.name ?? firstScreen),
      timestamp: at,
      props: {...props},
    );
    final beforeSend = options.beforeSend;
    if (beforeSend == null) return event;
    try {
      final changed = beforeSend(event);
      if (changed == null) return null;
      // Its time stays: the order of the visit depends on it.
      return InsightFlowEvent(changed.name, url: changed.url, timestamp: at, props: changed.props);
    } catch (_) {
      return event; // The app's own code failed. Better to keep the event than to lose it.
    }
  }

  void _add(InsightFlowEvent event, [String? referrer]) {
    final showing = _showing;
    final size = window();
    outbox.addEvent(
      sender,
      event.timestamp,
      jsonEncode({
        'u': uuid(),
        'n': event.name,
        't': event.timestamp,
        's': identity.session.id,
        if (showing != null) 'p': showing.id,
        if (identity.userId != null) 'i': identity.userId,
        'url': event.url,
        if (referrer != null) 'r': referrer,
        'dw': size.width.round(),
        'dh': size.height.round(),
        'vh': size.height.round(),
        if (identity.session.number == 1) 'nv': 1,
        'pr': limitProps(jsonProps(event.props)),
      }),
    );
    onEvent();
  }

  static bool _matches(Pattern pattern, String name) =>
      pattern is String ? pattern == name : pattern.allMatches(name).isNotEmpty;
}
