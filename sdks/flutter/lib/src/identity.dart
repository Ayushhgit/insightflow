import 'dart:convert';

import 'ids.dart';
import 'store.dart';

/// One visit.
class Session {
  Session._(this.id, this.start, this.number) : lastActive = start;

  static Session? _fromJson(Map<String, Object?>? json) => switch (json) {
        {
          'id': final String id,
          'start': final int start,
          'number': final int number,
          'last': final int last,
          'bytes': final int bytes,
          'frame': final int frame,
        } =>
          Session._(id, start, number)
            ..lastActive = last
            ..recordedBytes = bytes
            .._nextFrame = frame
            .._savedFrame = frame,
        _ => null, // none yet, or damaged: the next activity starts a new session
      };

  final String id;
  final int start;

  /// 1 for the first visit of this install.
  final int number;

  int lastActive;

  /// Size of the pictures and touches recorded so far.
  int recordedBytes = 0;

  int _nextFrame = 0;
  int _savedFrame = 0;

  Map<String, Object?> _toJson() =>
      {'id': id, 'start': start, 'number': number, 'last': lastActive, 'bytes': recordedBytes, 'frame': _savedFrame};
}

/// Who is using the app: a random id made on first launch, the app's own user id, and the current [Session].
class Identity {
  Identity(this._store, {required int now, required this.idleMs})
      : _session = Session._fromJson(_store.readJson(Store.session)) {
    if (_store.readJson(Store.visitor)
        case {'id': final String id, 'first': final int first, 'user': final String? user}) {
      visitorId = id;
      firstSeen = first;
      userId = user;
    } else {
      _newVisitor(now);
    }
  }

  static const int _maxSessionMs = 24 * 3600 * 1000;
  static const int _frameReserve = 100;

  final Store _store;

  /// A pause of this length ends a session.
  final int idleMs;

  late String visitorId;
  late int firstSeen;
  String? userId;

  Session? _session;

  /// The current session. Only valid after the first [touch].
  Session get session => _session!;

  /// True when activity at [at] would start a new session.
  bool hasExpired(int at) {
    final session = _session;
    if (session == null) return true;
    // A clock that was set back must not make the session last until it has caught up.
    return (at - session.lastActive).abs() >= idleMs || at - session.start >= _maxSessionMs;
  }

  /// Notes activity at [at]. Returns true when that started a new session.
  bool touch(int at) {
    final session = _session;
    if (session != null && !hasExpired(at)) {
      if (at > session.lastActive) session.lastActive = at;
      return false;
    }
    _session = Session._(sessionIdAt(at), at, (session?.number ?? 0) + 1);
    save();
    return true;
  }

  /// The number of the session's next replay frame. The saved value runs ahead of the numbers in use, so that none is
  /// repeated after a restart of the app: the dashboard drops a frame whose number it has already seen.
  int takeFrameNumber() {
    final number = session._nextFrame++;
    if (session._nextFrame > session._savedFrame) {
      session._savedFrame = session._nextFrame + _frameReserve;
      save();
    }
    return number;
  }

  void identify(String user) {
    userId = user;
    _saveVisitor();
  }

  /// Forgets the person: the next activity belongs to a new visitor.
  void reset(int now) {
    _session = null;
    _newVisitor(now);
  }

  void _newVisitor(int now) {
    visitorId = uuid();
    firstSeen = now;
    userId = null;
    _saveVisitor();
  }

  void _saveVisitor() => _store.write(Store.visitor, jsonEncode({'id': visitorId, 'first': firstSeen, 'user': userId}));

  /// Writes the session's state to the device.
  void save() {
    final session = _session;
    if (session != null) _store.write(Store.session, jsonEncode(session._toJson()));
  }
}
