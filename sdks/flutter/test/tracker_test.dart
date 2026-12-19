import 'dart:convert';
import 'dart:ui' show Size;

import 'package:flutter_test/flutter_test.dart';
import 'package:insightflow/src/capture/errors.dart';
import 'package:insightflow/src/identity.dart';
import 'package:insightflow/src/options.dart';
import 'package:insightflow/src/outbox.dart';
import 'package:insightflow/src/settings.dart';
import 'package:insightflow/src/store.dart';
import 'package:insightflow/src/tracker.dart';
import 'package:shared_preferences/shared_preferences.dart';

const int _start = 1765432100000;
const int _minute = 60 * 1000;
const ScreenView _home = ScreenView('Home');
const ScreenView _cart = ScreenView('Cart');

/// A tracker whose events stay in its outbox. Times are milliseconds after [_start].
class _Visit {
  _Visit(Store store, InsightFlowOptions options) {
    outbox = Outbox(
      post: (_) async => throw Exception('offline'),
      head: (_, {required withEvents}) => const {},
      now: () => _start,
      onReply: (_) {},
    );
    tracker = Tracker(
      appId: 'com.example.shop',
      firstScreen: 'Home',
      options: options,
      settings: Settings(options),
      identity: Identity(store, now: _start, idleMs: options.sessionTimeoutMinutes * _minute),
      outbox: outbox,
      window: () => const Size(411.4, 914.3),
      onEvent: () {},
      onSession: sessions.add,
      onScreen: screens.add,
    );
  }

  late final Outbox outbox;
  late final Tracker tracker;
  final List<String> sessions = [];
  final List<String> screens = [];

  List<Map<String, Object?>> get _saved => (jsonDecode(outbox.encode()) as List<Object?>).cast();

  List<Map<String, Object?>> get events => [for (final item in _saved) item['e']! as Map<String, Object?>];

  List<Object?> get visitors => [for (final item in _saved) item['v']];

  List<Object?> get names => [for (final event in events) event['n']];

  Map<String, Object?> props(String name) =>
      events.lastWhere((event) => event['n'] == name)['pr']! as Map<String, Object?>;

  void open(int at, {bool cold = false, int? startMs, String? link, String? referrer}) =>
      tracker.open(_start + at, cold: cold, startMs: startMs, link: link, referrer: referrer);

  void screen(ScreenView view, int at) => tracker.screen(view, _start + at);

  void event(String name, int at, [Map<String, Object?> props = const {}]) => tracker.event(name, _start + at, props);

  void report(int at) => tracker.report(_start + at);

  void close(int at) => tracker.close(_start + at);

  void reset(int at) => tracker.reset(_start + at);

  void identify(String user, int at, Map<String, Object?> traits) => tracker.identify(user, _start + at, traits);
}

void main() {
  late Store store;

  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    store = await Store.open();
  });

  _Visit visit([InsightFlowOptions options = const InsightFlowOptions()]) => _Visit(store, options);

  test('a visit begins with the start of the app and its first screen', () {
    final it = visit()
      ..open(0,
          cold: true, startMs: 800, link: 'shop://cart?token=1&utm_source=mail', referrer: 'https://news.example/?q=x')
      ..screen(_home, 5)
      ..event('searched', 10, {'for': 'tea'});
    expect(it.names, [r'$app_open', r'$pageview', 'searched']);
    expect(it.props(r'$app_open'), {'cold': true, 'start_ms': 800, 'link': 'shop://cart?utm_source=mail'});
    final [opened, shown, searched] = it.events;
    expect(opened['url'], 'app://com.example.shop/Home');
    expect(shown['url'], 'app://com.example.shop/Home?utm_source=mail');
    expect(shown['r'], 'https://news.example/');
    expect(shown, containsPair('nv', 1));
    expect([shown['dw'], shown['dh'], shown['vh']], [411, 914, 914]);
    expect(searched['url'], 'app://com.example.shop/Home');
    expect(searched, isNot(contains('r')));
    expect(searched['p'], shown['p']);
    expect(searched['t'], _start + 10);
    expect(it.events.map((event) => event['s']).toSet(), {it.sessions.single});
    expect(it.events.map((event) => event['u']).toSet(), hasLength(3));
  });

  test('leaving a screen says how long it was looked at', () {
    final it = visit()
      ..open(0, cold: true)
      ..screen(_home, 0)
      ..report(15000)
      ..screen(_cart, 18000);
    expect(it.names, [r'$app_open', r'$pageview', r'$engagement', r'$pageleave', r'$pageview']);
    expect(it.props(r'$engagement'), {'engaged_ms': 15000});
    expect(it.props(r'$pageleave'), {'engaged_ms': 3000, 'total_engaged_ms': 18000, 'duration_ms': 18000});
    expect(it.events[3]['url'], endsWith('/Home'));
    expect(it.events[3]['p'], it.events[1]['p']);
    expect(it.events[4]['url'], endsWith('/Cart'));
    expect(it.events[4]['p'], isNot(it.events[1]['p']));
    expect(it.screens, ['app://com.example.shop/Home', 'app://com.example.shop/Cart']);
  });

  test('showing the same screen again is not another view, unless it shows something else', () {
    final it = visit()
      ..open(0, cold: true)
      ..screen(_home, 0)
      ..screen(const ScreenView('Home'), 10)
      ..screen(const ScreenView('Home', props: {'tab': 'offers'}), 20)
      ..screen(const ScreenView('Home', props: {'tab': 'offers'}, route: 'another route'), 30);
    expect(it.names.where((name) => name == r'$pageview'), hasLength(3));
  });

  test('time in the background does not count, and the screen goes on afterwards', () {
    final it = visit()
      ..open(0, cold: true)
      ..screen(_cart, 0)
      ..close(5000)
      ..open(11000)
      ..screen(_home, 13000);
    expect(it.names,
        [r'$app_open', r'$pageview', r'$engagement', r'$app_background', r'$app_open', r'$pageleave', r'$pageview']);
    expect(it.props(r'$app_open'), {'cold': false});
    expect(it.props(r'$engagement'), {'engaged_ms': 5000});
    expect(it.props(r'$pageleave'), {'engaged_ms': 2000, 'total_engaged_ms': 7000, 'duration_ms': 7000});
    expect(it.sessions, hasLength(1));
  });

  test('after 30 minutes away a new session begins with the screen that is showing', () {
    final it = visit()
      ..open(0, cold: true)
      ..screen(_cart, 0)
      ..close(5000)
      ..open(5000 + 30 * _minute);
    expect(it.names.skip(4), [r'$app_open', r'$pageview']);
    expect(it.sessions, hasLength(2));
    expect(it.events.last['s'], it.sessions.last);
    expect(it.events.last['url'], endsWith('/Cart'));
    expect(it.events.last, isNot(contains('nv')));
    it.screen(_home, 5000 + 31 * _minute);
    expect(it.props(r'$pageleave')['duration_ms'], _minute);
  });

  test('a session that ends while the app is open makes way for a new one', () {
    final it = visit()
      ..open(0, cold: true)
      ..screen(_home, 0)
      ..event('tapped', 31 * _minute);
    expect(it.names, [r'$app_open', r'$pageview', r'$app_open', r'$pageview', 'tapped']);
    expect(it.props(r'$app_open'), {'cold': false});
    expect(it.events.last['s'], it.sessions.last);
    it.screen(_cart, 70 * _minute);
    expect(it.names.skip(5), [r'$app_open', r'$pageview']);
  });

  test('what the app does in the background belongs to the last visit', () {
    final it = visit()
      ..open(0, cold: true)
      ..screen(_home, 0)
      ..close(1000)
      ..event('song_finished', 40 * _minute);
    expect(it.names.last, 'song_finished');
    expect(it.sessions, hasLength(1));
  });

  test('calls made while the SDK was starting do not split the visit', () {
    final it = visit()..open(1000, cold: true);
    it
      ..screen(_home, 400)
      ..event('signed_in', 600);
    expect(it.sessions, hasLength(1));
    expect([for (final event in it.events) event['t']], everyElement(_start + 1000));
  });

  test('a device that slept does not count as being used', () {
    final it = visit()
      ..open(0, cold: true)
      ..screen(_home, 0)
      ..report(20 * _minute);
    expect(it.props(r'$engagement'), {'engaged_ms': _minute});
  });

  test('time stops while another window has the focus', () {
    final it = visit()
      ..open(0, cold: true)
      ..screen(_home, 0);
    it.tracker.pause(_start + 2000);
    it.tracker.resume(_start + 9000);
    it.report(10000);
    expect(it.names.skip(2), [r'$engagement', r'$engagement']);
    expect([
      for (final event in it.events.skip(2)) event['pr']
    ], [
      {'engaged_ms': 2000},
      {'engaged_ms': 1000},
    ]);
  });

  test('after signing out, a new visitor begins a session of their own', () {
    final it = visit()
      ..open(0, cold: true)
      ..screen(_home, 0)
      ..identify('user-42', 10, {'plan': 'pro'});
    expect(it.events.last, containsPair('i', 'user-42'));
    expect(it.props(r'$identify'), {'plan': 'pro'});
    it.reset(1000);
    expect(it.names.skip(3), [r'$pageleave', r'$app_open', r'$pageview']);
    expect(it.visitors.take(4).toSet(), hasLength(1));
    expect(it.visitors.last, isNot(it.visitors.first));
    expect(it.events.last, isNot(contains('i')));
    expect(it.events.last['s'], isNot(it.events.first['s']));
  });

  test('a launch that ended before the SDK was ready is told with its own times', () {
    const errors = [
      AppError({'message': 'no theme', 'fatal': false}, _start + 300),
      AppError({'message': 'handled'}, _start + 100, isCall: true),
    ];
    final it = visit()
      ..tracker.failedLaunch(_start + 200, errors)
      ..open(5 * _minute, cold: true)
      ..screen(_home, 5 * _minute);
    expect(it.names, [r'$app_open', r'$exception', r'$exception', r'$app_open', r'$pageview']);
    expect([for (final event in it.events) (event['t']! as int) - _start], [200, 300, 200, 5 * _minute, 5 * _minute]);
    expect(it.events.first['pr'], {'cold': true});
    expect(it.sessions.toSet(), hasLength(1), reason: 'the app was opened again within 30 minutes');
  });

  test('a failed launch of which nothing may be told leaves no visit', () {
    final unwanted = visit(const InsightFlowOptions(captureErrors: false))
      ..tracker.failedLaunch(_start, const [
        AppError({'message': 'no theme'}, _start)
      ]);
    expect(unwanted.events, isEmpty);
    expect(unwanted.sessions, isEmpty);

    final own = visit(const InsightFlowOptions(captureErrors: false))
      ..tracker.failedLaunch(_start, const [
        AppError({'message': 'handled'}, _start, isCall: true)
      ]);
    expect(own.names, [r'$app_open', r'$exception'], reason: 'the app asked for this one');
  });

  test('signing out before the SDK was ready does not lead into the past', () {
    const opened = 120 * _minute;
    final it = visit()
      ..open(opened, cold: true)
      ..screen(_home, opened)
      ..reset(0)
      ..event('searched', opened + 5);
    expect(it.names, [r'$app_open', r'$pageview', r'$pageleave', r'$app_open', r'$pageview', 'searched']);
    expect(it.sessions, hasLength(2), reason: 'one for each visitor');
    expect([for (final event in it.events) event['t']], everyElement(greaterThanOrEqualTo(_start + opened)));
  });

  test('the app decides which events leave the device', () {
    final it = visit(
      InsightFlowOptions(
        excludeEvents: ['secret', RegExp(r'^debug_')],
        beforeSend: (event) {
          if (event.name == 'broken') throw StateError('in the app');
          if (event.name == 'dropped') return null;
          if (event.name == 'changed') event.props = {'kept': event.props['kept']};
          if (event.name == 'moved') return InsightFlowEvent('moved', url: event.url, timestamp: 0, props: const {});
          return event;
        },
      ),
    )..open(0, cold: true);
    for (final name in ['secret', 'secret_santa', 'debug_x', 'broken', 'dropped', 'changed', 'moved']) {
      it.event(name, 1, const {'kept': 1, 'private': 2});
    }
    expect(it.names, [r'$app_open', 'secret_santa', 'broken', 'changed', 'moved']);
    expect(it.props('changed'), {'kept': 1});
    expect(it.events.last['t'], _start + 1, reason: 'an event cannot be moved in time');
  });

  test('properties that the server would refuse are left out', () {
    final it = visit()
      ..open(0, cold: true)
      ..event('large', 1, {'text': 'a' * 17000});
    expect(it.props('large'), {'_truncated': true});
  });

  test('the start time is only sent when performance is captured', () {
    final it = visit(const InsightFlowOptions(capturePerformance: false))..open(0, cold: true, startMs: 800);
    expect(it.props(r'$app_open'), {'cold': true});
  });

  test('a new process goes on with the session of the last one', () {
    final before = visit()
      ..open(0, cold: true)
      ..screen(_cart, 0)
      ..close(1000);
    before.tracker.identity.save();
    final after = visit()
      ..open(60000, cold: true)
      ..screen(_home, 60000);
    expect(after.events.first['s'], before.sessions.single);
    expect(after.sessions, before.sessions);
    expect(after.visitors.first, before.visitors.first);
    expect(after.events.last, containsPair('nv', 1));
  });
}
