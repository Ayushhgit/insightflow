import 'package:flutter_test/flutter_test.dart';
import 'package:insightflow/src/identity.dart';
import 'package:insightflow/src/store.dart';
import 'package:shared_preferences/shared_preferences.dart';

const int _minute = 60 * 1000;
const int _start = 1765432100000;

void main() {
  late Store store;

  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    store = await Store.open();
  });

  /// What a new process of the app reads from the device.
  Identity launch([int at = _start]) => Identity(store, now: at, idleMs: 30 * _minute);

  test('a session ends after 30 minutes without activity', () {
    final identity = launch();
    expect(identity.touch(_start), isTrue);
    final first = identity.session.id;
    expect(identity.touch(_start + 20 * _minute), isFalse);
    expect(identity.touch(_start + 50 * _minute - 1), isFalse);
    expect(identity.session.id, first);
    expect(identity.touch(_start + 80 * _minute), isTrue);
    expect(identity.session.id, isNot(first));
    expect(identity.session.number, 2);
  });

  test('a session ends after 24 hours, whatever happens', () {
    final identity = launch()..touch(_start);
    for (var at = _start; at < _start + 24 * 60 * _minute; at += 10 * _minute) {
      expect(identity.touch(at), isFalse);
    }
    expect(identity.touch(_start + 24 * 60 * _minute), isTrue);
  });

  test('a clock that was set back does not make a session endless', () {
    final identity = Identity(store, now: 0, idleMs: 30 * _minute)..touch(50 * 24 * 60 * _minute);
    final session = identity.session.id;
    expect(identity.touch(50 * 24 * 60 * _minute - 5 * _minute), isFalse, reason: 'that may be a queued event');
    expect(identity.touch(60 * _minute), isTrue);
    expect(identity.session.id, isNot(session));
  });

  test('the visitor and the session survive a restart of the app', () {
    final before = launch()
      ..touch(_start)
      ..identify('user-42')
      ..touch(_start + 5 * _minute)
      ..save();
    final after = launch(_start + 10 * _minute);
    expect(after.visitorId, before.visitorId);
    expect(after.firstSeen, _start);
    expect(after.userId, 'user-42');
    expect(after.touch(_start + 10 * _minute), isFalse);
    expect(after.session.id, before.session.id);
    expect(after.session.number, 1);
  });

  test('frame numbers go on after a restart, even when the app was killed before it could save', () {
    final before = launch()..touch(_start);
    expect([for (var i = 0; i < 150; i++) before.takeFrameNumber()], List.generate(150, (i) => i));
    final after = launch()..touch(_start);
    final next = after.takeFrameNumber();
    expect(next, greaterThanOrEqualTo(150));
    expect(after.takeFrameNumber(), next + 1);
  });

  test('a new session counts its frames from 0', () {
    final identity = launch()..touch(_start);
    identity
      ..takeFrameNumber()
      ..touch(_start + 40 * _minute);
    expect(identity.takeFrameNumber(), 0);
  });

  test('after a reset nothing leads back to the person', () {
    final identity = launch()
      ..touch(_start)
      ..identify('user-42');
    final visitor = identity.visitorId;
    final session = identity.session.id;
    identity
      ..reset(_start + 1)
      ..touch(_start + 1);
    expect(identity.visitorId, isNot(visitor));
    expect(identity.session.id, isNot(session));
    expect(identity.session.number, 1);
    expect(identity.userId, isNull);
    expect(launch().visitorId, identity.visitorId);
  });

  test('damaged data is replaced', () async {
    await store.write(Store.visitor, '{"id":5');
    await store.write(Store.session, '{"id":"abc","start":"yesterday"}');
    final identity = launch();
    expect(identity.visitorId, hasLength(36));
    expect(identity.touch(_start), isTrue);
  });
}
