import 'dart:convert';
import 'dart:typed_data';
import 'dart:ui' show Offset, Size;

import '../device/platform.dart';

/// One event of a recording (docs/replay-format.md).
typedef ReplayEvent = Map<String, Object?>;

/// The id of the picture in the document below. Touches refer to it.
const int _pictureId = 5;

ReplayEvent tapEvent(Offset position, int at) => {
      'type': 5,
      'timestamp': at,
      'data': {'id': _pictureId, 'x': position.dx.round(), 'y': position.dy.round()},
    };

/// [points] are `[x, y, ms after at]`.
ReplayEvent dragEvent(List<List<int>> points, int at) => {
      'type': 4,
      'timestamp': at,
      'data': {'p': points},
    };

/// A screen that shows [picture], a data URL, as a page with nothing but that image on it.
List<ReplayEvent> screenEvents(String url, Size size, String picture, int at) {
  final width = size.width.round();
  final height = size.height.round();
  Map<String, Object?> element(int id, String tag, Map<String, String> attributes,
          [List<Object> children = const []]) =>
      {'id': id, 't': 1, 'g': tag, 'a': attributes, 'c': children};

  return [
    {
      'type': 1,
      'timestamp': at,
      'data': {'v': 1, 'href': url, 'width': width, 'height': height},
    },
    {
      'type': 2,
      'timestamp': at,
      'data': {
        'scroll': [0, 0],
        'node': {
          'id': 1,
          't': 9,
          'c': [
            element(2, 'html', const {}, [
              element(3, 'head', const {}),
              element(4, 'body', const {
                'style': 'margin:0;background:#000'
              }, [
                element(
                    _pictureId, 'img', {'src': picture, 'style': 'display:block;width:${width}px;height:${height}px'}),
              ]),
            ]),
          ],
        },
      },
    },
  ];
}

/// The next picture of the screen that is already shown.
ReplayEvent pictureEvent(String picture, int at) => {
      'type': 3,
      'timestamp': at,
      'data': {
        'r': <Object>[],
        'a': <Object>[],
        't': <Object>[],
        'at': [
          {'id': _pictureId, 'k': 'src', 'v': picture},
        ],
      },
    };

/// Packs [events] for the upload: `[u32 number][u32 length][payload]`, big-endian. The payload is JSON, compressed
/// where the platform can do that at once; the high bit of the number says that it is not.
Uint8List packFrame(int number, List<ReplayEvent> events) {
  final json = utf8.encode(jsonEncode(events));
  final packed = compress(json);
  final payload = packed ?? json;
  final frame = Uint8List(8 + payload.length)..setAll(8, payload);
  ByteData.sublistView(frame)
    ..setUint32(0, packed == null ? number | 0x80000000 : number)
    ..setUint32(4, payload.length);
  return frame;
}
