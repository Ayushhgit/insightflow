import 'package:flutter/widgets.dart';

import '../client.dart';

/// Wraps the whole app, so that InsightFlow can see taps and take pictures of the screens. `InsightFlow.runApp` adds it
/// by itself; with `InsightFlow.start`, add it as the outermost widget:
///
/// ```dart
/// runApp(const InsightFlowApp(child: MyApp()));
/// ```
class InsightFlowApp extends StatefulWidget {
  /// Wraps [child], the app.
  const InsightFlowApp({super.key, required this.child});

  /// The app.
  final Widget child;

  @override
  State<InsightFlowApp> createState() => _InsightFlowAppState();
}

class _InsightFlowAppState extends State<InsightFlowApp> {
  final GlobalKey _window = GlobalKey();
  late final bool _isInner = context.findAncestorWidgetOfExactType<InsightFlowApp>() != null;

  @override
  void initState() {
    super.initState();
    if (!_isInner) Client.instance.window = _window;
  }

  @override
  void dispose() {
    if (Client.instance.window == _window) Client.instance.window = null;
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    // Wrapped twice, for example by runApp and by hand: the outer one does the work.
    if (_isInner) return widget.child;
    final client = Client.instance;
    return Listener(
      behavior: HitTestBehavior.translucent,
      onPointerDown: client.pointerDown,
      onPointerMove: client.pointerMove,
      onPointerUp: client.pointerUp,
      onPointerCancel: client.pointerCancel,
      child: RepaintBoundary(key: _window, child: widget.child),
    );
  }
}
