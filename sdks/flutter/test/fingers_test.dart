import 'package:fake_async/fake_async.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:insightflow/src/capture/fingers.dart';
import 'package:insightflow/src/capture/rage.dart';

void main() {
  group('fingers', () {
    late int now;
    late List<Offset> taps;
    late List<(List<List<int>>, int)> drags;
    late Fingers fingers;

    setUp(() {
      now = 1000;
      taps = [];
      drags = [];
      fingers = Fingers(
        now: () => now,
        onTap: (position, at) => taps.add(position),
        onDrag: (points, at) => drags.add((points, at)),
      );
    });

    void down(Offset at,
            {int ms = 0, int pointer = 1, PointerDeviceKind kind = PointerDeviceKind.touch, int buttons = 1}) =>
        fingers.down(
          PointerDownEvent(
            position: at,
            timeStamp: Duration(milliseconds: ms),
            pointer: pointer,
            kind: kind,
            buttons: buttons,
          ),
        );
    void move(Offset at, {int pointer = 1}) => fingers.move(PointerMoveEvent(position: at, pointer: pointer));
    void up(Offset at, {int ms = 0, int pointer = 1}) =>
        fingers.up(PointerUpEvent(position: at, timeStamp: Duration(milliseconds: ms), pointer: pointer));

    test('a short touch that hardly moves is a tap, where it began', () {
      down(const Offset(50, 60));
      move(const Offset(55, 60));
      up(const Offset(58, 60), ms: 500);
      expect(taps, const [Offset(50, 60)]);
      expect(drags, isEmpty);
    });

    test('a long touch is none', () {
      down(const Offset(50, 60));
      up(const Offset(50, 60), ms: 501);
      expect(taps, isEmpty);
    });

    test('a touch that moves is a drag, with a point every 100 ms', () {
      down(const Offset(50, 60));
      for (var i = 1; i <= 25; i++) {
        now += 20;
        move(Offset(50, 60.0 + i * 10));
      }
      expect(fingers.areDown, isTrue);
      up(const Offset(50, 310), ms: 300);
      expect(fingers.areDown, isFalse);
      expect(taps, isEmpty);
      final (points, from) = drags.single;
      expect(from, 1020);
      expect(points, [
        [50, 70, 0],
        [50, 120, 100],
        [50, 170, 200],
        [50, 220, 300],
        [50, 270, 400],
      ]);
    });

    test('two fingers do not tap', () {
      down(const Offset(50, 60));
      down(const Offset(150, 60), pointer: 2);
      up(const Offset(50, 60));
      up(const Offset(150, 60), pointer: 2);
      expect(taps, isEmpty);
      expect(fingers.areDown, isFalse);
    });

    test('only the main button of a mouse taps', () {
      down(Offset.zero, kind: PointerDeviceKind.mouse, buttons: kSecondaryMouseButton);
      up(Offset.zero);
      expect(taps, isEmpty);
      down(Offset.zero, kind: PointerDeviceKind.mouse, buttons: kPrimaryMouseButton);
      up(Offset.zero);
      expect(taps, hasLength(1));
    });

    test('a finger is not down for ever when the system takes the touch away', () {
      down(Offset.zero);
      fingers.cancel(const PointerCancelEvent(pointer: 1));
      expect(fingers.areDown, isFalse);
      down(Offset.zero);
      fingers.forget();
      expect(fingers.areDown, isFalse);
    });
  });

  group('rage taps', () {
    late List<(Map<String, Object?>, int)> bursts;
    late RageTaps rage;

    setUp(() {
      bursts = [];
      rage = RageTaps(onRage: (tap, taps, at) => bursts.add((tap, taps)));
    });

    void tapAt(List<int> times, {double step = 0}) {
      for (final (i, at) in times.indexed) {
        rage.add(Offset(100 + step * i, 100), at, {'tap': i});
      }
    }

    test('are reported once, when the burst is over', () {
      fakeAsync((time) {
        tapAt([0, 200, 400, 600]);
        expect(bursts, isEmpty);
        time.elapse(const Duration(seconds: 2));
        final (tap, taps) = bursts.single;
        expect(taps, 4);
        expect(tap, {'tap': 3});
      });
    });

    test('are reported before another screen shows', () {
      fakeAsync((time) {
        tapAt([0, 200, 400]);
        rage.finish();
        expect(bursts, hasLength(1));
        time.elapse(const Duration(seconds: 2));
        expect(bursts, hasLength(1));
      });
    });

    test('are three or more, quick and close together', () {
      fakeAsync((time) {
        tapAt([0, 200]); // two
        tapAt([5000, 5600, 6200, 6800]); // never three within a second
        tapAt([10000, 10100, 10200, 10300], step: 40); // apart
        time.elapse(const Duration(seconds: 2));
        expect(bursts, isEmpty);
      });
    });
  });
}
