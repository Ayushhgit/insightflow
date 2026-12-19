// The copy of Material inside Flutter works with every version; the package that replaces it needs the newest.
// ignore_for_file: deprecated_member_use
import 'dart:async';
import 'dart:convert';
import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:insightflow/insightflow.dart';
import 'package:insightflow/src/client.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'upload.dart';

const InsightFlowOptions _noPictures = InsightFlowOptions(captureSessions: false);

class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
        body: Column(
          children: [
            const Text('Corner Shop'),
            ElevatedButton(onPressed: () {}, child: const Text('Size guide')),
            ElevatedButton(
              onPressed: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const CartScreen())),
              child: const Text('Cart'),
            ),
            ElevatedButton(
              onPressed: () => throw StateError('Cart total is not a number'),
              child: const Text('Break things'),
            ),
          ],
        ),
      );
}

/// A screen with a bug in it.
class BrokenScreen extends StatelessWidget {
  const BrokenScreen({super.key});

  @override
  Widget build(BuildContext context) => throw StateError('no theme');
}

class CartScreen extends StatelessWidget {
  const CartScreen({super.key});

  @override
  Widget build(BuildContext context) => const Scaffold(body: Text('Your cart'));
}

/// The server, and a phone with the app on it.
class _World {
  _World(this.tester);

  final WidgetTester tester;
  final List<http.Request> requests = [];
  final List<Upload> uploads = [];
  Map<String, Object?> config = {};
  int status = 200;
  bool isOnline = true;

  /// How long the server takes to answer.
  Duration delay = Duration.zero;

  int get now => tester.binding.clock.now().millisecondsSinceEpoch;

  List<Map<String, Object?>> get events => [for (final upload in uploads) ...upload.events];

  List<Object?> get names => [for (final event in events) event['n']];

  Map<String, Object?> get lastProps => events.last['pr']! as Map<String, Object?>;

  Future<http.Response> _answer(http.Request request) async {
    if (!isOnline) throw http.ClientException('offline');
    requests.add(request);
    uploads.add(Upload(request.bodyBytes));
    if (delay > Duration.zero) await Future<void>.delayed(delay);
    return http.Response(jsonEncode({'ok': 1, 'accepted': 1, 'config': config}), status);
  }

  /// A new process: nothing is left of the last one but what it stored.
  void boot() {
    Client.instance.kill();
    Client.instance = Client(
      httpClient: MockClient(_answer),
      now: () => now,
      worksInTests: true,
    );
  }

  Future<void> launch({InsightFlowOptions options = _noPictures, Widget? app, int secondsUntilShown = 0}) async {
    boot();
    InsightFlow.start(projectId: 'if_test', apiHost: 'https://if.example/', options: options);
    await tester.pumpWidget(
      InsightFlowApp(
        key: UniqueKey(),
        child: app ?? MaterialApp(navigatorObservers: [InsightFlow.observer], home: const HomeScreen()),
      ),
    );
    await wait(secondsUntilShown);
    await showFirstFrame();
  }

  /// A launch that fails in its first build and ends before anything is on the screen.
  Future<void> launchAndDie({InsightFlowOptions options = _noPictures}) async {
    boot();
    InsightFlow.start(projectId: 'if_test', apiHost: 'https://if.example/', options: options);
    await tester.pumpWidget(InsightFlowApp(key: UniqueKey(), child: const BrokenScreen()));
    expect(tester.takeException(), isStateError);
    boot();
  }

  /// The engine says when the first frame is on the screen.
  Future<void> showFirstFrame() async {
    await tester.pump(const Duration(milliseconds: 300));
    tester.binding.platformDispatcher.onReportTimings!([
      FrameTiming(
        vsyncStart: 0,
        buildStart: 0,
        buildFinish: 0,
        rasterStart: 0,
        rasterFinish: 0,
        rasterFinishWallTime: tester.binding.clock.now().microsecondsSinceEpoch,
      ),
    ]);
    await tester.pump();
  }

  Future<void> wait(int seconds) => tester.pump(Duration(seconds: seconds));

  /// The way the system tells an app that it was opened, covered or left.
  Future<void> _tell(String channel, ByteData? message) =>
      tester.binding.defaultBinaryMessenger.handlePlatformMessage(channel, message, (_) {});

  Future<void> become(AppLifecycleState state) async {
    await _tell('flutter/lifecycle', const StringCodec().encodeMessage('$state'));
    await tester.pump();
  }

  Future<void> openLink(String link) => _tell(
        'flutter/navigation',
        const JSONMethodCodec().encodeMethodCall(MethodCall('pushRouteInformation', {'location': link, 'state': null})),
      );

  Future<void> flush() async {
    unawaited(InsightFlow.flush());
    await tester.pump();
  }
}

void main() {
  void scene(String description, Future<void> Function(_World it) play) {
    testWidgets(description, (tester) async {
      final onError = FlutterError.onError;
      final onPlatformError = PlatformDispatcher.instance.onError;
      final it = _World(tester);
      try {
        await play(it);
      } finally {
        Client.instance.kill();
        await it.wait(2); // for the last timers
        FlutterError.onError = onError;
        PlatformDispatcher.instance.onError = onPlatformError;
      }
    });
  }

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    PackageInfo.setMockInitialValues(
      appName: 'Corner Shop',
      packageName: 'com.example.shop',
      version: '1.2.3',
      buildNumber: '45',
      buildSignature: '',
    );
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(
      const MethodChannel('dev.fluttercommunity.plus/device_info'),
      (_) async => null,
    );
  });

  scene('the first launch asks for the settings before it says anything about the person', (it) async {
    await it.launch();
    expect(it.requests.map((request) => '${request.method} ${request.url}').toSet(), {'POST https://if.example/i'});
    expect(it.requests.first.headers['content-type'], startsWith('text/plain'));
    expect(it.uploads, hasLength(2));
    expect(it.uploads.first.fields.keys, ['k', 't', 'e']);
    expect(it.uploads.first.events, isEmpty);

    final fields = it.uploads.last.fields;
    expect(fields['k'], 'if_test');
    expect(fields['v'], InsightFlow.visitorId);
    expect(fields['fs'], isA<int>());
    expect(fields['a'], containsPair('id', 'com.example.shop'));
    expect(fields['d'], containsPair('vn', 1));
    expect(it.names, [r'$app_open', r'$pageview']);
    expect(it.events.first['pr'], {'cold': true, 'start_ms': isA<int>()});
    expect(it.events.first['s'], InsightFlow.sessionId);
    expect(it.events.last['url'], 'app://com.example.shop/Home');
  });

  scene('the next launch uses the settings it has, and goes on with the visit', (it) async {
    await it.launch();
    final visitor = InsightFlow.visitorId;
    final session = InsightFlow.sessionId;
    it.uploads.clear();
    await it.launch();
    expect(it.uploads, hasLength(1));
    expect(it.names, [r'$app_open', r'$pageview']);
    expect((InsightFlow.visitorId, InsightFlow.sessionId), (visitor, session));
  });

  scene('the visit begins when the app was opened, however long the SDK takes to get ready', (it) async {
    it.delay = const Duration(seconds: 10);
    final openedAt = it.now;
    await it.launch();
    await it.tester.tap(find.text('Cart'));
    await it.tester.pumpAndSettle();
    expect(it.events, isEmpty);
    it.delay = Duration.zero;
    await it.wait(11);
    expect(it.names, [r'$app_open', r'$pageview', r'$click', r'$pageleave', r'$pageview']);
    expect(it.events.first['t'], openedAt);
    expect(InsightFlow.sessionId, startsWith('${openedAt.toRadixString(36)}-'));
    expect([for (final event in it.events) event['t']], everyElement(greaterThanOrEqualTo(openedAt)));
  });

  scene('an app that was started in the background is opened when it is first seen', (it) async {
    await it.launch(secondsUntilShown: 600);
    expect(it.names, [r'$app_open', r'$pageview']);
    expect(it.events.first['pr'], {'cold': true});
    expect([for (final event in it.events) event['t']], everyElement(it.now));
    expect(InsightFlow.sessionId, startsWith('${it.now.toRadixString(36)}-'));
  });

  scene('taps, rage taps, screens and time', (it) async {
    await it.launch();
    it.uploads.clear();
    for (var i = 0; i < 4; i++) {
      await it.tester.tap(find.text('Size guide'));
      await it.tester.pump(const Duration(milliseconds: 150));
    }
    await it.wait(2);
    await it.tester.tap(find.text('Cart'));
    await it.tester.pumpAndSettle();
    await it.flush();
    expect(it.names, [
      for (var i = 0; i < 4; i++) r'$click',
      r'$rageclick',
      r'$click',
      r'$pageleave',
      r'$pageview',
      r'$engagement',
    ]);
    expect(it.events[0]['pr'], containsPair('text', 'Size guide'));
    expect(it.events[4]['pr'], allOf(containsPair('clicks', 4), containsPair('selector', 'Button "Size guide"')));
    expect(it.events[5]['pr'], containsPair('text', 'Cart'));
    expect((it.events[6]['pr']! as Map)['duration_ms'], inInclusiveRange(2600, 3000));
    expect(it.events[7]['url'], endsWith('/Cart'));
  });

  scene('what is waiting is sent every 15 seconds', (it) async {
    await it.launch();
    it.uploads.clear();
    InsightFlow.track('searched', {'for': 'tea'});
    await it.wait(14);
    expect(it.uploads, isEmpty);
    await it.wait(2);
    expect(it.names, ['searched', r'$engagement']);
    expect(it.events.first['pr'], {'for': 'tea'});
  });

  scene('the app goes to the background and comes back through a link', (it) async {
    await it.launch(app: const Directionality(textDirection: TextDirection.ltr, child: Text('shop')));
    await it.wait(5);
    await it.flush();
    it.uploads.clear();
    await it.wait(5);
    await it.become(AppLifecycleState.paused);
    expect(it.names, [r'$engagement', r'$app_background']);
    expect(it.events.first['pr'], {'engaged_ms': 5000});
    await it.wait(60);
    expect(it.uploads, hasLength(1), reason: 'nothing happens in the background');

    it.uploads.clear();
    await it.openLink('https://shop.example/offers/9f8b7c6d5e4f3a2b1c0d9e8f?token=SECRET&utm_source=mail');
    await it.become(AppLifecycleState.resumed);
    expect(it.names, [r'$app_open']);
    expect(it.lastProps, {'cold': false, 'link': 'https://shop.example/offers/[redacted]?utm_source=mail'});
  });

  scene('after a long time in the background a new visit begins', (it) async {
    await it.launch();
    final session = InsightFlow.sessionId;
    await it.become(AppLifecycleState.paused);
    await it.tester.pump(const Duration(minutes: 31));
    it.uploads.clear();
    await it.become(AppLifecycleState.resumed);
    expect(it.names, [r'$app_open', r'$pageview']);
    expect(InsightFlow.sessionId, isNot(session));
    expect(it.uploads.last.fields['d'], containsPair('vn', 2));
  });

  scene('an uncaught error is reported, and still reaches the app', (it) async {
    await it.launch();
    it.uploads.clear();
    await it.tester.tap(find.text('Break things'));
    expect(it.tester.takeException(), isStateError);
    await it.flush();
    final error = it.events.singleWhere((event) => event['n'] == r'$exception')['pr']! as Map<String, Object?>;
    expect(error['message'], 'Bad state: Cart total is not a number');
    expect(error['source'], contains('client_test.dart'));
    expect(error['fatal'], isFalse);
  });

  scene('an error that the app caught can be reported', (it) async {
    await it.launch();
    it.uploads.clear();
    InsightFlow.captureError(const FormatException('bad total'), props: {'cart': 3, 'message': 'mine'});
    await it.flush();
    expect(it.names.first, r'$exception');
    expect(
        it.events.first['pr'], allOf(containsPair('cart', 3), containsPair('message', 'FormatException: bad total')));
    expect(it.events.first['pr'], isNot(containsPair('fatal', true)));
  });

  scene('a launch that ended before the SDK was ready is reported by the next one', (it) async {
    final openedAt = it.now;
    await it.launchAndDie();
    await it.wait(60);
    await it.launch();
    expect(it.names, [r'$app_open', r'$exception', r'$app_open', r'$pageview']);
    expect(it.events[0], allOf(containsPair('t', openedAt), containsPair('pr', {'cold': true})));
    expect(it.events[1]['t'], inInclusiveRange(openedAt, openedAt + 1000));
    expect(it.events[1]['pr'], allOf(containsPair('message', 'Bad state: no theme'), containsPair('fatal', false)));
    expect({for (final event in it.events) event['s']}, {InsightFlow.sessionId}, reason: 'it is the same visit');

    it.uploads.clear();
    await it.launch();
    expect(it.names, [r'$app_open', r'$pageview'], reason: 'it is reported once');
  });

  scene('more than 30 minutes later it was a visit of its own', (it) async {
    await it.launchAndDie();
    await it.launchAndDie();
    await it.wait(31 * 60);
    await it.launch();
    expect(it.names, [r'$app_open', r'$exception', r'$app_open', r'$exception', r'$app_open', r'$pageview']);
    final sessions = [for (final event in it.events) event['s']];
    expect(sessions.take(4).toSet(), hasLength(1));
    expect(sessions.skip(4).toSet(), {InsightFlow.sessionId});
    expect(sessions.first, isNot(InsightFlow.sessionId));
    expect(it.uploads.last.fields['d'], containsPair('vn', 2));
  });

  scene('a launch whose errors must not be reported leaves no empty visit', (it) async {
    for (final options in [
      const InsightFlowOptions(captureSessions: false, excludeEvents: [r'$exception']),
      InsightFlowOptions(captureSessions: false, beforeSend: (event) => event.name == r'$exception' ? null : event),
    ]) {
      await it.launchAndDie(options: options);
      await it.wait(31 * 60);
      await it.launch(options: options);
      expect(it.names, [r'$app_open', r'$pageview']);
      it.uploads.clear();
    }

    it.config = {'capture_errors': false};
    InsightFlow.track('searched');
    await it.flush(); // the answer says that errors are not wanted any more
    await it.launchAndDie();
    await it.wait(31 * 60);
    it.uploads.clear();
    await it.launch();
    expect(it.names, [r'$app_open', r'$pageview']);
  });

  scene('an error in the first build is reported once when the app goes on', (it) async {
    await it.launch(app: const BrokenScreen());
    expect(it.tester.takeException(), isStateError);
    await it.flush();
    expect(it.names.where((name) => name == r'$exception'), hasLength(1));
    it.uploads.clear();
    await it.launch();
    expect(it.names, [r'$app_open', r'$pageview']);
  });

  scene('an app that fails before it shows anything is reported all the same', (it) async {
    await it.become(AppLifecycleState.resumed);
    it.boot();
    InsightFlow.start(projectId: 'if_test', apiHost: 'https://if.example', options: _noPictures);
    FlutterError.reportError(FlutterErrorDetails(exception: StateError('no configuration')));
    expect(it.tester.takeException(), isStateError);
    await it.wait(1);
    expect(it.uploads, isEmpty);
    await it.wait(1);
    expect(it.names, [r'$app_open', r'$exception']);
  });

  scene('an error in the background does not make a visit', (it) async {
    await it.become(AppLifecycleState.paused);
    it.boot();
    InsightFlow.start(projectId: 'if_test', apiHost: 'https://if.example', options: _noPictures);
    InsightFlow.captureError('no network');
    await it.wait(60);
    expect(it.uploads, isEmpty);
    await it.become(AppLifecycleState.resumed);
    await it.launch();
    expect(it.names, [r'$app_open', r'$pageview'], reason: 'nor does the next launch make one of it');
  });

  scene('what could not be sent is sent by the next process', (it) async {
    await it.launch();
    it
      ..uploads.clear()
      ..isOnline = false;
    InsightFlow.track('paid', {'total': 180});
    await it.become(AppLifecycleState.paused);
    it.isOnline = true;
    await it.become(AppLifecycleState.resumed);
    await it.launch();
    expect(it.names, containsAllInOrder(['paid', r'$app_background', r'$app_open']));
  });

  scene('nothing is stored or sent before consent', (it) async {
    const options = InsightFlowOptions(captureSessions: false, requireConsent: true);
    final preferences = await SharedPreferences.getInstance();
    await it.launch(options: options);
    InsightFlow.track('before');
    await it.wait(30);
    expect(it.uploads, isEmpty);
    expect(preferences.getKeys(), isEmpty);

    InsightFlow.setConsent(true);
    await it.tester.pump();
    expect(it.names, [r'$app_open', r'$pageview', 'before']);
    expect(preferences.getString('insightflow.consent'), '1');

    InsightFlow.setConsent(false);
    InsightFlow.track('after');
    await it.wait(30);
    expect(it.names, isNot(contains('after')));
    expect(InsightFlow.visitorId, isNull);
    expect(preferences.getKeys(), {'insightflow.consent'});

    it.uploads.clear();
    await it.launch(options: options);
    await it.wait(30);
    expect(it.uploads, isEmpty);
  });

  scene('the project can ask for consent, too', (it) async {
    it.config = {'require_consent': true};
    await it.launch();
    await it.wait(30);
    expect(it.uploads.single.fields, isNot(contains('v')));
    expect((await SharedPreferences.getInstance()).getKeys(), isEmpty);
    InsightFlow.setConsent(true);
    await it.tester.pump();
    expect(it.names, [r'$app_open', r'$pageview']);
  });

  scene('an app that first starts offline asks the project before it says anything about the person', (it) async {
    it
      ..isOnline = false
      ..config = {'require_consent': true};
    await it.launch();
    InsightFlow.track('bought');
    await it.wait(20);
    it.isOnline = true;
    await it.wait(120);
    expect(it.uploads.single.fields.keys, ['k', 't', 'e']);
    expect(InsightFlow.visitorId, isNull);
    expect((await SharedPreferences.getInstance()).getKeys(), isNot(contains('insightflow.queue')));
  });

  scene('without consent no error is kept on the device', (it) async {
    const options = InsightFlowOptions(captureSessions: false, requireConsent: true);
    final preferences = await SharedPreferences.getInstance();
    await it.launchAndDie(options: options);
    expect(preferences.getKeys(), isEmpty);
    await it.launch(options: options);
    InsightFlow.setConsent(true);
    await it.tester.pump();
    expect(it.names, [r'$app_open', r'$pageview']);

    // What the project asks for is known only when the server has answered. Then the error goes.
    InsightFlow.setConsent(false);
    await preferences.clear();
    it
      ..uploads.clear()
      ..config = {'require_consent': true};
    await it.launch(app: const BrokenScreen());
    expect(it.tester.takeException(), isStateError);
    await it.wait(5);
    expect(preferences.getKeys(), isEmpty);
    InsightFlow.setConsent(true);
    await it.wait(5);
    expect(it.names.first, r'$app_open');
    expect(it.names, isNot(contains(r'$exception')), reason: 'it happened before consent was given');
  });

  scene('consent given within a minute covers the visit from its start', (it) async {
    final openedAt = it.now;
    await it.launch(options: const InsightFlowOptions(captureSessions: false, requireConsent: true));
    await it.wait(5);
    final calledAt = it.now;
    InsightFlow.track('subscribed');
    await it.wait(10);
    InsightFlow.setConsent(true);
    await it.tester.pump();
    expect(
      [for (final event in it.events) (event['n'], event['t'])],
      [(r'$app_open', openedAt), (r'$pageview', openedAt), ('subscribed', calledAt)],
    );
  });

  scene('calls that waited hours for consent make one visit', (it) async {
    await it.launch(options: const InsightFlowOptions(captureSessions: false, requireConsent: true));
    await it.tester.tap(find.text('Size guide'));
    InsightFlow.identify('user-42');
    InsightFlow.track('subscribed');
    await it.wait(2 * 3600);
    InsightFlow.setConsent(true);
    await it.tester.pump();
    expect(it.names, [r'$app_open', r'$pageview', r'$identify', 'subscribed']);
    expect([for (final event in it.events) event['t']], everyElement(it.now));
    expect({for (final event in it.events) event['s']}, {InsightFlow.sessionId});
  });

  scene('consent that comes while the app is away begins the visit when the person is back', (it) async {
    await it.launch(options: const InsightFlowOptions(captureSessions: false, requireConsent: true));
    await it.become(AppLifecycleState.paused);
    InsightFlow.setConsent(true);
    await it.wait(600);
    expect(it.uploads, isEmpty);
    await it.become(AppLifecycleState.resumed);
    expect(it.names, [r'$app_open', r'$pageview']);
    expect([for (final event in it.events) event['t']], everyElement(it.now));
  });

  scene('the project can turn things off', (it) async {
    it.config = {'capture_clicks': false, 'capture_errors': false};
    await it.launch();
    it.uploads.clear();
    await it.tester.tap(find.text('Size guide'));
    await it.tester.tap(find.text('Break things'));
    expect(it.tester.takeException(), isStateError);
    await it.flush();
    expect(it.names, isNot(anyOf(contains(r'$click'), contains(r'$exception'))));
  });

  scene('an install that is not in the sample says nothing', (it) async {
    it.config = {'sample_rate': 0};
    await it.launch();
    InsightFlow.track('bought');
    await it.wait(30);
    expect(it.uploads.single.events, isEmpty);
    expect(InsightFlow.sessionId, isNull);
  });

  scene('an unknown project key stops everything until the next launch', (it) async {
    it.status = 404;
    await it.launch();
    InsightFlow.track('bought');
    await it.wait(60);
    expect(it.uploads, hasLength(1));
  });

  scene('signing out makes the next person a stranger', (it) async {
    await it.launch();
    InsightFlow.identify('user-42', {'plan': 'pro'});
    final visitor = InsightFlow.visitorId;
    InsightFlow.reset();
    expect(InsightFlow.visitorId, isNot(visitor));
    InsightFlow.track('searched');
    await it.flush();
    final identified = it.events.singleWhere((event) => event['n'] == r'$identify');
    expect(identified, allOf(containsPair('i', 'user-42'), containsPair('pr', {'plan': 'pro'})));
    expect(it.uploads.last.fields['v'], InsightFlow.visitorId);
    expect(it.events.last, isNot(contains('i')));
  });

  scene('an app without an observer still has a first screen', (it) async {
    await it.launch(app: const MaterialApp(home: CartScreen()));
    await it.wait(2);
    await it.flush();
    expect(it.events.where((event) => event['n'] == r'$pageview').single['url'], endsWith('/Cart'));
    InsightFlow.screen('Checkout', {'step': 2});
    await it.flush();
    final shown = it.events.lastWhere((event) => event['n'] == r'$pageview');
    expect(shown['url'], endsWith('/Checkout'));
    expect(shown['pr'], {'step': 2});
  });

  scene('runApp does it all in one line', (it) async {
    it.boot();
    InsightFlow.runApp(
      MaterialApp(navigatorObservers: [InsightFlow.observer], home: const HomeScreen()),
      projectId: 'if_test',
      apiHost: 'https://if.example',
      options: _noPictures,
    );
    await it.showFirstFrame();
    await it.tester.tap(find.text('Size guide'));
    await it.flush();
    expect(it.names, containsAllInOrder([r'$app_open', r'$pageview', r'$click']));
  });

  scene('starting twice, as after a hot reload, starts once', (it) async {
    await it.launch();
    InsightFlow.start(projectId: 'if_other', apiHost: 'https://other.example');
    await it.wait(1);
    expect(it.names.where((name) => name == r'$app_open'), hasLength(1));
  });

  scene('calls without start do no harm', (it) async {
    Client.instance = Client();
    InsightFlow.track('early');
    InsightFlow.identify('user-42');
    InsightFlow.screen('Home');
    InsightFlow.reset();
    InsightFlow.captureError('only text');
    InsightFlow.setConsent(true);
    await it.flush();
    expect(InsightFlow.visitorId, isNull);
  });

  scene('a visit has pictures of its screens', (it) async {
    await it.launch(options: const InsightFlowOptions());
    Future<void> develop() async {
      // The engine and the packing work outside of the test's own time.
      for (var i = 0; i < 60; i++) {
        await it.tester.pump(const Duration(milliseconds: 100));
        await it.tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
      }
      await it.flush();
    }

    await develop();
    await it.tester.tap(find.text('Cart'));
    await it.tester.pumpAndSettle();
    await develop();
    final uploads = it.uploads.where((upload) => upload.frames.isNotEmpty);
    expect(uploads.map((upload) => upload.fields['rs']).toSet(), {InsightFlow.sessionId});
    final frames = [for (final upload in uploads) ...upload.frames];
    final events = [for (final frame in frames) ...frame.events];
    expect(events.take(2).map((event) => event['type']), [1, 2]);
    expect(
      [
        for (final event in events)
          if (event['type'] == 1) (event['data']! as Map)['href']
      ],
      ['app://com.example.shop/Home', 'app://com.example.shop/Cart'],
    );
    expect(events.where((event) => event['type'] == 5), hasLength(1));
    expect([for (final frame in frames) frame.number], [for (var i = 0; i < frames.length; i++) i]);
  });
}
