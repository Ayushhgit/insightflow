import 'dart:convert';
import 'dart:typed_data';
import 'dart:ui';

import 'package:flutter_test/flutter_test.dart';
import 'package:insightflow/src/replay/camera.dart';
import 'package:insightflow/src/replay/frames.dart';
import 'package:insightflow/src/replay/jpeg.dart';
import 'package:insightflow/src/replay/recorder.dart';

import 'upload.dart';

void main() {
  test('a frame has its number, its length and the compressed events', () {
    final bytes = packFrame(258, [tapEvent(const Offset(10.4, 20.6), 5)]);
    final header = ByteData.sublistView(bytes);
    expect(header.getUint32(0), 258);
    expect(header.getUint32(4), bytes.length - 8);
    expect(bytes.sublist(8, 10), [0x1f, 0x8b], reason: 'gzip');
    expect(Frame(bytes).events, [
      {
        'type': 5,
        'timestamp': 5,
        'data': {'id': 5, 'x': 10, 'y': 21},
      },
    ]);
  });

  test('a picture is a document with nothing but an image in it', () {
    final shot = Shot(Uint8List.fromList([1, 2, 3]), 'jpeg', const Size(412.4, 915));
    PictureFrame frame({required bool startsPage}) => (
          number: 0,
          before: [
            dragEvent([
              [1, 2, 0],
            ], 4),
          ],
          url: 'app://com.example.shop/Cart',
          at: 7,
          shot: shot,
          startsPage: startsPage,
        );
    // Word for word what docs/app-protocol.md asks for.
    expect(
      Frame(packPicture(frame(startsPage: true))).events,
      jsonDecode('''
        [ { "type": 4, "timestamp": 4, "data": { "p": [[1, 2, 0]] } },
          { "type": 1, "timestamp": 7, "data": { "v": 1, "href": "app://com.example.shop/Cart", "width": 412, "height": 915 } },
          { "type": 2, "timestamp": 7, "data": { "scroll": [0, 0], "node": { "id": 1, "t": 9, "c": [
            { "id": 2, "t": 1, "g": "html", "a": {}, "c": [
              { "id": 3, "t": 1, "g": "head", "a": {}, "c": [] },
              { "id": 4, "t": 1, "g": "body", "a": { "style": "margin:0;background:#000" }, "c": [
                { "id": 5, "t": 1, "g": "img", "a": { "src": "data:image/jpeg;base64,AQID", "style": "display:block;width:412px;height:915px" }, "c": [] }
              ] } ] } ] } } } ]'''),
    );
    expect(
      Frame(packPicture(frame(startsPage: false))).events.last,
      jsonDecode('''
        { "type": 3, "timestamp": 7, "data": { "r": [], "a": [], "t": [], "at": [
          { "id": 5, "k": "src", "v": "data:image/jpeg;base64,AQID" } ] } }'''),
    );
  });

  test('the JPEG encoder writes what the engine reads', () async {
    const width = 151;
    const height = 97;
    final rgba = Uint8List(width * height * 4);
    for (var y = 0; y < height; y++) {
      for (var x = 0; x < width; x++) {
        // Soft colours with a hard edge in the middle.
        rgba.setAll((y * width + x) * 4, [x, y * 2, x < 75 ? 40 : 220, 255]);
      }
    }
    final bytes = encodeJpeg(rgba, width, height, quality: 80);
    expect(bytes.length, lessThan(6000));

    final codec = await instantiateImageCodec(bytes);
    final image = (await codec.getNextFrame()).image;
    expect((image.width, image.height), (width, height));
    final decoded = Uint8List.sublistView((await image.toByteData())!);
    var difference = 0;
    for (var i = 0; i < rgba.length; i++) {
      difference += (rgba[i] - decoded[i]).abs();
    }
    expect(difference / (width * height * 3), lessThan(5));
  });
}
