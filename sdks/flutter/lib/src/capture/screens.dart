import 'dart:async';

import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

import '../tracker.dart';
import 'elements.dart';
import 'screen_names.dart';

/// Reports what happens on one navigator. All observers share the [Screens] that make sense of it, because a navigator
/// only accepts an observer that no other navigator uses.
class ScreenObserver extends NavigatorObserver {
  ScreenObserver(this._screens);

  final Screens _screens;

  @override
  void didPush(Route<Object?> route, Route<Object?>? previousRoute) =>
      _screens._changed(added: route, below: previousRoute);

  @override
  void didPop(Route<Object?> route, Route<Object?>? previousRoute) => _screens._changed(removed: route);

  @override
  void didRemove(Route<Object?> route, Route<Object?>? previousRoute) => _screens._changed(removed: route);

  @override
  void didReplace({Route<Object?>? newRoute, Route<Object?>? oldRoute}) =>
      _screens._changed(added: newRoute, removed: oldRoute, below: oldRoute);
}

/// Knows which screen is showing, from the observers of all navigators and from `InsightFlow.screen()`.
class Screens {
  Screens({required this.now, required this.onScreen});

  final int Function() now;

  /// Called when another screen shows, with the time it appeared.
  final void Function(ScreenView screen, int at) onScreen;

  /// The screens open on each navigator, the top one last. Dialogs and sheets are not in here.
  final Map<NavigatorState, List<Route<Object?>>> _open = {};

  /// Names given by `InsightFlow.screen()`, so that they are used again when the person comes back to the route.
  final Expando<ScreenView> _given = Expando();

  ScreenView? _current;
  bool _isSettling = false;

  /// The screen that is showing, once the first one is known.
  ScreenView? get current => _current;

  /// [name] is showing, says the app.
  void name(String name, Map<String, Object?> props) {
    final route = _visibleRoute();
    final screen = ScreenView(tidyScreenName(name), props: props, route: route);
    if (route != null) _given[route] = screen;
    _report(screen, now());
  }

  /// A tap may switch to a tab with a navigator of its own, which no observer hears of. The second look is for routers
  /// that take a moment.
  void lookAgain() {
    if (_open.length < 2) return;
    _settle(now());
    Timer(const Duration(milliseconds: 300), () => _settle(now()));
  }

  /// For apps without an observer: the screen at the top of the first navigator below [root].
  void findFirst(Element root, int at) {
    if (_current != null) return;
    NavigatorState? navigator;
    void visit(Element element) {
      if (navigator != null) return;
      if (element is StatefulElement && element.state is NavigatorState) {
        navigator = element.state as NavigatorState;
      } else {
        element.debugVisitOnstageChildren(visit);
      }
    }

    visit(root);
    Route<Object?>? top;
    navigator?.popUntil((route) {
      top = route;
      return true; // only looks, pops nothing
    });
    _report(ScreenView(top == null ? 'Home' : screenNameOf(top!), route: top), at);
  }

  /// Goes by the navigator of the route and not by that of the observer: go_router tells the observer of the outer
  /// navigator about the routes of the inner ones. Such a route can be reported twice.
  void _changed({Route<Object?>? added, Route<Object?>? removed, Route<Object?>? below}) {
    try {
      final navigator = added?.navigator;
      if (added != null && navigator != null && _isScreen(added)) {
        final routes = _open[navigator] ??= [];
        final at = below == null ? -1 : routes.indexOf(below);
        if (!routes.contains(added)) routes.insert(at < 0 ? routes.length : at + 1, added);
      }
      if (removed != null) {
        for (final routes in _open.values) {
          routes.remove(removed);
        }
      }
      _settle(now());
    } catch (_) {
      // Whatever an unusual route does here, the app's navigation must go on.
    }
  }

  /// Looks once the frame is built: one change of screen can take several steps, such as a pop and a push, and a route
  /// without a name gets one from its widget.
  void _settle(int at) {
    if (_isSettling) return;
    _isSettling = true;
    SchedulerBinding.instance
      ..addPostFrameCallback((_) {
        _isSettling = false;
        try {
          final route = _visibleRoute();
          if (route != null) _report(_given[route] ?? ScreenView(screenNameOf(route), route: route), at);
        } catch (_) {
          // The widget tree is not in a state to be asked. The next change looks again.
        }
      })
      ..ensureVisualUpdate();
  }

  void _report(ScreenView screen, int at) {
    if (_current?.isSameAs(screen) ?? false) return;
    _current = screen;
    onScreen(screen, at);
  }

  /// Dialogs and sheets leave the screen below them visible.
  static bool _isScreen(Route<Object?> route) =>
      route is ModalRoute<Object?> &&
      route is! PopupRoute<Object?> &&
      (route.opaque || (route is PageRoute<Object?> && route.settings.name != null));

  /// The top screen of the outermost navigator, or of a navigator inside that screen.
  Route<Object?>? _visibleRoute() {
    _open.removeWhere((navigator, _) => !navigator.mounted);
    Route<Object?>? visible;
    var candidates = _open.keys.where((navigator) => _outerOf(navigator) == null).toList();
    while (candidates.isNotEmpty) {
      final navigator = candidates.last;
      final top = _open[navigator]!.where((route) => route.isActive).lastOrNull;
      if (top == null) break;
      visible = top;
      final page = top is ModalRoute<Object?> ? top.subtreeContext as Element? : null;
      candidates = [
        for (final inner in _open.keys)
          if (page != null && identical(_outerOf(inner), navigator) && _isShownIn(page, inner.context as Element))
            inner,
      ];
    }
    return visible;
  }

  /// The closest navigator around [navigator] that has an observer.
  NavigatorState? _outerOf(NavigatorState navigator) {
    var outer = navigator.context.findAncestorStateOfType<NavigatorState>();
    while (outer != null && !_open.containsKey(outer)) {
      outer = outer.context.findAncestorStateOfType<NavigatorState>();
    }
    return outer;
  }

  static bool _isShownIn(Element page, Element navigator) {
    var isInside = false;
    navigator.visitAncestorElements((element) => !(isInside = identical(element, page)));
    return isInside && isOnstage(navigator, page);
  }
}
