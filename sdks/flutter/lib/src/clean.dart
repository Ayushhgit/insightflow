/// Keeps personal data out of what is sent, and makes sure the rest can be sent (docs/app-protocol.md, "Screens" and
/// "Tap targets").
library;

import 'dart:convert';

final RegExp _digit = RegExp(r'\d');
final RegExp _signIn = RegExp('//[^@/]*@');
final RegExp _space = RegExp(r'\s+');
final RegExp _notAscii = RegExp(r'[^\x00-\x7f]+');
final RegExp _email = RegExp(r'[^\s@]+@[^\s@]+');
final RegExp _longNumber = RegExp(r'\d{6,}');

/// Characters that icon fonts draw as pictures.
final RegExp _iconGlyph = RegExp('[\u{e000}-\u{f8ff}\u{f0000}-\u{10fffd}]', unicode: true);

/// A link without the parts that may hold a sign-in token: no fragment, only `utm_` parameters, and `[redacted]` for
/// long path segments with a digit in them.
String cleanUrl(String url) {
  final address = url.split(RegExp('[?#]')).first;
  final scheme = address.indexOf('://');
  final slash = scheme < 0 ? 0 : address.indexOf('/', scheme + 3);
  final origin = slash < 0 ? address : address.substring(0, slash);
  final path = slash < 0 ? '' : address.substring(slash);
  final campaign = campaignOf(url);
  return [
    origin.replaceFirst(_signIn, '//'),
    path.split('/').map((segment) => _mayBeToken(segment) ? '[redacted]' : segment).join('/'),
    if (campaign.isNotEmpty) '?$campaign',
  ].join();
}

/// The `utm_` parameters of a link, as a query string.
String campaignOf(String url) {
  final query = url.split('#').first.split('?').skip(1).join('&');
  return query.split('&').where((pair) => pair.startsWith('utm_')).join('&');
}

bool _mayBeToken(String segment) {
  final text = decodeSegment(segment);
  return text.length >= 20 && text.contains(_digit);
}

/// [segment] without percent encoding, or as it is when the encoding is broken.
String decodeSegment(String segment) {
  try {
    // Dart does not decode text that also has characters which should have been encoded.
    return Uri.decodeComponent(segment.replaceAllMapped(_notAscii, (match) => Uri.encodeComponent(match[0]!)));
  } on ArgumentError {
    return segment;
  } on FormatException {
    return segment;
  }
}

/// The address of a screen: `app://{bundle id}/{name}`.
String screenUrl(String appId, String name) {
  final path = name.split('/').where((part) => part.isNotEmpty).map(Uri.encodeComponent).join('/');
  return cleanUrl('app://$appId/$path');
}

/// A label as the user sees it, on one line, without email addresses and long numbers.
String cleanText(String text) {
  final line = text
      .replaceAll(_iconGlyph, ' ')
      .replaceAll(_space, ' ')
      .trim()
      .replaceAll(_email, '[email]')
      .replaceAll(_longNumber, '[number]');
  return shorten(line, 60);
}

/// The first [max] characters of [text], without cutting an emoji in half.
String shorten(String text, int max) {
  if (text.length <= max) return text;
  final cutsPair = (text.codeUnitAt(max - 1) & 0xfc00) == 0xd800;
  return text.substring(0, cutsPair ? max - 1 : max);
}

/// A copy of [props] that is sure to encode as JSON, whatever the app put in.
Map<String, Object?> jsonProps(Map<String, Object?>? props) =>
    {for (final MapEntry(:key, :value) in (props ?? const {}).entries) key: _jsonValue(value, 0)};

/// [props], unless they take more than [max] characters as JSON. The server takes 16 KB of properties per event.
Map<String, Object?> limitProps(Map<String, Object?> props, {int max = 16 * 1024}) =>
    jsonEncode(props).length > max ? const {'_truncated': true} : props;

Object? _jsonValue(Object? value, int depth) {
  if (value == null || value is bool || value is int || value is String) return value;
  if (value is double) return value.isFinite ? value : null;
  if (value is DateTime) return value.toIso8601String();
  if (value is Enum) return value.name;
  if (depth == 8) return null; // ends a collection that contains itself
  if (value is Map) return {for (final e in value.entries) '${e.key}': _jsonValue(e.value, depth + 1)};
  if (value is Iterable) return [for (final item in value) _jsonValue(item, depth + 1)];
  return value.toString();
}
