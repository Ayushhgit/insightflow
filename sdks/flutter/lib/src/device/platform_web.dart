import 'dart:js_interop';
import 'dart:typed_data';

@JS('Intl.DateTimeFormat')
extension type _DateTimeFormat._(JSObject _) implements JSObject {
  external _DateTimeFormat();
  external _FormatOptions resolvedOptions();
}

extension type _FormatOptions._(JSObject _) implements JSObject {
  external String? get timeZone;
}

@JS('performance.now')
external double _millisecondsSinceNavigation();

@JS('document.referrer')
external String get _referrer;

String get platformName => 'web';

bool get hasWindows => true;

bool get inFlutterTest => false;

Map<String, Object?> hardwareDetails() => {};

String? readTimeZone() => _DateTimeFormat().resolvedOptions().timeZone;

/// The closest a page has to a process start: the moment its address was opened.
int? processStartedAt() => DateTime.now().millisecondsSinceEpoch - _millisecondsSinceNavigation().round();

String? get openedUrl => Uri.base.toString();

String? get referrer => _referrer.isEmpty ? null : _referrer;

/// Browsers only compress asynchronously. Frames then travel as plain JSON, which the format allows.
Uint8List? compress(Uint8List data) => null;
