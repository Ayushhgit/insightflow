import 'dart:async';
import 'dart:ui' show FramePhase;

import 'package:flutter/foundation.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

import 'device/platform.dart';

/// Waits until the app is on the screen, and measures how long that took.
class Launch {
  Launch({required this.now}) : openedAt = now();

  /// A first frame that comes later than this belongs to an app that was started in the background.
  static const int _slowestMs = 120 * 1000;

  /// A process that is older than this when Dart starts was started for something else, such as a notification.
  static const int _oldestProcessMs = 30 * 1000;

  final int Function() now;

  /// When the person opened the app, as far as that is known.
  int openedAt;

  /// Time from the start of the process to the first frame. Where the system does not tell when the process started, or
  /// when it was already running for something else, the time from `InsightFlow.start` to the first frame.
  int? startMs;

  bool isShown = false;
  bool _wasInBackground = false;

  /// Calls [whenShown] after the first frame, or at once when there has been one.
  void begin(void Function() whenShown) {
    final binding = WidgetsBinding.instance;
    if (kIsWeb ? _isDrawn(binding) : binding.firstFrameRasterized) {
      isShown = true;
      return whenShown();
    }
    if (kIsWeb) return _waitInBrowser(binding, whenShown);
    late final TimingsCallback onFrames;
    onFrames = (timings) {
      binding.removeTimingsCallback(onFrames);
      _shown(timings.first.timestampInMicroseconds(FramePhase.rasterFinishWallTime) ~/ 1000);
      whenShown();
    };
    binding.addTimingsCallback(onFrames);
  }

  /// In a browser Flutter reports the first frame only together with a later one. A page on which nothing moves draws
  /// no other until somebody touches it.
  void _waitInBrowser(WidgetsBinding binding, void Function() whenShown) => binding.addPostFrameCallback((_) {
        if (!_isDrawn(binding)) return _waitInBrowser(binding, whenShown);
        _shown(now());
        Timer.run(whenShown); // the browser shows the frame first
      });

  static bool _isDrawn(WidgetsBinding binding) => binding.rootElement != null && binding.debugDidSendFirstFrameEvent;

  /// The app is in the background before anybody has seen it.
  void wentAway() => _wasInBackground = true;

  void _shown(int drawnAt) {
    isShown = true;
    final reportedAt = now();
    // The clock of the device may have been set in between.
    final shownAt = drawnAt >= openedAt && drawnAt <= reportedAt ? drawnAt : reportedAt;
    if (_wasInBackground || shownAt - openedAt > _slowestMs) {
      openedAt = shownAt;
      return;
    }
    final process = processStartedAt();
    final isLaunch = process != null && process <= openedAt && openedAt - process < _oldestProcessMs;
    startMs = shownAt - (isLaunch ? process : openedAt);
  }
}
