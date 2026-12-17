import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import 'api.dart';

/// The visitor an event or picture belongs to. Kept with each of them, because `reset()` can change the visitor while
/// older ones are still waiting.
typedef Sender = ({String visitor, int firstSeen});

class _Event {
  _Event(this.sender, this.time, this.json);

  final Sender sender;
  final int time;
  final String json;

  /// How the event is kept on the device.
  String get saved => '{"v":${jsonEncode(sender.visitor)},"f":${sender.firstSeen},"t":$time,"e":$json}';
}

class _Frame {
  _Frame(this.sender, this.session, this.bytes);

  final Sender sender;
  final String session;
  final Uint8List bytes;
}

/// Events and replay frames on their way to the server. Sends one request at a time, keeps what could not be sent and
/// tries again later. An event leaves the outbox only when the server has answered, so saving the outbox at any moment
/// loses nothing; the server drops the repeats this can cause.
class Outbox {
  Outbox({required this.post, required this.head, required this.now, required this.onReply});

  /// Sends one body. Throws when the server cannot be reached.
  final Future<Reply> Function(Uint8List body) post;

  /// The first line of an upload for [sender], without its events.
  final Map<String, Object?> Function(Sender sender, {required bool withEvents}) head;

  final int Function() now;

  /// Called after every answered upload.
  final void Function(Reply reply) onReply;

  static const int maxEvents = 500;
  static const int maxBatch = 100;
  static const int maxAgeMs = 3 * 24 * 3600 * 1000;

  static const int _quotaPauseMs = 3600 * 1000;
  static const int _maxWaitSeconds = 120;

  // The server takes 1 MB per upload and 300 frames.
  static const int _maxUpload = 1000 * 1000;
  static const int _maxEventText = 250 * 1000;
  static const int _maxFrameBytes = 512 * 1024;
  static const int _maxFrames = 200;

  /// Enough for an upload of its own.
  static const int _manyFrameBytes = 256 * 1024;

  /// More than this waits only when the device is offline. Then pictures are dropped and events kept.
  static const int _maxWaitingFrameBytes = 2 * 1024 * 1024;

  final List<_Event> _events = [];
  final List<_Frame> _frames = [];
  int _frameBytes = 0;

  Future<void>? _sending;
  Timer? _retry;
  int _failures = 0;
  int _pausedUntil = 0;
  bool _closed = false;

  /// Number of events waiting.
  int get length => _events.length;

  void addEvent(Sender sender, int time, String json) {
    if (_closed) return;
    _events.add(_Event(sender, time, json));
    if (_events.length > maxEvents) _events.removeRange(0, _events.length - maxEvents);
    if (_events.length >= maxBatch) unawaited(flush());
  }

  /// Returns false when the frame was dropped, because it is too large or too much is waiting.
  bool addFrame(Sender sender, String session, Uint8List bytes) {
    if (_closed || bytes.length > _maxFrameBytes || _frameBytes + bytes.length > _maxWaitingFrameBytes) return false;
    _frames.add(_Frame(sender, session, bytes));
    _frameBytes += bytes.length;
    if (_frameBytes >= _manyFrameBytes) unawaited(flush());
    return true;
  }

  /// Sends what is waiting, unless a pause after a failure is still running. Never throws.
  Future<void> flush() => _sending ??= _sendAll().whenComplete(() => _sending = null);

  Future<void> _sendAll() async {
    while (!_closed && now() >= _pausedUntil) {
      final tooOld = now() - maxAgeMs;
      _events.removeWhere((event) => event.time < tooOld);
      if (_events.isEmpty && _frames.isEmpty) return;

      final sender = _events.isEmpty ? _frames.first.sender : _events.first.sender;
      final events = _takeEvents(sender);
      final frames = _takeFrames(sender);
      final Reply reply;
      try {
        reply = await post(_body(sender, events, frames));
      } catch (_) {
        return _waitLonger();
      }
      if (reply.status == 429 || reply.status >= 500) return _waitLonger();

      _failures = 0;
      _drop(frames);
      // Too large: the events go again without the pictures.
      if (reply.status != 413 || frames.isEmpty) _events.removeWhere(events.contains);
      if (reply.quotaReached) _pausedUntil = now() + _quotaPauseMs;
      onReply(reply);
    }
  }

  Set<_Event> _takeEvents(Sender sender) {
    final taken = <_Event>{};
    var size = 0;
    for (final event in _events) {
      if (event.sender != sender || taken.length == maxBatch) break;
      size += event.json.length;
      if (size > _maxEventText && taken.isNotEmpty) break;
      taken.add(event);
    }
    return taken;
  }

  /// Frames of one session, because an upload can name only one.
  Set<_Frame> _takeFrames(Sender sender) {
    final taken = <_Frame>{};
    var size = 0;
    for (final frame in _frames) {
      if (frame.sender != sender || (taken.isNotEmpty && frame.session != taken.first.session)) continue;
      size += frame.bytes.length;
      if ((size > _maxFrameBytes && taken.isNotEmpty) || taken.length == _maxFrames) break;
      taken.add(frame);
    }
    return taken;
  }

  Uint8List _body(Sender sender, Set<_Event> events, Set<_Frame> frames) {
    final fields = jsonEncode({
      ...head(sender, withEvents: events.isNotEmpty),
      if (frames.isNotEmpty) 'rs': frames.first.session,
    });
    final list = events.map((event) => event.json).join(',');
    final body = BytesBuilder(copy: false)
      ..add(utf8.encode('${fields.substring(0, fields.length - 1)},"e":[$list]}\n'));
    for (final frame in frames.toList()) {
      if (body.length + frame.bytes.length > _maxUpload) {
        frames.remove(frame); // stays in the outbox for the next upload
        continue;
      }
      body.add(frame.bytes);
    }
    return body.takeBytes();
  }

  void _drop(Set<_Frame> frames) {
    _frames.removeWhere(frames.contains);
    _frameBytes = _frames.fold(0, (sum, frame) => sum + frame.bytes.length);
  }

  /// Waits 2, 4, 8 … 120 seconds before the next attempt.
  void _waitLonger() {
    _failures++;
    final seconds = min(_maxWaitSeconds, 1 << min(_failures, 7));
    _pausedUntil = now() + seconds * 1000;
    _retry?.cancel();
    _retry = Timer(Duration(seconds: seconds), () => unawaited(flush()));
  }

  /// The waiting events as text to keep on the device. Pictures are not kept.
  String encode() => '[${_events.map((event) => event.saved).join(',')}]';

  /// Puts back what [encode] returned before the app was closed.
  void restore(String? saved) {
    if (saved == null) return;
    try {
      _events.insertAll(0, [
        for (final item in (jsonDecode(saved) as List<Object?>).cast<Map<String, Object?>>())
          _Event((visitor: item['v'] as String, firstSeen: item['f'] as int), item['t'] as int, jsonEncode(item['e'])),
      ]);
    } catch (_) {
      // Damaged, and nothing in it can be trusted.
    }
  }

  /// Forgets everything that is waiting and sends nothing more.
  void close() {
    _closed = true;
    _retry?.cancel();
    _events.clear();
    _frames.clear();
    _frameBytes = 0;
  }
}
