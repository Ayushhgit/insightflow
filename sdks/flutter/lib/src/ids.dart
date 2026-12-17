import 'dart:math';

final Random _random = _bestRandom();

Random _bestRandom() {
  try {
    return Random.secure();
  } on UnsupportedError {
    return Random();
  }
}

/// [length] random hexadecimal digits.
String randomHex(int length) => [for (var i = 0; i < length; i++) _random.nextInt(16).toRadixString(16)].join();

/// A random UUID (version 4).
String uuid() {
  final variant = (8 + _random.nextInt(4)).toRadixString(16);
  return '${randomHex(8)}-${randomHex(4)}-4${randomHex(3)}-$variant${randomHex(3)}-${randomHex(12)}';
}

/// A session id. The server reads the session's start from the part before the dash.
String sessionIdAt(int ms) => '${ms.toRadixString(36)}-${randomHex(12)}';

/// A fixed point between 0 and 1 for [id], for sampling: 32-bit FNV-1a divided by its largest value.
double unitOf(String id) {
  var hash = 2166136261;
  for (final char in id.codeUnits) {
    hash ^= char;
    // In two halves, because the whole product does not fit the 53 bits a number has on the web.
    hash = ((hash & 0xffff) * 16777619 + ((((hash >> 16) * 16777619) & 0xffff) << 16)) & 0xffffffff;
  }
  return hash / 4294967295;
}
