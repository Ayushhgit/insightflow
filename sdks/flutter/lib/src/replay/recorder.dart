import 'dart:async';
import 'dart:math';
import 'dart:ui' show Offset;

import 'package:flutter/foundation.dart';

import 'camera.dart';
import 'frames.dart';

/// Decides when to take a picture, and turns the pictures and the touches between them into replay frames
/// (docs/app-protocol.md, "Pictures and replay").
class Recorder {
  Recorder({
    required this.now,
    required this.takePicture,
    required this.isMoving,
    required this.nextNumber,
    required this.send,
    required this.log,
    this.pack = _packInBackground,
  });

  final int Function() now;

  /// Takes a picture of the screen at the given address. Throws when that is not possible right now.
  final Future<Shot> Function(String url) takePicture;

  /// An animation is running or a finger is down.
  final bool Function() isMoving;

  /// The number for the next frame of a session, or null when that session is over.
  final int? Function(String session) nextNumber;

  /// Hands over a finished frame. Returns false when it could not be kept.
  final bool Function(String session, Uint8List frame) send;

  /// Says what happens, to a developer who asked for that.
  final void Function(String message) log;

  final Future<Uint8List> Function(PictureFrame frame) pack;

  static const int _afterScreenMs = 400;
  static const int _afterTapMs = 350;
  static const int _afterChangeMs = 250;
  static const int _whileMovingMs = 1000;
  static const int _stillMs = 120;
  static const int _minGapMs = 500;
  static const int _maxFailures = 5;

  /// Null when this session is not recorded.
  String? _session;
  bool _isPaused = false;

  /// Address of the screen that is showing.
  String? _url;

  /// The next picture starts a new document: another screen or another session.
  bool _isNew = true;

  /// The last picture of this session.
  Shot? _last;

  /// Touches waiting for the next frame.
  final List<ReplayEvent> _touches = [];

  Timer? _timer;
  bool _isBusy = false;
  int _takenAt = 0;
  int _failures = 0;

  /// Something was drawn since the last picture: when that began, and when it last happened.
  int? _changedAt;
  int _drawnAt = 0;

  /// Pictures in a row that showed nothing new.
  int _unchanged = 0;

  void start(String session) {
    stop();
    _session = session;
    _isPaused = false;
    _isNew = true;
    _failures = 0;
    if (_url != null) _expect();
  }

  void stop() {
    _sendTouches();
    _session = null;
    _last = null;
    _timer?.cancel();
    _timer = null;
  }

  /// The app went out of sight. The graphics processor must be left alone now.
  void pause() {
    _sendTouches();
    _isPaused = true;
    _timer?.cancel();
    _timer = null;
  }

  void resume() {
    if (!_isPaused) return;
    _isPaused = false;
    if (_session != null && _url != null) _expect();
  }

  /// The screen at address [url] shows.
  void screen(String url) {
    _url = url;
    _isNew = true;
    if (_session != null && !_isPaused) _expect();
  }

  void tap(Offset position, int at) {
    if (_last == null) return; // no picture yet that it could be shown on
    _touches.add(tapEvent(position, at));
    _unchanged = 0;
    // What the tap changed is worth a picture. Somebody who never stops tapping must not hold that up.
    final changedAt = _changedAt;
    if (changedAt == null || now() - changedAt < _whileMovingMs) _plan(_afterTapMs, replace: true);
  }

  void drag(List<List<int>> points, int at) {
    if (_last == null) return;
    _touches.add(dragEvent(points, at));
    _plan(_afterTapMs);
  }

  /// The app drew a frame.
  void drawn() {
    if (_session == null || _url == null || _isPaused) return;
    _drawnAt = now();
    _changedAt ??= _drawnAt;
    // Frames that change nothing are looked at less and less often.
    _plan(_afterChangeMs << min(_unchanged, 3));
  }

  // ------------------------------------------------------------------ when

  /// Something new is on the screen.
  void _expect() {
    _changedAt = now();
    _unchanged = 0;
    _plan(_afterScreenMs, replace: true);
  }

  void _plan(int delay, {bool replace = false}) {
    if (_isBusy || _isPaused || _session == null || (_timer != null && !replace)) return;
    _timer?.cancel();
    final wait = max(delay, _takenAt + _minGapMs - now());
    _timer = Timer(Duration(milliseconds: wait), _onTime);
  }

  void _onTime() {
    _timer = null;
    final changedAt = _changedAt;
    if (changedAt == null) return _sendTouches(); // they changed nothing, and need no picture
    // Wait for an animation to end: a picture costs time that it needs, and would show a screen between two states.
    // What goes on for a second is content, such as a video or a long scroll.
    final since = now() - max(changedAt, _takenAt);
    if ((isMoving() || now() - _drawnAt < _stillMs) && since < _whileMovingMs) return _plan(_stillMs);
    unawaited(_take(_session!, _url!));
  }

  // ------------------------------------------------------------------ what

  Future<void> _take(String session, String url) async {
    final isNew = _isNew;
    final at = _takenAt = now();
    _isBusy = true;
    _changedAt = null;
    try {
      final shot = await takePicture(url);
      _failures = 0;
      if (session == _session) await _record(session, url, shot, at, isNew: isNew);
    } catch (error) {
      log('no picture: $error');
      // The window may just be changing. Try again, but not for ever.
      if (++_failures < _maxFailures) _changedAt ??= at;
    } finally {
      _isBusy = false;
      if (_changedAt != null) _plan(_isNew ? _afterScreenMs : _afterChangeMs);
    }
  }

  Future<void> _record(String session, String url, Shot shot, int at, {required bool isNew}) async {
    final last = _last;
    if (!isNew && last != null && shot.looksLike(last)) {
      _unchanged++;
      return;
    }
    final number = nextNumber(session);
    if (number == null) return;
    final before = [..._touches];
    _touches.clear();
    _unchanged = 0;
    _last = shot;
    // Another screen may come up while this one is packed. That one still needs its own first picture.
    if (url == _url) _isNew = false;
    final startsPage = isNew || last == null || last.size != shot.size;
    final frame = await pack((number: number, before: before, url: url, at: at, shot: shot, startsPage: startsPage));
    log('picture ${shot.format} ${shot.bytes.length ~/ 1024} KB after ${now() - at} ms');
    if (!send(session, frame)) _isNew = true;
  }

  void _sendTouches() {
    final session = _session;
    if (session != null && _touches.isNotEmpty) {
      final number = nextNumber(session);
      if (number != null) send(session, packFrame(number, _touches));
    }
    _touches.clear();
  }
}

/// What goes into the frame of a picture: the touches [before] it, and the [shot] itself as a page of its own or in
/// place of the picture that the page at [url] shows.
typedef PictureFrame = ({int number, List<ReplayEvent> before, String url, int at, Shot shot, bool startsPage});

/// The text of a picture is long, and packing it takes a few milliseconds.
Future<Uint8List> _packInBackground(PictureFrame frame) => compute(packPicture, frame);

Uint8List packPicture(PictureFrame frame) {
  final picture = frame.shot.toDataUrl();
  return packFrame(frame.number, [
    ...frame.before,
    if (frame.startsPage)
      ...screenEvents(frame.url, frame.shot.size, picture, frame.at)
    else
      pictureEvent(picture, frame.at),
  ]);
}
