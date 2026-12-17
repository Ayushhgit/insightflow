import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

import '../clean.dart';
import '../widgets/privacy.dart';
import 'elements.dart';

final RegExp _idPattern = RegExp(r'^[A-Za-z][\w.:/-]{0,59}$');
final RegExp _looksLikeData = RegExp(r'\d{3}|^[0-9a-f]{8}-', caseSensitive: false);

/// The name a developer gave to [widget]. A key that holds data, such as the number of an order, is not a name.
String? developerId(Widget widget) {
  String? name;
  if (widget.key case ValueKey<String>(:final value)) name = value;
  if (widget is Semantics) name ??= widget.properties.identifier;
  return name != null && _idPattern.hasMatch(name) && !_looksLikeData.hasMatch(name) ? name : null;
}

/// What a button, a list row or any other part of the screen is and says, read from the widgets that make it up.
class Control {
  Control(this.element, {required bool isTappable}) {
    _readAround();
    if (isTappable) {
      _readDown();
    } else if (_component == null) {
      _readAbove();
    }
    // Beside the controls only a tap right on a text is about that text.
    if (isTappable || _role != null || element.widget is RichText) _readText(element);
  }

  /// Extra room that a control's own padding may add, both sides together.
  static const double _padding = 48;
  static const int _enoughTexts = 12;

  final Element element;

  /// The developer's own name for it.
  String? id;

  String? _role;
  String? _component;
  String? _spoken;
  String? _tooltip;
  int? _iconCode;
  bool _isField = false;
  final List<String> _texts = [];

  /// `Button`, `TextField`, or the name of the app's own widget.
  String get type => _isField ? 'TextField' : _role ?? _component ?? 'View';

  /// What the user sees on it, or what a screen reader says when there is no text.
  late final String label = [
    // A field also holds hints and messages that come and go.
    if (_isField) _texts.firstOrNull ?? '' else _texts.join(' '),
    _spoken ?? '',
    _tooltip ?? '',
  ].map(cleanText).firstWhere((text) => text.isNotEmpty, orElse: () => '');

  /// Tells controls apart that show an icon and nothing else.
  String get icon => _iconCode == null ? '' : '[icon=${_iconCode!.toRadixString(16)}]';

  /// The element itself and the widgets around it that belong to it: a button's key, for example, is far above the part
  /// that receives the tap. Stops where there is more than this control.
  void _readAround() {
    final own = _sizeOf(element);
    _readWidget(element);
    var child = element;
    element.visitAncestorElements((parent) {
      final size = _sizeOf(parent);
      if (own == null || size == null || !identical(onlyChild(parent), child)) return false;
      if (size.width > own.width + _padding || size.height > own.height + _padding) return false;
      _readWidget(parent);
      child = parent;
      return true;
    });
  }

  /// The widgets inside that still are all of the control.
  void _readDown() {
    var child = onlyChild(element);
    while (child != null && child.widget is! RichText && child.widget is! EditableText) {
      _readWidget(child);
      child = onlyChild(child);
    }
  }

  void _readAbove() => element.visitAncestorElements((parent) {
        _component = componentName(parent);
        return _component == null;
      });

  void _readWidget(Element element) {
    final widget = element.widget;
    id ??= developerId(widget);
    _component ??= componentName(element);
    if (widget is! Semantics) return;
    final says = widget.properties;
    _role ??= _roleOf(says);
    _readSpoken(says);
  }

  void _readSpoken(SemanticsProperties says) {
    _spoken ??= _orNull(says.label ?? says.attributedLabel?.string);
    _tooltip ??= _orNull(says.tooltip);
  }

  /// All text that shows. Never what is typed into a field, nor anything that is masked.
  void _readText(Element element) {
    final widget = element.widget;
    if (widget is InsightFlowMask || widget is InsightFlowBlock || _texts.length == _enoughTexts) return;
    if (widget is EditableText) {
      _isField = true;
      return;
    }
    if (widget is Icon) {
      _iconCode ??= widget.icon?.codePoint;
      _spoken ??= _orNull(widget.semanticLabel);
      return;
    }
    if (widget is Semantics) _readSpoken(widget.properties);
    if (widget is RichText) {
      final text = widget.text.toPlainText(includeSemanticsLabels: false, includePlaceholders: false);
      if (text.trim().isNotEmpty) _texts.add(text);
    }
    element.debugVisitOnstageChildren(_readText);
  }

  static String? _roleOf(SemanticsProperties says) {
    if (says.textField == true) return 'TextField';
    if (says.slider == true) return 'Slider';
    if (says.toggled != null) return 'Switch';
    if (says.checked != null) return says.inMutuallyExclusiveGroup == true ? 'Radio' : 'Checkbox';
    if (says.link == true) return 'Link';
    if (says.button == true) return 'Button';
    if (says.image == true) return 'Image';
    return null;
  }

  static String? _orNull(String? text) => text == null || text.trim().isEmpty ? null : text;

  static Size? _sizeOf(Element element) {
    final box = element.renderObject;
    return box is RenderBox && box.hasSize ? box.size : null;
  }
}
