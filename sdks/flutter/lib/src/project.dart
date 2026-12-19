import 'dart:convert';

import 'api.dart';
import 'store.dart';

/// The project's settings from the dashboard. They come with every answer of the server and are kept on the device for
/// a day.
class Project {
  Project(this._key, this._api, this._store, this._now);

  static const int _maxAgeMs = 24 * 3600 * 1000;
  static const int _saveEveryMs = 3600 * 1000;

  final String _key;
  final Api _api;
  final Store _store;
  final int Function() _now;

  ({int at, Map<String, Object?> settings})? get _kept => switch (_store.readJson(Store.settings)) {
        {'at': final int at, 'is': final Map<String, Object?> settings} => (at: at, settings: settings),
        _ => null,
      };

  /// The settings as this device last heard of them, however long ago. Empty when it never has.
  Map<String, Object?> get known => _fresh ?? _kept?.settings ?? const {};

  /// True once the server has told this device what the settings are.
  bool get isKnown => _fresh != null || _kept != null;

  Map<String, Object?>? _fresh;
  String _saved = '';
  int _savedAt = 0;

  /// The settings: the copy on the device when that is fresh enough, or else asked for before anything is sent about
  /// the visitor. Null when the project does not exist.
  Future<Map<String, Object?>?> load() async {
    if (_fresh != null) return _fresh;
    final kept = _kept;
    // The clock may have been set back since.
    if (kept != null && (_now() - kept.at).abs() < _maxAgeMs) return kept.settings;
    try {
      final reply = await ask();
      if (reply.status == 404) return null;
    } catch (_) {
      // Offline: the old ones must do, or the defaults.
    }
    return known;
  }

  /// Asks the server, without telling it anything about the visitor. Throws when it cannot be reached.
  Future<Reply> ask() async {
    final reply = await _api.fetchSettings(_key, _now());
    if (reply.settings case final settings?) update(settings);
    return reply;
  }

  /// Takes over settings that came from the server.
  void update(Map<String, Object?> settings) => _fresh = settings;

  /// Keeps new settings on the device. Not part of [update], because nothing may be stored before consent is given.
  void save() {
    final settings = _fresh;
    if (settings == null) return;
    final text = jsonEncode(settings);
    if (text == _saved && _now() - _savedAt < _saveEveryMs) return;
    _saved = text;
    _savedAt = _now();
    _store.write(Store.settings, '{"at":$_savedAt,"is":$text}');
  }

  /// Takes them off the device again.
  void forget() {
    _saved = '';
    _store.delete(Store.settings);
  }
}
