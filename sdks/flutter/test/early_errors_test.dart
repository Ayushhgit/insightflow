import 'package:flutter_test/flutter_test.dart';
import 'package:insightflow/src/capture/errors.dart';
import 'package:insightflow/src/early_errors.dart';
import 'package:insightflow/src/store.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  late Store store;

  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    store = await Store.open();
  });

  test('the next launch finds the errors, with their own times', () {
    EarlyErrors(store)
      ..add(const AppError({'message': 'no theme', 'fatal': false}, 1005), launchedAt: 1000)
      ..add(const AppError({'message': 'handled'}, 1010, isCall: true), launchedAt: 1000);
    final launch = EarlyErrors(store).earlier.single;
    expect(launch.at, 1000);
    expect(launch.errors.map((error) => (error.at, error.isCall)), [(1005, false), (1010, true)]);
    expect(launch.errors.first.props, {'message': 'no theme', 'fatal': false});
  });

  test('an app that fails again and again does not fill the device', () {
    for (var launch = 0; launch < 8; launch++) {
      final errors = EarlyErrors(store);
      for (var i = 0; i < 20; i++) {
        errors.add(AppError({'message': '$i'}, launch * 100 + i), launchedAt: launch * 100);
      }
    }
    final launches = EarlyErrors(store).earlier;
    expect(launches.map((launch) => launch.at), [300, 400, 500, 600, 700]);
    expect(launches.map((launch) => launch.errors.length).toSet(), {5});
  });

  test('what has been reported is forgotten', () {
    EarlyErrors(store).add(const AppError({}, 1), launchedAt: 1);
    final errors = EarlyErrors(store)..forget();
    expect(errors.earlier, isEmpty);
    expect(store.read(Store.earlyErrors), isNull);
  });

  test('damaged data is no reason to fail', () async {
    for (final text in ['', '[]', '{"launches":[1,{"at":2},{"at":3,"errors":[4,{"at":5}]}]}']) {
      await store.write(Store.earlyErrors, text);
      expect(EarlyErrors(store).earlier.expand((launch) => launch.errors), isEmpty);
    }
  });
}
