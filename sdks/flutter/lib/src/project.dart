import 'dart:convert';

import 'api.dart';
import 'store.dart';

/// The project's settings from the dashboard. They come with every upload and are kept on the device for a day.
class Project {
  Project(this._key, this._api, this._store, this._now);

  static const int _maxAgeMs = 24 * 3600 * 1000;
  static const int _saveEveryMs = 3600 * 1000;

  final String _key;
  final Api _api;
  final Store _store;
  final int Function() _now;

  Map<String, Object?>? _fresh;
  String _saved = '';
  int _savedAt = 0;

  /// The settings: the copy on the device when that is fresh enough, or else asked for before anything is sent about
  /// the visitor. Null when the project does not exist.
  Future<Map<String, Object?>?> load() async {
    if (_fresh != null) return _fresh;
    var known = const <String, Object?>{};
    if (_store.readJson(Store.settings) case {'at': final int at, 'is': final Map<String, Object?> settings}) {
      if (_now() - at < _maxAgeMs) return settings;
      known = settings;
    }
    try {
      final reply = await _api.fetchSettings(_key, _now());
      if (reply.status == 404) return null;
      return _fresh = reply.settings ?? known;
    } catch (_) {
      return known; // offline: the old ones, or the defaults
    }
  }

  /// Takes over settings that came with an upload.
  void update(Map<String, Object?> settings) {
    _fresh = settings;
    save();
  }

  /// Keeps new settings on the device. Not part of [load], because nothing may be stored before consent is given.
  void save() {
    final settings = _fresh;
    if (settings == null) return;
    final text = jsonEncode(settings);
    if (text == _saved && _now() - _savedAt < _saveEveryMs) return;
    _saved = text;
    _savedAt = _now();
    _store.write(Store.settings, '{"at":$_savedAt,"is":$text}');
  }
}
