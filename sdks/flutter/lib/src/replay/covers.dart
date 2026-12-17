import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';

import '../widgets/privacy.dart';

/// A solid block to paint over a picture.
class Cover {
  Cover(this.rect, {this.color = const Color(0xFF9AA3AF)});

  /// In the coordinates of the window.
  final Rect rect;
  final Color color;

  /// Opaque surfaces on top of what is covered, such as a dialog over a form. The block must not hide them.
  final List<Path> hiddenBy = [];
}

final RegExp _privateHint = RegExp('password|creditCard|oneTimeCode|email|telephone', caseSensitive: false);

/// Finds what must not be seen in a picture of [window]: text fields, masked and blocked widgets and, if asked, all
/// text.
///
/// Throws when a place cannot be worked out. There must be no picture then.
class CoverFinder {
  CoverFinder(this.window, {required this.allInputs, required this.allText});

  final RenderBox window;

  /// Cover every field that has content, not only private ones.
  final bool allInputs;
  final bool allText;

  /// Fields that hid their content once stay covered when a button shows it.
  static final Expando<bool> _wasObscured = Expando();

  final List<Cover> _covers = [];

  List<Cover> find(Element root) {
    _visit(root);
    return _covers;
  }

  void _visit(Element element) {
    final widget = element.widget;
    // A magnifier shows the text under the finger a second time.
    if (widget is InsightFlowMask || widget is InsightFlowBlock || widget is RawMagnifier) return _coverAll(element);
    if (widget is EditableText) return _visitField(element as StatefulElement, widget);
    if (widget is Icon || (widget is Visibility && !widget.visible && widget.maintainSize)) return;
    if (widget is Overlay) return _visitLayers(element);
    if (allText && widget is RichText) _coverText(element.renderObject! as RenderParagraph);
    final parent = element is RenderObjectElement ? element.renderObject : null;
    element.debugVisitOnstageChildren((child) {
      final object = child.renderObject;
      final isPainted = parent == null || object == null || object.parent != parent || parent.paintsChild(object);
      if (isPainted) _visit(child);
    });
  }

  // ------------------------------------------------------------------ what to cover

  void _visitField(StatefulElement element, EditableText field) {
    final editable = (element.state as EditableTextState).renderEditable;
    final isObscured = _wasObscured[element] = field.obscureText || (_wasObscured[element] ?? false);
    // What is on the screen can be a frame behind the field's value.
    final hasContent = field.controller.text.isNotEmpty || (editable.text?.toPlainText() ?? '').isNotEmpty;
    if (isObscured || (hasContent && (allInputs || _isPrivate(field)))) {
      _add(_place(editable, (Offset.zero & editable.size).inflate(2)));
    } else if (editable.hasFocus && !hasContent) {
      // The blinking cursor would make every picture a new one. It is painted as if it were always on.
      final cursor = editable.getLocalRectForCaret(const TextPosition(offset: 0));
      _add(_place(editable, cursor), color: field.cursorColor);
    }
  }

  static bool _isPrivate(EditableText field) {
    const keyboards = [TextInputType.emailAddress, TextInputType.phone, TextInputType.visiblePassword];
    if (keyboards.contains(field.keyboardType)) return true;
    // TextField and CupertinoTextField tell the system's autofill what they are for, but not always this widget.
    final client = field.autofillClient;
    final hints = client?.textInputConfiguration.autofillConfiguration.autofillHints ?? field.autofillHints;
    return hints != null && hints.any(_privateHint.hasMatch);
  }

  void _coverText(RenderParagraph paragraph) {
    var area = Offset.zero & paragraph.size;
    if (paragraph.overflow == TextOverflow.visible) {
      final all = TextSelection(baseOffset: 0, extentOffset: paragraph.text.toPlainText().length);
      for (final box in paragraph.getBoxesForSelection(all)) {
        area = area.expandToInclude(box.toRect());
      }
    }
    _add(_place(paragraph, area.inflate(1)));
  }

  /// Covers everything [element] paints, also where that is outside of its own bounds.
  void _coverAll(Element element) {
    final object = element.renderObject;
    if (object == null) return;
    final toWindow = object.getTransformTo(window);
    final clip = _clipAround(object);
    _add(_paintedArea(object, toWindow, clip));
  }

  Rect _paintedArea(RenderObject object, Matrix4 toWindow, Rect clip) {
    if (object is RenderBox && !object.hasSize) return Rect.zero;
    var area = MatrixUtils.transformRect(toWindow, object.paintBounds).intersect(clip);
    object.visitChildren((child) {
      if (!object.paintsChild(child)) return;
      final matrix = toWindow.clone();
      object.applyPaintTransform(child, matrix);
      final limit = _clipOf(object, child);
      final inner = limit == null ? clip : clip.intersect(MatrixUtils.transformRect(toWindow, limit));
      final part = _paintedArea(child, matrix, inner);
      if (!_isEmpty(part)) area = _isEmpty(area) ? part : area.expandToInclude(part);
    });
    return area;
  }

  void _add(Rect rect, {Color? color}) {
    if (!rect.isFinite) throw StateError('Cannot tell where to cover the picture');
    if (_isEmpty(rect)) return;
    _covers.add(color == null ? Cover(rect) : Cover(rect, color: color));
  }

  /// [Rect.intersect] returns rectangles turned inside out for things that do not touch.
  static bool _isEmpty(Rect rect) => rect.width <= 0 || rect.height <= 0;

  // ------------------------------------------------------------------ where it is

  /// [local] of [object] in the window, without the parts that are clipped off on the way.
  Rect _place(RenderObject object, Rect local) =>
      MatrixUtils.transformRect(object.getTransformTo(window), local).intersect(_clipAround(object));

  /// What its ancestors let through of [object], in the window.
  Rect _clipAround(RenderObject object) {
    var clip = Offset.zero & window.size;
    var child = object;
    while (!identical(child, window)) {
      final parent = child.parent!;
      final limit = _clipOf(parent, child);
      if (limit != null) clip = clip.intersect(MatrixUtils.transformRect(parent.getTransformTo(window), limit));
      child = parent;
    }
    return clip;
  }

  static Rect? _clipOf(RenderObject parent, RenderObject child) {
    // Its own answer leaves out what lies under a pinned header, but a header can be see-through.
    if (parent is RenderViewportBase) return parent.clipBehavior == Clip.none ? null : Offset.zero & parent.size;
    return parent.describeApproximatePaintClip(child);
  }

  // ------------------------------------------------------------------ what lies on top

  /// Routes, dialogs and menus are the layers of an [Overlay], painted one after the other. What a later one covers
  /// with an opaque surface needs no block, and a block there would hide the dialog.
  void _visitLayers(Element overlay) {
    Element? stack = overlay;
    while (stack != null && stack is! MultiChildRenderObjectElement) {
      stack = _firstChild(stack);
    }
    final first = _covers.length;
    (stack ?? overlay).debugVisitOnstageChildren((layer) {
      if (_covers.length > first) {
        final surfaces = _surfacesOf(layer);
        for (final cover in _covers.skip(first)) {
          cover.hiddenBy.addAll(surfaces);
        }
      }
      _visit(layer);
    });
  }

  static Element? _firstChild(Element element) {
    Element? first;
    element.visitChildren((child) => first ??= child);
    return first;
  }

  /// The opaque surfaces of [layer], such as the card of a dialog. Only looks through render objects that are known to
  /// paint their child as it is. Behind anything else the blocks stay on top: too much is hidden then, never too
  /// little.
  List<Path> _surfacesOf(Element layer) {
    final surfaces = <Path>[];
    void look(Element element) {
      if (element is RenderObjectElement) {
        final object = element.renderObject;
        final shape = _opaqueShapeOf(object);
        if (shape != null) {
          final visible = Path()..addRect(_clipAround(object));
          final placed = shape.transform(object.getTransformTo(window).storage);
          return surfaces.add(Path.combine(PathOperation.intersect, placed, visible));
        }
        if (!_paintsChildAsItIs(object)) return;
      }
      element.debugVisitOnstageChildren(look);
    }

    look(layer);
    return surfaces;
  }

  static Path? _opaqueShapeOf(RenderObject object) {
    bool isOpaque(Color color) => HSVColor.fromColor(color).alpha == 1;
    if (object is RenderPhysicalShape && isOpaque(object.color)) return object.clipper?.getClip(object.size);
    if (object is RenderPhysicalModel && isOpaque(object.color)) {
      final bounds = Offset.zero & object.size;
      if (object.shape == BoxShape.circle) return Path()..addOval(bounds);
      return Path()..addRRect((object.borderRadius ?? BorderRadius.zero).toRRect(bounds));
    }
    return null;
  }

  static bool _paintsChildAsItIs(RenderObject object) => switch (object) {
        RenderOpacity(:final opacity) => opacity == 1,
        RenderAnimatedOpacity(:final opacity) => opacity.value == 1,
        RenderOffstage(:final offstage) => !offstage,
        RenderClipRect(:final clipper) => clipper == null,
        RenderConstraintsTransformBox() => false,
        RenderShiftedBox() ||
        RenderProxyBoxWithHitTestBehavior() ||
        RenderConstrainedBox() ||
        RenderLimitedBox() ||
        RenderTransform() ||
        RenderFractionalTranslation() ||
        RenderRepaintBoundary() ||
        RenderIgnorePointer() ||
        RenderAbsorbPointer() ||
        RenderSemanticsAnnotations() ||
        RenderBlockSemantics() ||
        RenderMergeSemantics() ||
        RenderExcludeSemantics() =>
          true,
        _ => false,
      };
}
