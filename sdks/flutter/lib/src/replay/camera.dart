import 'dart:convert';
import 'dart:math';
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

import '../settings.dart';
import 'covers.dart';
import 'jpeg.dart';

/// A finished picture of a screen.
class Shot {
  const Shot(this.bytes, this.format, this.size);

  final Uint8List bytes;

  /// `png` or `jpeg`.
  final String format;

  /// Of the window, in logical pixels. The picture can be smaller.
  final Size size;

  String toDataUrl() => 'data:image/$format;base64,${base64Encode(bytes)}';

  bool looksLike(Shot other) => size == other.size && format == other.format && listEquals(bytes, other.bytes);
}

/// Takes pictures of the app's window, with everything private painted over before anything is encoded.
class Camera {
  static const double _maxWidth = 480;
  static const int _jpegQuality = 50;

  /// Screens with little on them but text and plain colours are smaller as PNG, which the engine writes on another
  /// thread. Above this size it is worth trying JPEG.
  static const int _smallPng = 24 * 1024;

  /// Screens that turned out smaller as JPEG.
  final Set<String> _photographic = {};

  /// Takes a picture of [window], the boundary that [root] made. Must be called between two frames.
  Future<Shot> take(Element root, RenderRepaintBoundary window,
      {required String screen, required Settings settings}) async {
    // A copy: in debug mode the size of a box holds on to the whole render tree, which cannot be sent to the isolate
    // that packs the picture.
    final size = Size.copy(window.size);
    final scale = min(1.0, _maxWidth / size.width);
    // Both are read from the same frame: nothing else runs until the picture has been handed to the engine.
    final covers = CoverFinder(window, allInputs: settings.maskAllInputs, allText: settings.maskAllText).find(root);
    final photo = await window.toImage(pixelRatio: scale);
    final image = covers.isEmpty ? photo : await _coverUp(photo, covers, scale);
    try {
      final (bytes, format) = await _encode(image, screen);
      return Shot(bytes, format, size);
    } finally {
      image.dispose();
    }
  }

  static Future<ui.Image> _coverUp(ui.Image photo, List<Cover> covers, double scale) async {
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder)..drawImage(photo, Offset.zero, Paint());
    final all = Path()..addRect(Offset.zero & Size(photo.width / scale, photo.height / scale));
    final around = Map<Path, Path>.identity();
    for (final cover in covers) {
      canvas
        ..save()
        ..scale(scale);
      for (final surface in cover.hiddenBy) {
        canvas.clipPath(
          around[surface] ??= Path.combine(PathOperation.difference, all, _shrink(surface, 1.5 / scale)),
        );
      }
      // Whole pixels, so that no edge lets half of something through.
      final rect = cover.rect;
      canvas
        ..drawRect(
          Rect.fromLTRB(
            (rect.left * scale).floor() / scale,
            (rect.top * scale).floor() / scale,
            (rect.right * scale).ceil() / scale,
            (rect.bottom * scale).ceil() / scale,
          ),
          Paint()
            ..color = cover.color
            ..isAntiAlias = false,
        )
        ..restore();
    }
    final picture = recorder.endRecording();
    try {
      return await picture.toImage(photo.width, photo.height);
    } finally {
      picture.dispose();
      photo.dispose();
    }
  }

  /// [surface] without its outermost pixels, in which what is behind it still shines through.
  static Path _shrink(Path surface, double by) {
    final bounds = surface.getBounds();
    if (bounds.shortestSide <= 2 * by) return Path();
    final smaller = Matrix4.translationValues(bounds.center.dx, bounds.center.dy, 0)
      ..multiply(Matrix4.diagonal3Values(1 - 2 * by / bounds.width, 1 - 2 * by / bounds.height, 1))
      ..multiply(Matrix4.translationValues(-bounds.center.dx, -bounds.center.dy, 0));
    return surface.transform(smaller.storage);
  }

  Future<(Uint8List, String)> _encode(ui.Image image, String screen) async {
    Uint8List? png;
    if (!_photographic.contains(screen)) {
      png = await _read(image, ui.ImageByteFormat.png);
      // A browser would have to write the JPEG on the thread that draws the app.
      if (png.length <= _smallPng || kIsWeb) return (png, 'png');
    }
    final pixels = await _read(image, ui.ImageByteFormat.rawRgba);
    final jpeg = await compute(_writeJpeg, (pixels, image.width, image.height));
    if (png != null && png.length <= jpeg.length) return (png, 'png');
    _photographic.add(screen);
    return (jpeg, 'jpeg');
  }

  static Future<Uint8List> _read(ui.Image image, ui.ImageByteFormat format) async {
    final data = await image.toByteData(format: format);
    return Uint8List.sublistView(data!);
  }
}

Uint8List _writeJpeg((Uint8List, int, int) image) =>
    encodeJpeg(image.$1, image.$2, image.$3, quality: Camera._jpegQuality);
