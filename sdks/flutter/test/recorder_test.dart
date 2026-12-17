import 'dart:typed_data';
import 'dart:ui';

import 'package:fake_async/fake_async.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:insightflow/src/replay/camera.dart';
import 'package:insightflow/src/replay/recorder.dart';

import 'upload.dart';

const String _home = 'app://com.example.shop/Home';
const String _cart = 'app://com.example.shop/Cart';

/// A recorder in front of a screen whose content is a number.
class _Studio {
  _Studio(this._time) {
    recorder = Recorder(
      now: () => 1765432100000 + _ms,
      takePicture: (url) async {
        takenAt.add(_ms);
        if (isBroken) throw StateError('no window');
        return Shot(Uint8List.fromList([content]), 'png', size);
      },
      isMoving: () => isMoving,
      nextNumber: (session) => session == current ? _number++ : null,
      send: (session, frame) {
        if (isFull) return false;
        frames.add(Frame(frame));
        return true;
      },
      log: (_) {},
      pack: (frame) async => packPicture(frame),
    )..start('session-1');
  }

  final FakeAsync _time;
  late final Recorder recorder;

  int content = 0;
  Size size = const Size(400, 800);
  bool isMoving = false;
  bool isBroken = false;
  bool isFull = false;
  String current = 'session-1';
  int _number = 0;

  final List<int> takenAt = [];
  final List<Frame> frames = [];

  int get _ms => _time.elapsed.inMilliseconds;

  List<List<Object?>> get types => [
        for (final frame in frames) [for (final event in frame.events) event['type']]
      ];

  void wait(int ms) => _time.elapse(Duration(milliseconds: ms));

  /// The app shows something new.
  void draw() {
    content++;
    recorder.drawn();
  }

  /// Something moves for [ms] milliseconds.
  void animate(int ms) {
    isMoving = true;
    for (var passed = 0; passed < ms; passed += 16) {
      draw();
      wait(16);
    }
    isMoving = false;
  }
}

void main() {
  void record(String description, void Function(_Studio it) scene) =>
      test(description, () => fakeAsync((time) => scene(_Studio(time))));

  record('a screen gets its picture after 400 ms, and the next one a page of its own', (it) {
    it
      ..recorder.screen(_home)
      ..draw()
      ..wait(1000)
      ..recorder.screen(_cart)
      ..draw()
      ..wait(1000);
    expect(it.takenAt, [400, 1400]);
    expect(it.types, [
      [1, 2],
      [1, 2],
    ]);
    expect([for (final frame in it.frames) (frame.events.first['data']! as Map)['href']], [_home, _cart]);
    expect([for (final frame in it.frames) frame.number], [0, 1]);
  });

  record('a tap gets a picture after 350 ms, which replaces the last one', (it) {
    it
      ..recorder.screen(_home)
      ..wait(1000)
      ..recorder.tap(const Offset(10, 20), 7)
      ..draw()
      ..wait(1000);
    expect(it.takenAt, [400, 1350]);
    expect(it.types.last, [5, 3]);
  });

  record('nothing is sent when nothing changed', (it) {
    it
      ..recorder.screen(_home)
      ..wait(1000);
    for (var i = 0; i < 100; i++) {
      it
        ..recorder.drawn() // a blinking cursor, for example
        ..wait(100);
    }
    expect(it.frames, hasLength(1));
    expect(it.takenAt.length, lessThan(10));
    it
      ..draw()
      ..wait(2500);
    expect(it.frames, hasLength(2));
  });

  record('touches that changed nothing are sent without a picture', (it) {
    it
      ..recorder.tap(const Offset(1, 1), 1) // nothing to show it on yet
      ..recorder.screen(_home)
      ..wait(1000)
      ..recorder.tap(const Offset(10, 20), 7)
      ..recorder.drag([
        [1, 2, 0],
      ], 8)
      ..wait(1000);
    expect(it.takenAt, [400]);
    expect(it.types, [
      [1, 2],
      [5, 4],
    ]);
  });

  record('an animation is left alone, until it is over or goes on for a second', (it) {
    it
      ..recorder.screen(_home)
      ..animate(250)
      ..wait(750);
    expect(it.takenAt, [400]);
    final opened = it._ms;
    it
      ..recorder.screen(_cart)
      ..animate(600)
      ..wait(400);
    expect(it.takenAt, [400, inInclusiveRange(opened + 700, opened + 850)]);
    it.takenAt.clear();
    it
      ..animate(4000)
      ..wait(1000);
    expect(it.takenAt, hasLength(inInclusiveRange(4, 5)));
  });

  record('never more than two pictures a second', (it) {
    it.recorder.screen(_home);
    for (var i = 0; i < 100; i++) {
      it
        ..recorder.tap(const Offset(10, 20), i)
        ..draw()
        ..wait(100);
    }
    final gaps = [for (var i = 1; i < it.takenAt.length; i++) it.takenAt[i] - it.takenAt[i - 1]];
    expect(gaps, isNotEmpty);
    expect(gaps, everyElement(greaterThanOrEqualTo(500)));
  });

  record('a window of another size starts a new page', (it) {
    it
      ..recorder.screen(_home)
      ..wait(1000)
      ..size = const Size(800, 400)
      ..draw()
      ..wait(1000);
    expect(it.types, [
      [1, 2],
      [1, 2],
    ]);
  });

  record('a new session starts with the screen that is showing', (it) {
    it
      ..recorder.screen(_home)
      ..wait(1000)
      ..current = 'session-2'
      ..recorder.start('session-2')
      ..wait(1000);
    expect(it.types, [
      [1, 2],
      [1, 2],
    ]);
  });

  record('after a picture was dropped the next one starts a page', (it) {
    it
      ..recorder.screen(_home)
      ..isFull = true
      ..wait(1000)
      ..isFull = false
      ..draw()
      ..wait(1000);
    expect(it.types, [
      [1, 2],
    ]);
  });

  record('no pictures while the app is out of sight', (it) {
    it
      ..recorder.screen(_home)
      ..wait(1000)
      ..recorder.tap(const Offset(10, 20), 7)
      ..recorder.pause()
      ..draw()
      ..wait(5000);
    expect(it.takenAt, [400]);
    expect(it.types.last, [5], reason: 'what is waiting is sent before the system can stop the app');
    it
      ..recorder.resume()
      ..wait(1000);
    expect(it.takenAt, [400, 6400]);
    expect(it.types.last, [3]);
  });

  record('a window that cannot be drawn is not tried for ever', (it) {
    it
      ..isBroken = true
      ..recorder.screen(_home)
      ..wait(60000);
    expect(it.takenAt, hasLength(5));
    expect(it.frames, isEmpty);
  });

  record('nothing is recorded after stop', (it) {
    it
      ..recorder.screen(_home)
      ..recorder.stop()
      ..draw()
      ..recorder.screen(_cart)
      ..wait(5000);
    expect(it.takenAt, isEmpty);
  });
}
