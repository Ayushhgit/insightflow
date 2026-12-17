import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:insightflow/src/device/about.dart';
import 'package:insightflow/src/device/platform.dart';
import 'package:package_info_plus/package_info_plus.dart';

void main() {
  test('the version sent to the server is that of the package', () {
    expect(File('pubspec.yaml').readAsStringSync(), contains('\nversion: $sdkVersion\n'));
  });

  test('the operating system says when this process started', () {
    final started = processStartedAt()!;
    final age = DateTime.now().millisecondsSinceEpoch - started;
    expect(age, inInclusiveRange(0, const Duration(minutes: 30).inMilliseconds));
    expect((processStartedAt()! - started).abs(), lessThan(1000));
  });

  test('the operating system knows the time zone by its international name', () {
    final zone = readTimeZone();
    expect(zone, anyOf('UTC', 'Etc/UTC', contains('/')));
  });

  testWidgets('without any plugin there still is enough to say', (tester) async {
    final about = (await tester.runAsync(About.read))!;
    expect(about.appId, 'app');
    expect(about.app, {'pl': Platform.operatingSystem, 'fw': 'flutter', 'sdk': sdkVersion});
    final device = about.device(visit: 3);
    expect(device['vn'], 3);
    expect(device['sc'], matches(r'^\d+x\d+$'));
    expect(device['vp'], '800x600');
    expect(device['dpr'], 3);
    expect(device['fsz'], 1);
    expect(device['cs'], 'light');
    expect(device['ln'], 'en-US');
    expect(device['cpu'], greaterThan(0));
    expect(device['arch'], isIn(['x64', 'arm64']));
    expect(device.values, everyElement(isNotNull));
  });

  testWidgets('the app is described by its package', (tester) async {
    PackageInfo.setMockInitialValues(
      appName: 'Corner Shop',
      packageName: 'com.example.shop',
      version: '1.2.3',
      buildNumber: '45',
      buildSignature: '',
      installerStore: 'com.android.vending',
    );
    final about = (await tester.runAsync(About.read))!;
    expect(about.appId, 'com.example.shop');
    expect(about.app, {
      'pl': Platform.operatingSystem,
      'fw': 'flutter',
      'sdk': sdkVersion,
      'id': 'com.example.shop',
      'v': '1.2.3',
      'b': '45',
      'in': 'com.android.vending',
    });
  });
}
