import 'dart:async';
import 'dart:ui' show Brightness, FlutterView;

import 'package:device_info_plus/device_info_plus.dart';
import 'package:flutter/widgets.dart';
import 'package:package_info_plus/package_info_plus.dart';

import 'platform.dart';

/// Version of this package, as in pubspec.yaml.
const String sdkVersion = '0.1.0';

/// A plugin that does not answer must not keep the SDK from starting.
const Duration _patience = Duration(seconds: 5);

/// What is said about the app and the device (docs/app-protocol.md, "Upload"). Nothing in here needs a permission or
/// identifies a person; the names people give their devices are left out on purpose.
class About {
  About({required this.appId, required this.app, required this.timeZone, required Map<String, Object?> device})
      : _device = device;

  /// Reads everything. A missing plugin only leaves gaps.
  static Future<About> read() async {
    final (app, device) = await (_readApp(), _readDevice()).wait;
    return About(appId: app['id'] as String? ?? 'app', app: app, timeZone: readTimeZone(), device: device);
  }

  final String appId;

  /// The `a` object of an upload.
  final Map<String, Object?> app;

  /// IANA name.
  final String? timeZone;

  final Map<String, Object?> _device;

  /// The `d` object of an upload, with the screen as it is now. [visit] counts the visits of this install.
  Map<String, Object?> device({required int visit}) =>
      {..._device, ..._readDisplay(), if (timeZone != null) 'tz': timeZone, 'vn': visit};
}

Future<Map<String, Object?>> _readApp() async {
  final app = <String, Object?>{'pl': platformName, 'fw': 'flutter', 'sdk': sdkVersion};
  try {
    final package = await PackageInfo.fromPlatform().timeout(_patience);
    app.addAll({
      if (package.packageName.isNotEmpty) 'id': package.packageName,
      if (package.version.isNotEmpty) 'v': package.version,
      if (package.buildNumber.isNotEmpty) 'b': package.buildNumber,
      if (package.installerStore case final String store when store.isNotEmpty) 'in': store,
    });
  } catch (_) {
    // No plugin, as in tests.
  }
  return app;
}

Future<Map<String, Object?>> _readDevice() async {
  final details = hardwareDetails();
  try {
    // From the plugin's raw values: newer details then work without giving up its older versions.
    final raw = (await DeviceInfoPlugin().deviceInfo.timeout(_patience)).data;
    details.addAll(_deviceDetails(raw));
  } catch (_) {
    // As above.
  }
  return details..removeWhere((_, value) => value == null);
}

Map<String, Object?> _deviceDetails(Map<String, Object?> raw) {
  switch (platformName) {
    case 'android':
      final version = raw['version'] as Map<Object?, Object?>? ?? const {};
      final features = raw['systemFeatures'] as List<Object?>? ?? const [];
      return {
        'mf': _capitalised(raw['manufacturer']),
        'mdl': raw['model'],
        'osv': version['release'],
        'api': version['sdkInt'],
        'emu': _emulator(raw),
        'ff': features.contains('android.software.leanback') ? 'tv' : _phoneOrTablet(),
      };
    case 'ios':
      final machine = raw['utsname'] as Map<Object?, Object?>? ?? const {};
      return {
        'mf': 'Apple',
        'mdl': raw['modelName'] ?? machine['machine'],
        'osv': raw['systemVersion'],
        'mem': _gigabytes(raw['physicalRamSize'], 1024),
        'emu': _emulator(raw),
        'ff': '${raw['model']}'.contains('iPad') ? 'tablet' : 'phone',
      };
    case 'macos':
      return {
        'mf': 'Apple',
        'mdl': raw['modelName'] ?? raw['model'],
        'osv': [raw['majorVersion'], raw['minorVersion'], raw['patchVersion']].nonNulls.join('.'),
        'mem': _gigabytes(raw['memorySize'], 1024 * 1024 * 1024),
        'ff': 'desktop',
      };
    case 'windows':
      return {
        'osv': [raw['majorVersion'], raw['minorVersion'], raw['buildNumber']].nonNulls.join('.'),
        'mem': _gigabytes(raw['systemMemoryInMegabytes'], 1024),
        'ff': 'desktop',
      };
    case 'linux':
      return {'osv': raw['versionId'], 'ff': 'desktop'};
    case 'web':
      // The form factor and the versions come from the user agent, on the server.
      return {'cpu': raw['hardwareConcurrency'], 'mem': raw['deviceMemory'], 'tp': raw['maxTouchPoints']};
  }
  return const {};
}

int? _emulator(Map<String, Object?> raw) => raw['isPhysicalDevice'] == false ? 1 : null;

int? _gigabytes(Object? size, int perGigabyte) => size is num && size > 0 ? (size / perGigabyte).ceil() : null;

String? _capitalised(Object? name) =>
    name is String && name.isNotEmpty ? name[0].toUpperCase() + name.substring(1) : null;

/// Android's own rule: a tablet is at least 600 logical pixels wide, whichever way it is held.
String _phoneOrTablet() => (_screenSize()?.shortestSide ?? 0) >= 600 ? 'tablet' : 'phone';

FlutterView? _view() {
  final dispatcher = WidgetsBinding.instance.platformDispatcher;
  return dispatcher.implicitView ?? dispatcher.views.firstOrNull;
}

Size? _screenSize() {
  try {
    final display = _view()?.display;
    return display == null ? null : display.size / display.devicePixelRatio;
  } catch (_) {
    return null; // the display is not known yet
  }
}

/// Size of the app's window in logical pixels.
Size windowSize() {
  final view = _view();
  return view == null ? Size.zero : view.physicalSize / view.devicePixelRatio;
}

Map<String, Object?> _readDisplay() {
  final view = _view();
  if (view == null) return const {};
  final dispatcher = view.platformDispatcher;
  final screen = _screenSize();
  final features = dispatcher.accessibilityFeatures;
  final locales = [
    for (final locale in dispatcher.locales)
      if (locale.languageCode != 'und') locale.toLanguageTag(),
  ];
  return {
    if (screen != null) 'sc': _dimensions(screen),
    'vp': _dimensions(windowSize()),
    'dpr': _rounded(view.devicePixelRatio),
    'fsz': _rounded(MediaQueryData.fromView(view).textScaler.scale(100) / 100),
    'cs': dispatcher.platformBrightness == Brightness.dark ? 'dark' : 'light',
    if (features.disableAnimations || features.reduceMotion) 'rm': 1,
    if (locales.isNotEmpty) 'ln': locales.first,
    if (locales.isNotEmpty) 'lns': locales.take(6).join(','),
  };
}

String _dimensions(Size size) => '${size.width.round()}x${size.height.round()}';

double _rounded(double value) => (value * 100).round() / 100;
