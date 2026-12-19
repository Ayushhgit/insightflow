import 'dart:ui' show ErrorCallback, PlatformDispatcher;

import 'package:flutter/foundation.dart';

import '../clean.dart';

/// An error of the app, and when it happened.
class AppError {
  const AppError(this.props, this.at, {this.isCall = false});

  /// Reads what [toJson] returned. Null when it is damaged.
  static AppError? fromJson(Object? json) => switch (json) {
        {'at': final int at, 'call': final bool isCall, 'props': final Map<String, Object?> props} =>
          AppError(props, at, isCall: isCall),
        _ => null,
      };

  /// Properties of the `$exception` event.
  final Map<String, Object?> props;
  final int at;

  /// The app reported it itself, so it counts even where uncaught errors are not recorded.
  final bool isCall;

  Map<String, Object?> toJson() => {'at': at, 'call': isCall, 'props': props};
}

/// Hears of errors nobody caught, and passes them on to whoever listened before.
class Errors {
  Errors({required this.now, required this.onError});

  final int Function() now;

  /// Called with the properties of the `$exception` event and the time.
  final void Function(Map<String, Object?> props, int at) onError;

  static const int _maxPerMessage = 5;

  final _Earlier<FlutterExceptionHandler> _flutterHandlers = _Earlier();
  final _Earlier<ErrorCallback> _platformHandlers = _Earlier();
  Object? _last;
  int _lastAt = 0;
  final Map<String, int> _counts = {};

  /// Puts the handlers in place. Calling it again puts them back when the app has set its own in the meantime.
  void listen() {
    final flutterHandler = FlutterError.onError;
    if (flutterHandler != _onFlutterError) {
      _flutterHandlers.add(flutterHandler);
      FlutterError.onError = _onFlutterError;
    }
    final dispatcher = PlatformDispatcher.instance;
    final platformHandler = dispatcher.onError;
    if (platformHandler != _onPlatformError) {
      _platformHandlers.add(platformHandler);
      dispatcher.onError = _onPlatformError;
    }
  }

  void _onFlutterError(FlutterErrorDetails details) {
    // Silent errors are expected ones, such as an image that did not load.
    if (!details.silent && !_flutterHandlers.have(details)) uncaught(details.exception, details.stack);
    _flutterHandlers.pass(details, (handler) => handler(details));
  }

  bool _onPlatformError(Object error, StackTrace stack) {
    if (!_platformHandlers.have(error)) uncaught(error, stack);
    return _platformHandlers.pass(error, (handler) => handler(error, stack)) ?? false;
  }

  /// Reports an error that nobody caught. The process goes on: in Flutter such an error does not end it.
  void uncaught(Object error, StackTrace? stack) {
    try {
      final at = now();
      // One error can arrive twice, through the zone and through the platform.
      if (identical(error, _last) && at - _lastAt < 1000) return;
      _last = error;
      _lastAt = at;
      final props = describeError(error, stack);
      final key = '${props['message']}|${props['source']}';
      final count = _counts[key] = (_counts[key] ?? 0) + 1;
      if (count <= _maxPerMessage) onError({...props, 'fatal': false}, at);
    } catch (_) {
      // An error while reporting an error must not make things worse.
    }
  }
}

/// The handlers that were in place before ours, the latest one last. An app's handler often calls the one it replaced,
/// and that may be ours. The error then goes to the handler before that.
class _Earlier<T extends Function> {
  final List<T> _handlers = [];
  Object? _error;
  int _asked = 0;

  void add(T? handler) {
    if (handler != null) _handlers.add(handler);
  }

  /// True while [error] is with one of the handlers.
  bool have(Object error) => identical(error, _error);

  /// Lets the next handler look at [error]. Returns null when there is none.
  R? pass<R>(Object error, R Function(T handler) look) {
    final lastError = _error;
    final lastAsked = _asked;
    final asked = have(error) ? _asked : 0;
    if (asked >= _handlers.length) return null;
    _error = error;
    _asked = asked + 1;
    try {
      return look(_handlers[_handlers.length - 1 - asked]);
    } finally {
      _error = lastError;
      _asked = lastAsked;
    }
  }
}

final RegExp _location = RegExp(r'((?:package:|file:|https?:)[^\s()]+:\d+(?::\d+)?)');

/// Message, place and stack of an error, as properties of an `$exception` event.
Map<String, Object?> describeError(Object error, StackTrace? stack) {
  final trace = '${stack ?? (error is Error ? error.stackTrace : null) ?? ''}';
  final places = _location.allMatches(trace).map((match) => match[1]!);
  final own = places.where((place) => !place.startsWith(RegExp('package:(flutter|insightflow)/')));
  return {
    'message': shorten('$error', 500),
    'source': shorten(own.firstOrNull ?? places.firstOrNull ?? '', 500),
    'stack': shorten(trace, 2000),
  };
}
