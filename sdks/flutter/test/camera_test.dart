// The copy of Material inside Flutter works with every version; the package that replaces it needs the newest.
// ignore_for_file: deprecated_member_use
import 'dart:async';
import 'dart:math';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:insightflow/insightflow.dart';
import 'package:insightflow/src/replay/camera.dart';
import 'package:insightflow/src/settings.dart';

/// The colours of a picture, at places given in the coordinates of the window.
class _Colours {
  _Colours(this._image, this._rgba, this._scale);

  static Future<_Colours> of(Shot shot) async {
    final codec = await ui.instantiateImageCodec(shot.bytes);
    final image = (await codec.getNextFrame()).image;
    final data = await image.toByteData();
    return _Colours(image, Uint8List.sublistView(data!), image.width / shot.size.width);
  }

  final ui.Image _image;
  final Uint8List _rgba;
  final double _scale;

  int get width => _image.width;

  int get height => _image.height;

  Color at(Offset place) => _colour((place.dy * _scale).floor() * width + (place.dx * _scale).floor());

  bool any(bool Function(int r, int g, int b) test) {
    for (var i = 0; i < _rgba.length; i += 4) {
      if (test(_rgba[i], _rgba[i + 1], _rgba[i + 2])) return true;
    }
    return false;
  }

  Color _colour(int pixel) =>
      Color.fromARGB(_rgba[pixel * 4 + 3], _rgba[pixel * 4], _rgba[pixel * 4 + 1], _rgba[pixel * 4 + 2]);
}

/// Many small patches of every colour, as in a photo.
class _Photo extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final random = Random(1);
    for (var y = 0.0; y < size.height; y += 6) {
      for (var x = 0.0; x < size.width; x += 6) {
        canvas.drawRect(Rect.fromLTWH(x, y, 6, 6), Paint()..color = Color(0xFF000000 | random.nextInt(0x1000000)));
      }
    }
  }

  @override
  bool shouldRepaint(_Photo oldDelegate) => false;
}

void main() {
  final window = GlobalKey();
  late Camera camera;

  setUp(() => camera = Camera());

  Future<void> pump(WidgetTester tester, Widget body) async {
    await tester.pumpWidget(
      RepaintBoundary(
        key: window,
        child:
            MaterialApp(debugShowCheckedModeBanner: false, home: Scaffold(backgroundColor: Colors.white, body: body)),
      ),
    );
    await tester.pumpAndSettle();
  }

  Future<(Shot, _Colours)> take(WidgetTester tester, {InsightFlowOptions options = const InsightFlowOptions()}) async {
    final root = window.currentContext! as Element;
    final boundary = root.renderObject! as RenderRepaintBoundary;
    final result = await tester.runAsync(() async {
      final shot = await camera.take(root, boundary, screen: 'Home', settings: Settings(options));
      return (shot, await _Colours.of(shot));
    });
    return result!;
  }

  testWidgets('a picture is at most 480 pixels wide and shows the screen', (tester) async {
    await pump(
        tester, const Center(child: ColoredBox(color: Color(0xFF0000FF), child: SizedBox(width: 200, height: 100))));
    final (shot, colours) = await take(tester);
    expect(shot.size, const Size(800, 600));
    expect((colours.width, colours.height), (480, 360));
    expect(shot.format, 'png');
    expect(colours.at(const Offset(400, 300)), const Color(0xFF0000FF));
    expect(colours.at(const Offset(10, 10)), Colors.white);
    expect(shot.toDataUrl(), startsWith('data:image/png;base64,iVBOR'));
  });

  testWidgets('what is private is painted over before the picture is encoded', (tester) async {
    await pump(
      tester,
      const Center(
        child: Row(
          children: [
            InsightFlowMask(child: ColoredBox(color: Color(0xFFFF0000), child: SizedBox(width: 101, height: 77))),
            SizedBox(width: 50),
            ColoredBox(color: Color(0xFF0000FF), child: SizedBox(width: 101, height: 77)),
          ],
        ),
      ),
    );
    final (_, colours) = await take(tester);
    expect(colours.any((r, g, b) => r > g + 30 && r > b + 30), isFalse, reason: 'not a trace of red');
    expect(colours.at(const Offset(50, 300)), isNot(Colors.white));
    expect(colours.at(const Offset(200, 300)), const Color(0xFF0000FF));
  });

  testWidgets('all text can be hidden', (tester) async {
    await pump(tester, const Center(child: Text('Corner Shop', style: TextStyle(color: Colors.black, fontSize: 40))));
    bool isDark(int r, int g, int b) => r + g + b < 200;
    final (_, shown) = await take(tester);
    expect(shown.any(isDark), isTrue);
    final (_, hidden) = await take(tester, options: const InsightFlowOptions(maskAllText: true));
    expect(hidden.any(isDark), isFalse);
  });

  testWidgets('a dialog in front of something private stays readable', (tester) async {
    await pump(
      tester,
      const SizedBox.expand(child: InsightFlowMask(child: ColoredBox(color: Color(0xFFFF0000)))),
    );
    unawaited(
      showDialog<void>(
        context: tester.element(find.byType(InsightFlowMask)),
        builder: (_) => const AlertDialog(
          content: ColoredBox(color: Color(0xFF0000FF), child: SizedBox(width: 200, height: 200)),
        ),
      ),
    );
    await tester.pumpAndSettle();
    final (_, colours) = await take(tester);
    expect(colours.at(tester.getCenter(find.byType(AlertDialog))), const Color(0xFF0000FF));
    expect(colours.any((r, g, b) => r > g + 30 && r > b + 30), isFalse);
  });

  testWidgets('a screen full of photos becomes a JPEG, because that is smaller', (tester) async {
    await pump(tester, SizedBox.expand(child: CustomPaint(painter: _Photo())));
    final (first, colours) = await take(tester);
    expect(first.format, 'jpeg');
    expect((colours.width, colours.height), (480, 360));
    final (second, _) = await take(tester);
    expect(second.looksLike(first), isTrue);
  });
}
