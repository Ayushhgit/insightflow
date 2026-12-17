import 'dart:async';
import 'dart:ui' show Offset;

/// Notices when somebody taps the same spot again and again because nothing happens: three taps or more within a second
/// and 30 pixels. Reported once, when the burst is over.
class RageTaps {
  RageTaps({required this.onRage});

  /// Called with the properties of the last tap, the number of taps and the time of the last one.
  final void Function(Map<String, Object?> tap, int taps, int at) onRage;

  static const int _taps = 3;
  static const int _windowMs = 1000;
  static const double _radius = 30;

  final List<int> _times = [];
  Offset _start = Offset.zero;
  Map<String, Object?> _last = const {};
  bool _isRage = false;
  Timer? _end;

  void add(Offset position, int at, Map<String, Object?> tap) {
    if (_times.isNotEmpty && (at - _times.last > _windowMs || (position - _start).distance > _radius)) finish();
    if (_times.isEmpty) _start = position;
    _times.add(at);
    _last = tap;
    _isRage |= _times.length >= _taps && at - _times[_times.length - _taps] <= _windowMs;
    _end?.cancel();
    _end = Timer(const Duration(milliseconds: _windowMs), finish);
  }

  /// Ends the burst, for example because another screen is about to show.
  void finish() {
    _end?.cancel();
    if (_isRage) onRage(_last, _times.length, _times.last);
    _times.clear();
    _isRage = false;
  }
}
