import 'dart:convert';
import 'dart:math';

import 'capture/errors.dart';
import 'store.dart';

/// A launch of the app that had errors in its first moments, and the time it began.
typedef FailedLaunch = ({int at, List<AppError> errors});

/// Keeps the errors of the app's first moments on the device until the SDK is ready to report them. An app that fails
/// at its start may be gone before that. The next launch then reports them.
class EarlyErrors {
  EarlyErrors(this._store) : earlier = _read(_store);

  static const int _maxLaunches = 5;
  static const int _maxErrors = 5;

  final Store _store;

  /// The launches that ended before they could report their errors, the oldest first.
  final List<FailedLaunch> earlier;

  final List<AppError> _own = [];

  /// Keeps [error] of this launch, which began at [launchedAt].
  void add(AppError error, {required int launchedAt}) {
    if (_own.length == _maxErrors) return;
    _own.add(error);
    final all = [...earlier, (at: launchedAt, errors: _own)];
    _store.write(
      Store.earlyErrors,
      jsonEncode({
        'launches': [
          for (final launch in all.skip(max(0, all.length - _maxLaunches))) {'at': launch.at, 'errors': launch.errors},
        ],
      }),
    );
  }

  /// They have been reported, or must not be.
  void forget() {
    earlier.clear();
    _own.clear();
    _store.delete(Store.earlyErrors);
  }

  static List<FailedLaunch> _read(Store store) => [
        if (store.readJson(Store.earlyErrors) case {'launches': final List<Object?> launches})
          for (final launch in launches)
            if (launch case {'at': final int at, 'errors': final List<Object?> errors})
              (at: at, errors: errors.map(AppError.fromJson).nonNulls.toList()),
      ];
}
