import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

/// What the SDK keeps on the device, in the app's shared preferences. Where the plugin is missing, as in tests, values
/// last as long as the process.
class Store {
  Store._(this._preferences);

  /// Opens the store. Never fails.
  static Future<Store> open() async {
    try {
      return Store._(await SharedPreferences.getInstance());
    } catch (_) {
      return Store._(null);
    }
  }

  static const String visitor = 'insightflow.visitor';
  static const String session = 'insightflow.session';
  static const String queue = 'insightflow.queue';
  static const String settings = 'insightflow.settings';
  static const String earlyErrors = 'insightflow.early_errors';
  static const String consent = 'insightflow.consent';

  final SharedPreferences? _preferences;
  final Map<String, String> _values = {};

  /// The text saved under [key].
  String? read(String key) {
    final preferences = _preferences;
    if (preferences == null) return _values[key];
    try {
      return preferences.getString(key);
    } catch (_) {
      return null; // somebody else's value of another type
    }
  }

  /// The JSON object saved under [key]; null when there is none or it is damaged.
  Map<String, Object?>? readJson(String key) {
    final text = read(key);
    if (text == null) return null;
    try {
      final value = jsonDecode(text);
      return value is Map<String, Object?> ? value : null;
    } on FormatException {
      return null;
    }
  }

  Future<void> write(String key, String value) async {
    _values[key] = value;
    try {
      await _preferences?.setString(key, value);
    } catch (_) {
      // A full disk must not reach the app. The value is written again with the next change.
    }
  }

  Future<void> delete(String key) async {
    if (read(key) == null) return;
    _values.remove(key);
    try {
      await _preferences?.remove(key);
    } catch (_) {
      // As above.
    }
  }
}
