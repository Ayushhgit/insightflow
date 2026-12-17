import 'dart:ui';

import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:insightflow/src/capture/errors.dart';

void main() {
  late List<Map<String, Object?>> reported;
  late List<Object> passedOn;
  late Errors errors;
  var now = 0;

  setUp(() {
    reported = [];
    passedOn = [];
    errors = Errors(now: () => now, onError: (props, at) => reported.add(props));
    final flutterHandler = FlutterError.onError;
    final platformHandler = PlatformDispatcher.instance.onError;
    addTearDown(() {
      FlutterError.onError = flutterHandler;
      PlatformDispatcher.instance.onError = platformHandler;
    });
    FlutterError.onError = (details) => passedOn.add(details.exception);
    PlatformDispatcher.instance.onError = (error, stack) {
      passedOn.add(error);
      return true;
    };
  });

  void flutterError(Object error, {bool silent = false}) =>
      FlutterError.onError!(FlutterErrorDetails(exception: error, stack: StackTrace.current, silent: silent));

  test('errors are reported and still reach the handlers that were there before', () {
    errors.listen();
    final first = StateError('Cart total is not a number');
    final second = Exception('no connection');
    flutterError(first);
    expect(PlatformDispatcher.instance.onError!(second, StackTrace.current), isTrue);
    expect(passedOn, [first, second]);
    expect([for (final props in reported) props['message']], [
      'Bad state: Cart total is not a number',
      'Exception: no connection',
    ]);
    expect(reported.map((props) => props['fatal']), [false, false]);
    expect(reported.first['source'], contains('errors_test.dart:'));
    expect(reported.first['stack'], contains('errors_test.dart:'));
  });

  test('listening twice, as after a hot reload, reports nothing twice', () {
    errors
      ..listen()
      ..listen();
    flutterError(StateError('once'));
    expect(reported, hasLength(1));
    expect(passedOn, hasLength(1));
  });

  test('a handler that the app sets later is kept, and so is the one it calls', () {
    errors.listen();
    final ours = FlutterError.onError!;
    final seen = <Object>[];
    FlutterError.onError = (details) {
      seen.add(details.exception);
      ours(details);
    };
    errors.listen();
    flutterError(StateError('all three'));
    expect(reported, hasLength(1));
    expect(seen, hasLength(1));
    expect(passedOn, hasLength(1));
  });

  test('an error that arrives twice is reported once, and a repeated one five times', () {
    final error = StateError('twice');
    errors
      ..uncaught(error, null)
      ..uncaught(error, null);
    expect(reported, hasLength(1));
    for (var i = 0; i < 20; i++) {
      errors.uncaught(StateError('in every frame'), null);
    }
    expect(reported, hasLength(6));
  });

  test('silent errors are none', () {
    errors.listen();
    flutterError(StateError('an image did not load'), silent: true);
    expect(reported, isEmpty);
    expect(passedOn, hasLength(1));
  });

  test('the source is the first line of the app itself', () {
    final props = describeError(
      FormatException('x' * 600),
      StackTrace.fromString('''
#0      List.[] (dart:core-patch/growable_array.dart:264:36)
#1      State.setState (package:flutter/src/widgets/framework.dart:1203:30)
#2      CartState.checkout (package:shop/cart.dart:42:7)
#3      main (package:shop/main.dart:3:3)'''),
    );
    expect(props['source'], 'package:shop/cart.dart:42:7');
    expect(props['message'], hasLength(500));
    expect(describeError('only text', null), {'message': 'only text', 'source': '', 'stack': ''});
  });
}
