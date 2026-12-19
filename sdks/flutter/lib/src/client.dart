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
import 'early_errors.dart';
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

/// Something that waits for the tracker. [isCall]: the app asked for it, so it is kept while consent is missing, too.
typedef _Queued = ({void Function(Tracker tracker) run, bool isCall});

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

  /// Consent that takes longer than this is no longer part of opening the app.
  static const int _longWaitMs = 60 * 1000;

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

  /// What happened before the SDK was ready.
  final List<_Queued> _queued = [];

  bool? _consent;
  Future<Store>? _opening;
  Store? _store;
  late EarlyErrors _early;
  late Project _project;
  About? _about;
  Outbox? _outbox;
  Tracker? _tracker;

  bool _isVisible = true;
  String? _link;
  int _linkAt = 0;
  bool _seesFrames = false;
  Timer? _beat;
  Timer? _saving;

  final Camera _camera = Camera();

  late final Errors errors = Errors(now: _now, onError: (props, at) => _onError(AppError(props, at)));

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
        _projectKey = projectId;
        _api = Api(apiHost, client: _http);
        _launch = Launch(now: _now);
        _phase = _Phase.starting;
        WidgetsFlutterBinding.ensureInitialized().addObserver(this);
        if (options.captureErrors) errors.listen();
        // Nothing more until the app is on the screen: that must not have to wait.
        _launch.begin(() {
          if (_phase != _Phase.starting) return; // consent was refused already
          if (options.captureErrors) errors.listen(); // the app may have set its own handlers since
          unawaited(_load());
        });
      });

  /// Opens what is on the device, for whoever needs it first.
  Future<Store> _open() async {
    final store = await (_opening ??= Store.open());
    if (_store == null) {
      _store = store;
      _early = EarlyErrors(store);
      _project = Project(_projectKey, _api, store, _now);
      final saved = store.read(Store.consent);
      _consent ??= saved == null ? null : saved == '1';
      if (_consent == true && saved != '1') unawaited(store.write(Store.consent, '1'));
    }
    return store;
  }

  Future<void> _load() async {
    try {
      final store = await _open();
      if (_consent == false) return _refuse(store);
      final about = _about ??= await About.read();
      if (_options.requireConsent && _consent != true) return _wait(store);

      final fromServer = await _project.load();
      if (_consent == false) return _refuse(store);
      if (fromServer == null) return _turnOff('there is no project with this key');
      final settings = Settings(_options, fromServer);
      if (settings.requireConsent && _consent != true) return _wait(store);
      _project.save();
      if (_phase == _Phase.starting || _phase == _Phase.waiting) _track(store, about, settings);
    } catch (error) {
      _turnOff('could not start: $error');
    }
  }

  /// Consent is missing. Until it is given, only what the app itself asks for is remembered, and not on the device.
  void _wait(Store store) {
    _log('waiting for consent');
    _phase = _Phase.waiting;
    _queued.removeWhere((call) => !call.isCall);
    _early.forget();
    _project.forget();
    unawaited(store.delete(Store.queue));
  }

  void _track(Store store, About about, Settings settings) {
    final now = _now();
    final hasWaited = _phase == _Phase.waiting;
    // A visit that had to wait long for consent begins when it is given.
    final openedAt = hasWaited && now - _launch.openedAt > _longWaitMs ? now : _launch.openedAt;
    final failed = [
      for (final launch in _early.earlier)
        // The server takes nothing older. Later than now is only possible when the clock was set back.
        if (launch.at <= openedAt && openedAt - launch.at < Outbox.maxAgeMs) launch,
    ];
    final identity = Identity(
      store,
      now: failed.firstOrNull?.at ?? openedAt,
      idleMs: _options.sessionTimeoutMinutes * 60 * 1000,
    );
    if (unitOf(identity.visitorId) >= settings.sampleRate) return _turnOff('this install is not in the sample');
    final outbox = _outbox = Outbox(
      post: _post,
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
    _phase = _Phase.tracking;
    _log('tracking ${about.appId}, visitor ${identity.visitorId}');
    for (final launch in failed) {
      _safely(() => tracker.failedLaunch(launch.at, launch.errors));
    }
    tracker.open(openedAt, cold: true, startMs: _launch.startMs, link: _linkAtLaunch(), referrer: referrer);
    final screen = screens.current;
    if (hasWaited && screen != null) tracker.screen(screen, openedAt);
    final calls = [..._queued];
    _queued.clear();
    for (final call in calls) {
      _safely(() => call.run(tracker));
    }
    if (_phase != _Phase.tracking) return; // one of the calls was reset(), and the new visitor is not in the sample
    if (_isVisible) {
      _startBeat();
    } else {
      _recorder.pause();
    }
    if (screen == null) _findFirstScreen();
    _save();
    _early.forget(); // they are in the outbox now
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
      final binding = WidgetsBinding.instance;
      final root = binding.rootElement;
      // An app that had an error at its start may show something later, after all.
      if (root == null) return binding.addPostFrameCallback((_) => _findFirstScreen());
      _safely(() => screens.findFirst(root, at));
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
        final own = limitProps(_copy(props), max: 12 * 1024); // the error itself needs room, too
        _onError(AppError({...own, ...describeError(error, stack)}, _now(), isCall: true));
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
        if (store == null) return; // _open() will see it
        if (!granted) return _refuse(store);
        unawaited(store.write(Store.consent, '1'));
        if (_phase == _Phase.off) {
          _phase = _Phase.waiting;
          _launch.openedAt = _now(); // the time since it was refused does not count
        }
        // With the app out of sight there is no visit to begin. That waits until the person is back.
        if (_phase == _Phase.waiting && _isVisible) unawaited(_load());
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

  void _onError(AppError error) {
    _do((tracker) => tracker.error(error), isCall: error.isCall);
    _save(); // before anything else can go wrong
    if (_phase != _Phase.starting) return;
    _launch.hadError();
    unawaited(_keep(error));
  }

  /// The app may end before there is a tracker to save [error]. It then waits on the device for the next launch, if it
  /// may be there at all.
  Future<void> _keep(AppError error) async {
    try {
      await _open();
      if (_phase != _Phase.starting) return; // now there is a tracker, or there must not be one
      // Nobody has opened an app that runs in the background, as after a silent push message.
      if (WidgetsBinding.instance.lifecycleState case AppLifecycleState.hidden || AppLifecycleState.paused) return;
      final settings = Settings(_options, _project.known);
      final isAllowed = _consent ?? !settings.requireConsent;
      if (isAllowed && (error.isCall || settings.captureErrors)) _early.add(error, launchedAt: _launch.startedAt);
    } catch (problem) {
      _log('could not keep an error: $problem');
    }
  }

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
    if (_phase == _Phase.waiting) {
      _launch.openedAt = at; // the visit cannot begin before this any more, and the link may be what begins it
      if (_consent == true) unawaited(_load()); // given while the app was away
    } else {
      _link = null;
    }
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

  /// The outbox's way to the server. The project may ask for consent, so nothing about the visitor is sent before its
  /// settings are known. They are not yet when the app was offline at its first start.
  Future<Reply> _post(Uint8List body) async {
    if (!_project.isKnown) {
      final reply = await _project.ask();
      if (reply.status != 200) return reply;
      if (reply.settings case final project?) _apply(project);
      if (_phase != _Phase.tracking) return reply;
    }
    return _api.post(body);
  }

  void _onReply(Reply reply) {
    _log('upload answered with ${reply.status}');
    if (reply.status == 404) return _turnOff('there is no project with this key');
    _save();
    if (reply.settings case final project?) {
      _project.update(project);
      _apply(project);
    }
  }

  void _apply(Map<String, Object?> project) {
    final tracker = _tracker;
    if (tracker == null) return;
    final wasRecording = tracker.settings.captureSessions;
    final settings = tracker.settings = Settings(_options, project);
    if (settings.requireConsent && _consent != true) {
      _turnOff('the project asks for consent');
      return _wait(_store!);
    }
    _project.save();
    if (unitOf(tracker.identity.visitorId) >= settings.sampleRate) return _turnOff('not in the sample any more');
    if (settings.captureSessions != wasRecording) _onSession(tracker.identity.session.id);
  }

  // ------------------------------------------------------------------ housekeeping

  void _startBeat() {
    _beat?.cancel();
    _beat = Timer.periodic(_heartbeat, (_) => unawaited(flush()));
  }

  /// Runs [action] with the tracker, now or as soon as there is one.
  void _do(void Function(Tracker tracker) action, {bool isCall = false}) => _safely(() {
        switch (_phase) {
          case _Phase.tracking:
            action(_tracker!);
          case _Phase.idle:
          case _Phase.starting:
            if (_queued.length < _maxQueuedCalls) _queued.add((run: action, isCall: isCall));
          case _Phase.waiting:
            if (isCall && _queued.length < _maxQueuedCalls) _queued.add((run: action, isCall: true));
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
    if (_store != null) _early.forget();
    _stop();
  }

  void _stop() {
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
  void _refuse(Store store) {
    _turnOff('consent was refused');
    _project.forget();
    for (final key in const [Store.queue, Store.session, Store.visitor]) {
      unawaited(store.delete(key));
    }
    if (store.read(Store.consent) != '0') unawaited(store.write(Store.consent, '0'));
  }

  /// What the end of the process does.
  @visibleForTesting
  void kill() {
    _stop();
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
