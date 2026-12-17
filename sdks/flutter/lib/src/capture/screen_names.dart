import 'package:flutter/widgets.dart';

import '../clean.dart';
import 'elements.dart';

final RegExp _address = RegExp(r'^[A-Za-z][\w+.-]*://[^/]*');
final RegExp _digit = RegExp(r'\d');
final RegExp _number = RegExp(r'\d{4,}');
final RegExp _onlyDigits = RegExp(r'^\d+$');
final RegExp _hexId = RegExp(r'^[0-9a-f-]{12,}$', caseSensitive: false);
final RegExp _ending = RegExp(r'(?<=.)(Screen|Page|View|Route|Widget)$');
final RegExp _generated = RegExp(r'^([A-Z]\w*)Route$');

/// The name of a route for people: the one it was given, or else that of the widget it shows.
String screenNameOf(Route<Object?> route) {
  final given = route.settings.name ?? '';
  // Flutter calls the first screen "/", whatever it is. go_router calls the one at `/orders/:id` just ":id".
  if (given.isEmpty || given == Navigator.defaultRouteName || given.startsWith(':')) {
    return _nameOfPage(route) ?? (given.isEmpty ? 'Unnamed screen' : given);
  }
  // auto_route makes a `CartRoute` for the widget `CartPage`.
  final generated = _generated.firstMatch(given);
  return generated == null ? tidyScreenName(given) : generated[1]!;
}

/// Takes data out of a route's name: `/user/8231?tab=orders` is the screen `user/[id]`.
String tidyScreenName(String name) {
  final path = name.replaceFirst(_address, '').split(RegExp('[?#]')).first;
  final parts = path.split('/').where((part) => part.isNotEmpty).map((part) => _withoutData(decodeSegment(part)));
  return parts.isEmpty ? '/' : parts.join('/');
}

String _withoutData(String part) {
  final isId = _onlyDigits.hasMatch(part) || part.contains('@') || (_hexId.hasMatch(part) && part.contains(_digit));
  return isId ? '[id]' : part.replaceAll(_number, '[id]');
}

/// `ProductScreen` shows the screen `Product`. Looks for the app's own widget below those that only wrap it.
String? _nameOfPage(Route<Object?> route) {
  if (route is! ModalRoute<Object?>) return null;
  var element = route.subtreeContext as Element?;
  for (var depth = 0; element != null && depth < 60; depth++) {
    final name = componentName(element);
    if (name != null) return _isScaffold(name) ? null : name.replaceFirst(_ending, '');
    element = onlyChild(element);
  }
  return null;
}

/// The frame of a page. The page's own widget, if it had one, would have come before it.
bool _isScaffold(String name) => name.endsWith('Scaffold');
