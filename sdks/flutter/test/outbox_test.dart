import 'dart:typed_data';

import 'package:fake_async/fake_async.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:insightflow/src/api.dart';
import 'package:insightflow/src/outbox.dart';

import 'upload.dart';

const int _start = 1765432100000;
const int _day = 24 * 3600 * 1000;
const Sender _ana = (visitor: 'visitor-ana', firstSeen: 1);
const Sender _ben = (visitor: 'visitor-ben', firstSeen: 2);

String _event(int i) => '{"u":"event-$i","n":"e$i"}';

Uint8List _frame(int size) {
  final frame = Uint8List(size);
  ByteData.sublistView(frame).setUint32(4, size - 8);
  return frame;
}

void main() {
  late List<Upload> uploads;
  late List<int> seconds;
  late Reply Function() answer;

  setUp(() {
    uploads = [];
    seconds = [];
    answer = () => const Reply(200);
  });

  Outbox outboxIn(FakeAsync time) => Outbox(
        post: (body) async {
          uploads.add(Upload(body));
          seconds.add(time.elapsed.inSeconds);
          return answer();
        },
        head: (sender, {required withEvents}) => {'v': sender.visitor, 'fs': sender.firstSeen, if (withEvents) 'd': 1},
        now: () => _start + time.elapsed.inMilliseconds,
        onReply: (_) {},
      );

  Reply offline() => throw Exception('offline');

  test('sends at 100 events, and the rest when asked', () {
    fakeAsync((time) {
      final outbox = outboxIn(time);
      for (var i = 0; i < 99; i++) {
        outbox.addEvent(_ana, _start, _event(i));
      }
      time.flushMicrotasks();
      expect(uploads, isEmpty);
      outbox.addEvent(_ana, _start, _event(99));
      time.flushMicrotasks();
      expect(uploads.single.events, hasLength(100));
      outbox.addEvent(_ana, _start, _event(100));
      outbox.flush();
      time.flushMicrotasks();
      expect(uploads.last.names, ['e100']);
      expect(uploads.last.fields, containsPair('v', 'visitor-ana'));
      expect(outbox.length, 0);
    });
  });

  test('keeps the newest 500 events while the server cannot be reached', () {
    fakeAsync((time) {
      answer = offline;
      final outbox = outboxIn(time);
      for (var i = 0; i < 620; i++) {
        outbox.addEvent(_ana, _start, _event(i));
      }
      time.flushMicrotasks();
      expect(outbox.length, Outbox.maxEvents);
      uploads.clear();
      answer = () => const Reply(200);
      time.elapse(const Duration(seconds: 2));
      final arrived = [for (final upload in uploads) ...upload.names];
      expect(arrived, [for (var i = 120; i < 620; i++) 'e$i']);
      expect(uploads, hasLength(5));
      expect(outbox.length, 0);
    });
  });

  test('waits longer after every failure', () {
    fakeAsync((time) {
      answer = () => const Reply(503);
      final outbox = outboxIn(time)..addEvent(_ana, _start, _event(0));
      for (var i = 0; i < 400; i++) {
        outbox.flush(); // asking more often changes nothing
        time.elapse(const Duration(seconds: 1));
      }
      expect(seconds, [0, 2, 6, 14, 30, 62, 126, 246, 366]);
      expect(outbox.length, 1);
    });
  });

  test('starts with short waits again after a success', () {
    fakeAsync((time) {
      answer = offline;
      final outbox = outboxIn(time)..addEvent(_ana, _start, _event(0));
      outbox.flush();
      time.elapse(const Duration(seconds: 7)); // fails at 0, 2 and 6
      answer = () => const Reply(200);
      time.elapse(const Duration(seconds: 8)); // works at 14
      expect(outbox.length, 0);
      answer = () => const Reply(429);
      outbox
        ..addEvent(_ana, _start, _event(1))
        ..flush();
      time.elapse(const Duration(seconds: 2));
      expect(seconds, [0, 2, 6, 14, 15, 17]);
    });
  });

  test('drops events that are more than three days old', () {
    fakeAsync((time) {
      final outbox = outboxIn(time)
        ..addEvent(_ana, _start - 3 * _day - 1, _event(0))
        ..addEvent(_ana, _start - 2 * _day, _event(1));
      outbox.flush();
      time.flushMicrotasks();
      expect(uploads.single.names, ['e1']);
    });
  });

  test('sends the events again without the pictures when an upload is too large', () {
    fakeAsync((time) {
      answer = () => Reply(uploads.last.frames.isEmpty ? 200 : 413);
      final outbox = outboxIn(time)
        ..addEvent(_ana, _start, _event(0))
        ..addFrame(_ana, 'session-1', _frame(100));
      outbox.flush();
      time.flushMicrotasks();
      expect([for (final upload in uploads) upload.frames.length], [1, 0]);
      expect(uploads.last.names, ['e0']);
      expect(outbox.length, 0);
    });
  });

  test('drops what the server does not accept', () {
    fakeAsync((time) {
      answer = () => const Reply(400);
      final outbox = outboxIn(time)..addEvent(_ana, _start, _event(0));
      outbox.flush();
      time.elapse(const Duration(minutes: 5));
      expect(uploads, hasLength(1));
      expect(outbox.length, 0);
    });
  });

  test('stops for an hour when the quota is used up', () {
    fakeAsync((time) {
      answer = () => const Reply(200, quotaReached: true);
      final outbox = outboxIn(time)..addEvent(_ana, _start, _event(0));
      outbox.flush();
      time.elapse(const Duration(minutes: 59));
      outbox
        ..addEvent(_ana, _start, _event(1))
        ..flush();
      time.flushMicrotasks();
      expect(uploads, hasLength(1));
      time.elapse(const Duration(minutes: 1));
      outbox.flush();
      time.flushMicrotasks();
      expect(uploads, hasLength(2));
    });
  });

  test('keeps what is waiting across a restart', () {
    fakeAsync((time) {
      final before = outboxIn(time)
        ..addEvent(_ana, _start, _event(0))
        ..addEvent(_ben, _start, _event(1));
      final after = outboxIn(time)
        ..addEvent(_ben, _start, _event(2))
        ..restore(before.encode())
        ..restore('[{"v":"damaged')
        ..restore(null);
      after.flush();
      time.flushMicrotasks();
      expect(uploads.map((upload) => upload.fields['v']), ['visitor-ana', 'visitor-ben']);
      expect(uploads.map((upload) => upload.names), [
        ['e0'],
        ['e1', 'e2'],
      ]);
      expect(uploads.first.fields['fs'], 1);
    });
  });

  test('an event stays until the server has answered', () {
    fakeAsync((time) {
      late String saved;
      late Outbox outbox;
      answer = () {
        saved = outbox.encode();
        return const Reply(200);
      };
      outbox = outboxIn(time)..addEvent(_ana, _start, _event(0));
      outbox.flush();
      time.flushMicrotasks();
      expect(saved, contains('event-0'));
      expect(outbox.encode(), '[]');
    });
  });

  test('an upload has the pictures of one session', () {
    fakeAsync((time) {
      final outbox = outboxIn(time)
        ..addFrame(_ana, 'session-1', _frame(10))
        ..addFrame(_ana, 'session-1', _frame(11))
        ..addFrame(_ana, 'session-2', _frame(12));
      outbox.flush();
      time.flushMicrotasks();
      expect(uploads.map((upload) => upload.fields['rs']), ['session-1', 'session-2']);
      expect(uploads.map((upload) => [for (final frame in upload.frames) frame.size]), [
        [10, 11],
        [12],
      ]);
      expect(uploads.first.fields, isNot(contains('d')));
    });
  });

  test('refuses pictures that are too large, or too many while offline', () {
    fakeAsync((time) {
      answer = offline;
      final outbox = outboxIn(time);
      expect(outbox.addFrame(_ana, 'session-1', _frame(600 * 1024)), isFalse);
      final kept = [for (var i = 0; i < 6; i++) outbox.addFrame(_ana, 'session-1', _frame(500 * 1024))];
      expect(kept, [true, true, true, true, false, false]);
      time.flushMicrotasks();
      answer = () => const Reply(200);
      time.elapse(const Duration(seconds: 2));
      expect(uploads.expand((upload) => upload.frames), hasLength(5)); // the first attempt failed
      expect(uploads.every((upload) => upload.frames.length == 1), isTrue);
    });
  });

  test('sends nothing after it was closed', () {
    fakeAsync((time) {
      final outbox = outboxIn(time)..addEvent(_ana, _start, _event(0));
      outbox
        ..close()
        ..addEvent(_ana, _start, _event(1))
        ..flush();
      time.elapse(const Duration(minutes: 1));
      expect(uploads, isEmpty);
      expect(outbox.encode(), '[]');
    });
  });
}
