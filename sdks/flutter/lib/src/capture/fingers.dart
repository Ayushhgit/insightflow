import 'package:flutter/gestures.dart';

/// Makes taps and drags out of pointer events.
class Fingers {
  Fingers({required this.now, required this.onTap, required this.onDrag});

  final int Function() now;
  final void Function(Offset position, int at) onTap;

  /// Called with `[x, y, ms after at]` for every point of a drag, at most every 100 ms.
  final void Function(List<List<int>> points, int at) onDrag;

  static const double _tapRadius = 10;
  static const Duration _tapTime = Duration(milliseconds: 500);
  static const int _sampleMs = 100;
  static const int _pointsPerReport = 20;

  int _held = 0;
  PointerDownEvent? _first;
  bool _isDrag = false;

  final List<List<int>> _points = [];
  int _dragFrom = 0;
  int _sampledAt = 0;

  /// A finger is on the screen.
  bool get areDown => _held > 0;

  void down(PointerDownEvent event) {
    _held++;
    // A second finger makes it a pinch. Other buttons of a mouse open menus.
    final isTap = _held == 1 && (event.kind != PointerDeviceKind.mouse || event.buttons == kPrimaryButton);
    _first = isTap ? event : null;
    _isDrag = false;
  }

  void move(PointerMoveEvent event) {
    final first = _first;
    if (first == null || event.pointer != first.pointer) return;
    _isDrag |= (event.localPosition - first.localPosition).distance >= _tapRadius;
    final at = now();
    if (!_isDrag || at - _sampledAt < _sampleMs) return;
    if (_points.isEmpty) _dragFrom = at;
    _sampledAt = at;
    _points.add([event.localPosition.dx.round(), event.localPosition.dy.round(), at - _dragFrom]);
    if (_points.length == _pointsPerReport) _reportDrag();
  }

  void up(PointerUpEvent event) {
    final first = _first;
    _lifted();
    if (first == null || event.pointer != first.pointer || _isDrag) return;
    final moved = (event.localPosition - first.localPosition).distance;
    if (moved < _tapRadius && event.timeStamp - first.timeStamp <= _tapTime) onTap(first.localPosition, now());
  }

  void cancel(PointerCancelEvent event) => _lifted();

  /// The app is out of sight. A finger whose lifting went unnoticed must not stay down for ever.
  void forget() {
    _held = 0;
    _lifted();
  }

  void _lifted() {
    if (_held > 0) _held--;
    _first = null;
    _reportDrag();
  }

  void _reportDrag() {
    if (_points.isEmpty) return;
    onDrag([..._points], _dragFrom);
    _points.clear();
  }
}
