import 'dart:ffi' show Abi;
import 'dart:io';
import 'dart:typed_data';

import 'native.dart';

/// `android`, `ios`, `macos`, `windows` or `linux`.
String get platformName => Platform.operatingSystem;

/// True where an app shares the screen with others, so that losing the focus means it is not being used.
bool get hasWindows => Platform.isMacOS || Platform.isWindows || Platform.isLinux;

/// True under `flutter test`, where nothing should be tracked.
bool get inFlutterTest => Platform.environment.containsKey('FLUTTER_TEST');

/// What only the operating system knows.
Map<String, Object?> hardwareDetails() => {
      'cpu': Platform.numberOfProcessors,
      'arch': Abi.current().toString().split('_').last,
      'mem': _memory(),
    };

/// Memory in GB. The kernel keeps a part for itself, so the number is rounded up.
int? _memory() {
  try {
    final total = RegExp(r'MemTotal:\s+(\d+) kB').firstMatch(File('/proc/meminfo').readAsStringSync());
    return total == null ? null : (int.parse(total[1]!) / (1024 * 1024)).ceil();
  } on FileSystemException {
    return null; // not Android or Linux
  }
}

/// IANA name of the time zone.
String? readTimeZone() => nativeTimeZone();

/// When this process started, in milliseconds since the epoch.
int? processStartedAt() => nativeProcessStart();

/// The address the app was opened with, and the page that linked to it. Only a browser knows them.
String? get openedUrl => null;
String? get referrer => null;

Uint8List? compress(Uint8List data) {
  final packed = gzip.encode(data);
  return packed is Uint8List ? packed : Uint8List.fromList(packed);
}
