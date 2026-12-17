import 'dart:async';
import 'dart:typed_data';

import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';
import 'package:http/http.dart' as http;

import 'api.dart';
import 'capture/errors.dart';
import 'capture/fingers.dart';
import 'capture/rage.dart';
import 'capture/screens.dart';
import 'capture/tap_target.dart';
import 'clean.dart';
import 'device/about.dart';
import 'device/platform.dart';
import 'identity.dart';
import 'ids.dart';
import 'launch.dart';
import 'options.dart';
import 'outbox.dart';
import 'project.dart';
import 'replay/camera.dart';
import 'replay/recorder.dart';
import 'settings.dart';
import 'store.dart';
import 'tracker.dart';

enum _Phase {
  /// `start` has not been called.
  idle,

  /// Waiting for the first frame, then reading what is on the device and asking for the project's settings.
  starting,

  /// Everything is ready except the person's consent.
  waiting,
  tracking,

  /// Not tracked: consent refused, not in the sample, or a project that does not exist.
  off,
}

/// Starts the SDK and connects its parts: what happens in the app comes in here and goes to the [Tracker] and the
/// [Recorder].
///
/// Nothing in here may throw into the app or hold it up, so every way in goes through [_safely].
class Client with WidgetsBindingObserver {
  Client({http.Client? httpClient, int Function()? now, this.worksInTests = false})
      : _http = httpClient,
        _now = now ?? _systemClock;

  /// The one the app uses.
  static Client instance = Client();

  static const Duration _heartbeat = Duration(seconds: 15);
  static const int _maxQueuedCalls = 200;
  static const int _maxRecordedBytes = 8 * 1024 * 1024;
  static const int _linkMaxAgeMs = 10 * 1000;

  final http.Client? _http;

  /// Milliseconds since the epoch.
  final int Function() _now;

  /// Under `flutter test` the SDK does nothing, except in its own tests.
  final bool worksInTests;

  /// Key of the boundary around the app, once `InsightFlowApp` is on the screen.
  GlobalKey? window;

  InsightFlowOptions _options = const InsightFlowOptions();
  late String _projectKey;
  late Api _api;
  late Launch _launch;
  _Phase _phase = _Phase.idle;

  /// What the app did before the SDK was ready.
  final List<void Function(Tracker tracker)> _queued = [];

  bool? _consent;
  Store? _store;
  About? _about;
  Project? _project;
  Outbox? _outbox;
  Tracker? _tracker;

  bool _isVisible = true;
  String? _link;
  int _linkAt = 0;
  bool _seesFrames = false;
  Timer? _beat;
  Timer? _saving;

  final Camera _camera = Camera();

  late final Errors errors = Errors(
    now: _now,
    onError: (props, at) {
      _do((tracker) {
        if (tracker.settings.captureErrors) tracker.event(r'$exception', at, props);
      });
      _save(); // before anything else can go wrong
    },
  );

  late final Screens screens = Screens(
    now: _now,
    onScreen: (screen, at) {
      _rage.finish();
      _do((tracker) => tracker.screen(screen, at));
    },
  );

  late final RageTaps _rage = RageTaps(
    onRage: (tap, taps, at) => _do((tracker) {
      if (tracker.settings.captureClicks) tracker.event(r'$rageclick', at, {...tap, 'clicks': taps});
    }),
  );

  late final Fingers _fingers = Fingers(now: _now, onTap: _onTap, onDrag: (points, at) => _recorder.drag(points, at));

  late final Recorder _recorder = Recorder(
    now: _now,
    takePicture: _takePicture,
    isMoving: () => _fingers.areDown || SchedulerBinding.instance.transientCallbackCount > 0,
    nextNumber: (session) {
      final identity = _tracker?.identity;
      return identity != null && identity.session.id == session ? identity.takeFrameNumber() : null;
    },
    send: _sendFrame,
    log: _log,
  );

  static int _systemClock() => DateTime.now().millisecondsSinceEpoch;

  String? get visitorId => _tracker?.identity.visitorId;

  String? get sessionId => _tracker?.identity.session.id;

  // ------------------------------------------------------------------ start

  void start({required String projectId, required String apiHost, required InsightFlowOptions options}) => _safely(() {
        if (_phase != _Phase.idle || (inFlutterTest && !worksInTests)) return;
        _options = options;
        _phase = _Phase.starting;
        _projectKey = projectId;
        _api = Api(apiHost, client: _http);
        _launch = Launch(now: _now);
        WidgetsFlutterBinding.ensureInitialized().addObserver(this);
        if (options.captureErrors) errors.listen();
        // Nothing more until the app is on the screen: that must not have to wait.
        _launch.begin(() {
          if (options.captureErrors) errors.listen(); // the app may have set its own handlers since
          unawaited(_load());
        });
      });

  Future<void> _load() async {
    try {
      final store = _store ??= await Store.open();
      final about = _about ??= await About.read();
      final project = _project ??= Project(_projectKey, _api, store, _now);
      final saved = store.read(Store.consent);
      _consent ??= saved == null ? null : saved == '1';
      if (_consent == false) return _refuse(store, isNews: saved != '0');
      if (_options.requireConsent && _consent != true) return _wait();

      final fromServer = await project.load();
      if (_consent == false) return _refuse(store);
      if (fromServer == null) return _turnOff('there is no project with this key');
      final settings = Settings(_options, fromServer);
      if (settings.requireConsent && _consent != true) return _wait();
      if (_phase == _Phase.starting || _phase == _Phase.waiting) _track(store, about, project, settings);
    } catch (error) {
      _turnOff('could not start: $error');
    }
  }

  void _wait() {
    _log('waiting for consent');
    _phase = _Phase.waiting;
  }

  void _track(Store store, About about, Project project, Settings settings) {
    final identity = Identity(store, now: _now(), idleMs: _options.sessionTimeoutMinutes * 60 * 1000);
    if (unitOf(identity.visitorId) >= settings.sampleRate) return _turnOff('this install is not in the sample');
    if (_consent == true) unawaited(store.write(Store.consent, '1'));
    project.save();
    final outbox = _outbox = Outbox(
      post: _api.post,
      head: _head,
      now: _now,
      onReply: (reply) => _safely(() => _onReply(reply)),
    )..restore(store.read(Store.queue));
    final tracker = _tracker = Tracker(
      appId: about.appId,
      firstScreen: screens.current?.name ?? '',
      options: _options,
      settings: settings,
      identity: identity,
      outbox: outbox,
      window: windowSize,
      onEvent: () => _saving ??= Timer(const Duration(seconds: 1), () => _safely(_save)),
      onSession: _onSession,
      onScreen: _recorder.screen,
    );
    // With consent just given, the visit starts now. What came before it is nobody's business.
    final hasWaited = _phase == _Phase.waiting;
    final openedAt = hasWaited ? _now() : _launch.openedAt;
    _phase = _Phase.tracking;
    _log('tracking ${about.appId}, visitor ${identity.visitorId}');
    tracker.open(openedAt, cold: true, startMs: _launch.startMs, link: _linkAtLaunch(), referrer: referrer);
    final screen = screens.current;
    if (hasWaited && screen != null) tracker.screen(screen, openedAt);
    final calls = [..._queued];
    _queued.clear();
    for (final call in calls) {
      _safely(() => call(tracker));
    }
    if (_phase != _Phase.tracking) return; // one of the calls was reset(), and the new visitor is not in the sample
    if (_isVisible) {
      _startBeat();
    } else {
      _recorder.pause();
    }
    if (screen == null) _findFirstScreen();
    _save();
    unawaited(outbox.flush());
  }

  String? _linkAtLaunch() {
    final link = _link ?? openedUrl;
    _link = null;
    return link ?? _asLink(WidgetsBinding.instance.platformDispatcher.defaultRouteName);
  }

  /// Other addresses are routes of the app itself, or hold nothing but data, such as `mailto:`.
  static String? _asLink(String address) => address.contains('://') ? address : null;

  /// An app without an observer still has a first screen. One with an observer has reported it by now, unless its
  /// router takes a moment.
  void _findFirstScreen() {
    final at = _now();
    Timer(const Duration(seconds: 1), () {
      final root = WidgetsBinding.instance.rootElement;
      if (root != null) _safely(() => screens.findFirst(root, at));
    });
  }

  // ------------------------------------------------------------------ what the app calls

  void track(String name, Map<String, Object?>? props) {
    if (name.trim().isEmpty) return;
    final at = _now();
    final copy = _copy(props);
    _do((tracker) => tracker.event(name.trim(), at, copy), isCall: true);
  }

  void screen(String name, Map<String, Object?>? props) => _safely(() => screens.name(name, _copy(props)));

  void identify(String user, Map<String, Object?>? traits) {
    if (user.isEmpty) return;
    final at = _now();
    final copy = _copy(traits);
    _do((tracker) => tracker.identify(user, at, copy), isCall: true);
  }

  void captureError(Object error, StackTrace? stack, Map<String, Object?>? props) => _safely(() {
        final at = _now();
        final event = {..._copy(props), ...describeError(error, stack)};
        _do((tracker) => tracker.event(r'$exception', at, event), isCall: true);
        _save();
      });

  void reset() {
    final at = _now();
    _do((tracker) {
      _rage.finish();
      tracker.reset(at);
      _save();
      if (unitOf(tracker.identity.visitorId) >= tracker.settings.sampleRate) {
        _turnOff('the new visitor is not in the sample');
      }
    }, isCall: true);
  }

  void setConsent(bool granted) => _safely(() {
        if (_consent == granted) return;
        _consent = granted;
        final store = _store;
        if (store == null) return; // _load() will see it
        if (!granted) return _refuse(store);
        if (_phase == _Phase.off) _phase = _Phase.waiting;
        if (_phase == _Phase.waiting) unawaited(_load());
      });

  Future<void> flush() async {
    try {
      _tracker?.report(_now());
      await _outbox?.flush();
    } catch (error) {
      _log('flush failed: $error');
    }
  }

  static Map<String, Object?> _copy(Map<String, Object?>? props) {
    try {
      return jsonProps(props);
    } catch (_) {
      return const {}; // a value whose toString() throws
    }
  }

  // ------------------------------------------------------------------ what happens in the app

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) => _safely(() {
        final at = _now();
        switch (state) {
          case AppLifecycleState.resumed:
            _comeBack(at);
          case AppLifecycleState.inactive:
            // On a phone the app is still there, under a system dialog or the app switcher. On a desktop another window
            // has the focus.
            if (hasWindows && _isVisible) _do((tracker) => tracker.pause(at));
          case AppLifecycleState.hidden:
          case AppLifecycleState.paused:
          case AppLifecycleState.detached:
            _goAway(at);
        }
      });

  void _comeBack(int at) {
    final wasVisible = _isVisible;
    _isVisible = true;
    if (!_launch.isShown) return;
    if (wasVisible) {
      if (hasWindows) _do((tracker) => tracker.resume(at));
      return;
    }
    final link = at - _linkAt < _linkMaxAgeMs ? _link : null;
    _link = null;
    _do((tracker) {
      tracker.open(at, cold: false, link: link);
      _startBeat();
      unawaited(_outbox?.flush());
    });
    _recorder.resume();
  }

  void _goAway(int at) {
    if (!_isVisible) return;
    _isVisible = false;
    if (!_launch.isShown) return _launch.wentAway();
    _fingers.forget();
    _rage.finish();
    _recorder.pause();
    _beat?.cancel();
    _do((tracker) {
      tracker.close(at);
      _save(); // first: the system may stop the app at any moment now
      unawaited(_outbox?.flush());
    });
  }

  /// A link opened the app. This observer hears of it before the app's router, because it was added first.
  @override
  Future<bool> didPushRouteInformation(RouteInformation routeInformation) async {
    _link = _asLink(routeInformation.uri.toString());
    _linkAt = _now();
    return false;
  }

  void pointerDown(PointerDownEvent event) => _safely(() => _fingers.down(event));

  void pointerMove(PointerMoveEvent event) => _safely(() => _fingers.move(event));

  void pointerUp(PointerUpEvent event) => _safely(() => _fingers.up(event));

  void pointerCancel(PointerCancelEvent event) => _safely(() => _fingers.cancel(event));

  void _onTap(Offset position, int at) {
    if (_phase != _Phase.starting && _phase != _Phase.tracking) return;
    final known = _tracker?.settings;
    final root = window?.currentContext;
    if (root is! Element || known?.captureClicks == false) return;
    // Now, because the tap may replace what is on the screen.
    final isHidden = known?.maskAllText ?? _options.maskAllText;
    final target = findTapTarget(root, position, hideText: isHidden);
    if (target == null) return;
    _do((tracker) {
      // Before the first reply of the server it was not known that labels must be left out.
      final isAllowed = isHidden || !tracker.settings.maskAllText;
      if (tracker.settings.captureClicks && isAllowed) tracker.event(r'$click', at, target.props);
    });
    if (known != null) _rage.add(position, at, target.props);
    if (!target.isBlocked) _recorder.tap(position, at);
    screens.lookAgain();
  }

  // ------------------------------------------------------------------ pictures

  void _onSession(String session) {
    final tracker = _tracker!;
    final isRecorded = tracker.settings.captureSessions &&
        unitOf('$session:replay') < tracker.settings.replaySampleRate &&
        tracker.identity.session.recordedBytes < _maxRecordedBytes;
    if (!isRecorded) return _recorder.stop();
    _recorder.start(session);
    if (_seesFrames) return;
    _seesFrames = true; // the callback cannot be removed again
    SchedulerBinding.instance.addPersistentFrameCallback((_) => _safely(_recorder.drawn));
  }

  Future<Shot> _takePicture(String url) {
    final root = window?.currentContext;
    final boundary = root?.findRenderObject();
    if (root is! Element || boundary is! RenderRepaintBoundary) throw StateError('InsightFlowApp is not on the screen');
    return _camera.take(root, boundary, screen: url, settings: _tracker!.settings);
  }

  bool _sendFrame(String session, Uint8List frame) {
    final tracker = _tracker;
    final outbox = _outbox;
    if (tracker == null || outbox == null || tracker.identity.session.id != session) return true;
    if (!outbox.addFrame(tracker.sender, session, frame)) return false;
    tracker.identity.session.recordedBytes += frame.length;
    if (tracker.identity.session.recordedBytes >= _maxRecordedBytes) _recorder.stop();
    if (!_isVisible) unawaited(outbox.flush()); // it was finished after the app went away
    return true;
  }

  // ------------------------------------------------------------------ server

  Map<String, Object?> _head(Sender sender, {required bool withEvents}) {
    final about = _about!;
    return {
      'k': _projectKey,
      'v': sender.visitor,
      'fs': sender.firstSeen,
      't': _now(),
      if (about.timeZone != null) 'tz': about.timeZone,
      'a': about.app,
      if (withEvents) 'd': about.device(visit: _tracker!.identity.session.number),
    };
  }

  void _onReply(Reply reply) {
    _log('upload answered with ${reply.status}');
    if (reply.status == 404) return _turnOff('there is no project with this key');
    _save();
    final tracker = _tracker;
    final project = reply.settings;
    if (project == null || tracker == null) return;
    _project!.update(project);
    final wasRecording = tracker.settings.captureSessions;
    final settings = tracker.settings = Settings(_options, project);
    if (unitOf(tracker.identity.visitorId) >= settings.sampleRate) return _turnOff('not in the sample any more');
    if (settings.requireConsent && _consent != true) {
      _turnOff('the project now asks for consent');
      return _wait();
    }
    if (settings.captureSessions != wasRecording) _onSession(tracker.identity.session.id);
  }

  // ------------------------------------------------------------------ housekeeping

  void _startBeat() {
    _beat?.cancel();
    _beat = Timer.periodic(_heartbeat, (_) => unawaited(flush()));
  }

  /// Runs [action] with the tracker, now or as soon as there is one. [isCall]: the app asked for it, so it is kept
  /// while consent is missing, too. What is captured by itself is not.
  void _do(void Function(Tracker tracker) action, {bool isCall = false}) => _safely(() {
        switch (_phase) {
          case _Phase.tracking:
            action(_tracker!);
          case _Phase.idle:
          case _Phase.starting:
            if (_queued.length < _maxQueuedCalls) _queued.add(action);
          case _Phase.waiting:
            if (isCall && _queued.length < _maxQueuedCalls) _queued.add(action);
          case _Phase.off:
            break;
        }
      });

  void _save() {
    _saving?.cancel();
    _saving = null;
    final store = _store;
    final outbox = _outbox;
    if (store == null || outbox == null) return;
    _tracker?.identity.save();
    unawaited(store.write(Store.queue, outbox.encode()));
  }

  void _turnOff(String reason) {
    _log('not tracking: $reason');
    _phase = _Phase.off;
    _queued.clear();
    _recorder.stop();
    _beat?.cancel();
    _saving?.cancel();
    _saving = null;
    _outbox?.close();
    _outbox = null;
    _tracker = null;
  }

  /// Consent was refused. Only that stays on the device.
  void _refuse(Store store, {bool isNews = true}) {
    _turnOff('consent was refused');
    if (!isNews) return;
    for (final key in const [Store.queue, Store.session, Store.visitor, Store.settings]) {
      unawaited(store.delete(key));
    }
    unawaited(store.write(Store.consent, '0'));
  }

  /// What the end of the process does.
  @visibleForTesting
  void kill() {
    _turnOff('the process has ended');
    WidgetsBinding.instance.removeObserver(this);
  }

  void _safely(void Function() action) {
    try {
      action();
    } catch (error, stack) {
      _log('$error\n$stack');
    }
  }

  void _log(String message) {
    if (_options.debug) debugPrint('[InsightFlow] $message');
  }
}
