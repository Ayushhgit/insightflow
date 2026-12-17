/// Finding things in the element tree. Everything here also works in release builds, where the inspector's shortcut from
/// a render object to its widget is missing.
library;

import 'package:flutter/widgets.dart';

/// False when the app was built with `--obfuscate` or minified for the web. Class names are then different in every
/// build and must not be sent.
final bool hasReadableNames = '$RawGestureDetector' == 'RawGestureDetector';

/// The only child of [parent], or null when it has none or several.
Element? onlyChild(Element parent) {
  Element? child;
  var count = 0;
  parent.visitChildren((element) {
    child = element;
    count++;
  });
  return count == 1 ? child : null;
}

/// The element that made [target], somewhere below [root].
Element? elementOf(RenderObject target, Element root) {
  final line = Set<RenderObject>.identity();
  for (RenderObject? object = target; object != null; object = object.parent) {
    line.add(object);
  }
  // Follow the render objects down; only their elements are looked at.
  Element? at = root;
  while (at != null) {
    if (at is RenderObjectElement && identical(at.renderObject, target)) return at;
    Element? next;
    at.visitChildren((child) {
      if (next == null && line.contains(child.renderObject)) next = child;
    });
    at = next;
  }
  // Menus and tooltips are drawn elsewhere than where their widget is, so that trail can end early.
  return _search(target, root);
}

Element? _search(RenderObject target, Element root) {
  Element? found;
  void visit(Element element) {
    if (found != null) return;
    if (element is RenderObjectElement && identical(element.renderObject, target)) {
      found = element;
    } else {
      element.visitChildren(visit);
    }
  }

  visit(root);
  return found;
}

/// True when [element] is painted, as far as the widgets between it and [ancestor] decide: an inactive tab, for example,
/// is not.
bool isOnstage(Element element, Element ancestor) {
  var onstage = true;
  var child = element;
  element.visitAncestorElements((parent) {
    onstage = false;
    parent.debugVisitOnstageChildren((visible) => onstage |= identical(visible, child));
    child = parent;
    return onstage && !identical(parent, ancestor);
  });
  return onstage;
}

/// Widgets that say nothing about the app: they are in every app, or only pass something on to their child.
const Set<String> _plumbing = {
  'AbsorbPointer', 'Actions', 'Align', 'AnimatedBuilder', 'AnimatedContainer', 'AnimatedDefaultTextStyle', //
  'AnimatedOpacity', 'AnimatedPadding', 'AnimatedPhysicalModel', 'AnimatedScale', 'AnimatedSize', 'AnimatedSwitcher',
  'AnimatedTheme', 'AutomaticKeepAlive', 'BlocBuilder', 'BlocConsumer', 'BlocListener', 'BlocProvider', 'BlocSelector',
  'Builder', 'Card', 'Center', 'ChangeNotifierProvider', 'CheckedModeBanner', 'Consumer', 'Container',
  'CupertinoTheme', 'CustomScrollView', 'DefaultSelectionStyle', 'DefaultTextEditingShortcuts', 'Dismissible',
  'ExcludeFocus', 'FadeTransition', 'Focus', 'FocusScope', 'FocusTraversalGroup', 'FocusableActionDetector',
  'FractionalTranslation', 'FutureBuilder', 'GestureDetector', 'GetBuilder', 'GetX', 'Hero', 'HeroMode',
  'InheritedProvider', 'Ink', 'InkResponse', 'InkWell', 'InsightFlowBlock', 'InsightFlowMask', 'KeyedSubtree',
  'ListView', 'ListenableBuilder', 'ListenableProvider', 'Listener', 'Localizations', 'Material', 'MouseRegion',
  'MultiBlocListener', 'MultiBlocProvider', 'MultiProvider', 'MultiRepositoryProvider', 'NavigatorPopHandler', 'Obx',
  'Observer', 'PageView', 'PopScope', 'PrimaryScrollController', 'Provider', 'ProviderScope', 'ProxyProvider',
  'RawGestureDetector', 'RepositoryProvider', 'RotationTransition', 'SafeArea', 'ScaleTransition',
  'ScrollConfiguration',
  'Scrollable', 'Scrollbar', 'Selector', 'Shortcuts', 'SingleChildScrollView', 'SizeTransition', 'SlideTransition',
  'StatefulBuilder', 'StreamBuilder', 'StreamProvider', 'TapRegion', 'TextFieldTapRegion', 'Theme', 'TickerMode',
  'Title', 'Tooltip', 'TweenAnimationBuilder', 'UnconstrainedBox', 'UncontrolledProviderScope',
  'ValueListenableBuilder',
  'Visibility', 'WidgetInspector', 'WillPopScope',
};

/// Class name of the widget of [element] when it describes a part of the app, such as `ProductCard` or `ListTile`.
String? componentName(Element element) {
  if (!hasReadableNames || (element is! StatelessElement && element is! StatefulElement)) return null;
  final name = '${element.widget.runtimeType}'.split('<').first;
  return name.startsWith('_') || _plumbing.contains(name) ? null : name;
}
