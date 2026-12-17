import 'package:flutter/gestures.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

import '../clean.dart';
import '../widgets/privacy.dart';
import 'control.dart';
import 'elements.dart';

/// What a tap hit (docs/app-protocol.md, "Tap targets").
class TapTarget {
  const TapTarget({required this.position, required this.props, this.isBlocked = false});

  /// Where to report the tap, in the window.
  final Offset position;

  /// Properties of the `$click` event.
  final Map<String, Object?> props;

  /// Inside an [InsightFlowBlock]. Not even the place of the touch may be recorded.
  final bool isBlocked;
}

/// Finds out what is at [position] of [root], which fills the window. With [hideText], labels are left out.
TapTarget? findTapTarget(Element root, Offset position, {required bool hideText}) {
  final window = root.renderObject;
  if (window is! RenderBox || !window.hasSize) return null;
  final hits = BoxHitTestResult();
  window.hitTest(hits, position: position);

  TextSpan? link;
  Element? hit;
  for (final entry in hits.path) {
    final target = entry.target;
    if (target is TextSpan && target.recognizer != null) link ??= target;
    if (target is RenderObject) {
      hit = elementOf(target, root);
      break;
    }
  }
  if (hit == null) return null;

  Element? block;
  Element? tappable;
  var isMasked = hideText;
  void look(Element element) {
    final widget = element.widget;
    if (widget is InsightFlowBlock) block = element;
    if (widget is InsightFlowMask) isMasked = true;
    if (tappable == null && _reactsToTaps(widget) && !_fillsWindow(element, window)) tappable = element;
  }

  look(hit);
  hit.visitAncestorElements((element) {
    look(element);
    return !identical(element, root);
  });

  if (block case final area?) return _blocked(area, window);
  final control = Control(tappable ?? hit, isTappable: tappable != null);
  return _describe(control, window, position, link: link, isMasked: isMasked);
}

TapTarget _describe(Control control, RenderBox window, Offset position, {TextSpan? link, required bool isMasked}) {
  final type = link != null ? 'Link' : control.type;
  var label = '';
  if (!isMasked) label = link != null ? cleanText(link.toPlainText()) : control.label;
  final id = link != null ? null : control.id;

  var inside = const Offset(0.5, 0.5);
  final box = control.element.renderObject;
  if (box is RenderBox && box.hasSize && !box.size.isEmpty) {
    final at = box.globalToLocal(window.localToGlobal(position));
    inside = Offset(_share(at.dx, box.size.width), _share(at.dy, box.size.height));
  }
  final String selector;
  if (id != null) {
    selector = '#$id';
  } else if (label.isNotEmpty) {
    selector = '$type "$label"';
  } else {
    selector = '$type${control.icon}';
  }
  return TapTarget(
    position: position,
    props: {
      'x': position.dx.round(),
      'y': position.dy.round(),
      'ex': inside.dx,
      'ey': inside.dy,
      'selector': selector,
      if (label.isNotEmpty) 'text': label,
      'tag': type,
    },
  );
}

/// All that is known of a blocked area is the area itself, so the tap is put in its middle.
TapTarget _blocked(Element block, RenderBox window) {
  final box = block.renderObject;
  final middle = box is RenderBox && box.hasSize
      ? window.globalToLocal(box.localToGlobal(box.size.center(Offset.zero)))
      : window.size.center(Offset.zero);
  final id = developerId(block.widget);
  return TapTarget(
    position: middle,
    isBlocked: true,
    props: {
      'x': middle.dx.round(),
      'y': middle.dy.round(),
      'ex': 0.5,
      'ey': 0.5,
      'selector': id == null ? 'Blocked' : '#$id',
      'tag': 'Blocked',
    },
  );
}

/// Position as a part of the whole, with four decimals.
double _share(double at, double size) => ((at / size).clamp(0.0, 1.0) * 10000).round() / 10000;

/// Every widget that can be tapped comes down to one of these, whichever library it is from.
bool _reactsToTaps(Widget widget) {
  if (widget is RawGestureDetector) {
    return widget.gestures.keys.any(
      (type) =>
          type == TapGestureRecognizer || type == DoubleTapGestureRecognizer || type == SerialTapGestureRecognizer,
    );
  }
  if (widget is Semantics) {
    final says = widget.properties;
    return says.enabled != false && (says.button == true || says.link == true || says.onTap != null);
  }
  return widget is ModalBarrier;
}

/// Apps wrap whole pages to close the keyboard when somebody taps beside a field. That says nothing about the tap.
bool _fillsWindow(Element element, RenderBox window) {
  if (element.widget is ModalBarrier) return false;
  final box = element.renderObject;
  if (box is! RenderBox || !box.hasSize) return true;
  return box.size.width * box.size.height > window.size.width * window.size.height * 0.6;
}
