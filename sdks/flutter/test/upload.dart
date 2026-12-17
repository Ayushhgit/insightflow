import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

/// The body of an upload, read the way the server reads it.
class Upload {
  Upload(Uint8List body) {
    final end = body.indexOf(10);
    fields = jsonDecode(utf8.decode(Uint8List.sublistView(body, 0, end))) as Map<String, Object?>;
    var at = end + 1;
    while (at < body.length) {
      final length = ByteData.sublistView(body).getUint32(at + 4);
      frames.add(Frame(Uint8List.sublistView(body, at, at + 8 + length)));
      at += 8 + length;
    }
  }

  /// The first line.
  late final Map<String, Object?> fields;
  final List<Frame> frames = [];

  List<Map<String, Object?>> get events => (fields['e'] as List<Object?>).cast<Map<String, Object?>>();

  List<Object?> get names => [for (final event in events) event['n']];
}

/// One frame of a recording.
class Frame {
  Frame(this._bytes);

  final Uint8List _bytes;

  int get number => ByteData.sublistView(_bytes).getUint32(0);

  int get size => _bytes.length;

  List<Map<String, Object?>> get events {
    final json = utf8.decode(gzip.decode(Uint8List.sublistView(_bytes, 8)));
    return (jsonDecode(json) as List<Object?>).cast<Map<String, Object?>>();
  }
}
