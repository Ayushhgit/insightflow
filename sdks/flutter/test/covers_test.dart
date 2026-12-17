// The copy of Material inside Flutter works with every version; the package that replaces it needs the newest.
// ignore_for_file: deprecated_member_use
import 'dart:async';

import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:insightflow/insightflow.dart';
import 'package:insightflow/src/replay/covers.dart';

const Widget _secret = InsightFlowMask(
  child: SizedBox(key: Key('secret'), width: 100, height: 50, child: ColoredBox(color: Color(0xFFFF0000))),
);
final Finder _secretBox = find.byKey(const Key('secret'));

void main() {
  final window = GlobalKey();

  Future<void> pump(WidgetTester tester, Widget body) async {
    await tester.pumpWidget(
      RepaintBoundary(key: window, child: MaterialApp(home: Scaffold(body: Center(child: body)))),
    );
    await tester.pumpAndSettle();
  }

  List<Cover> findCovers({bool allInputs = true, bool allText = false}) {
    final root = window.currentContext! as Element;
    return CoverFinder(root.renderObject! as RenderBox, allInputs: allInputs, allText: allText).find(root);
  }

  List<Rect> rects({bool allInputs = true, bool allText = false}) =>
      [for (final cover in findCovers(allInputs: allInputs, allText: allText)) cover.rect];

  Matcher covering(Rect wanted) => predicate<Rect>(
        (rect) =>
            rect.expandToInclude(wanted) == rect && rect.width < wanted.width + 12 && rect.height < wanted.height + 12,
        'covers $wanted and little more',
      );

  testWidgets('masked and blocked widgets', (tester) async {
    await pump(tester, const Column(children: [_secret, Text('open'), InsightFlowBlock(child: Text('1234'))]));
    expect(rects(), [covering(tester.getRect(_secretBox)), covering(tester.getRect(find.text('1234')))]);
  });

  group('fields', () {
    final field = find.byType(EditableText);

    testWidgets('are covered while they have content', (tester) async {
      await pump(tester, const SizedBox(width: 300, child: TextField()));
      expect(rects(), isEmpty);
      await tester.enterText(field, 'SECRET123');
      await tester.pumpAndSettle();
      expect(rects(), [covering(tester.getRect(field))]);
    });

    testWidgets('that are private are covered whatever the settings say', (tester) async {
      for (final (widget, isPrivate) in [
        (const TextField(), false),
        (const TextField(keyboardType: TextInputType.emailAddress), true),
        (const TextField(keyboardType: TextInputType.phone), true),
        (const TextField(autofillHints: [AutofillHints.creditCardNumber]), true),
        (const CupertinoTextField(autofillHints: [AutofillHints.creditCardNumber]), true),
        (const TextField(autofillHints: [AutofillHints.addressCity]), false),
      ]) {
        await pump(tester, SizedBox(key: UniqueKey(), width: 300, child: widget));
        await tester.enterText(field, 'content');
        await tester.pumpAndSettle();
        expect(rects(allInputs: false), isPrivate ? [covering(tester.getRect(field))] : isEmpty, reason: '$widget');
      }
    });

    testWidgets('for passwords are always covered, also when a button shows what is in them', (tester) async {
      Widget password({required bool isHidden}) =>
          SizedBox(width: 300, child: TextField(key: const Key('password'), obscureText: isHidden));
      await pump(tester, password(isHidden: true));
      expect(rects(allInputs: false), hasLength(1));
      await tester.enterText(field, 'hunter2');
      await pump(tester, password(isHidden: false));
      expect(rects(allInputs: false), [covering(tester.getRect(field))]);
    });

    testWidgets('show a steady cursor, so that blinking makes no pictures', (tester) async {
      await pump(tester, const SizedBox(width: 300, child: TextField()));
      await tester.showKeyboard(field);
      await tester.pumpAndSettle();
      final caret = findCovers().single;
      expect(caret.rect.width, lessThan(4));
      expect(caret.color, isNot(Cover(Rect.zero).color));
    });
  });

  testWidgets('all text, but no icons, when asked', (tester) async {
    await pump(tester, const Row(children: [Icon(Icons.coffee), Text('Filter coffee'), Text('180')]));
    expect(rects(), isEmpty);
    expect(rects(allText: true), [
      covering(tester.getRect(find.text('Filter coffee'))),
      covering(tester.getRect(find.text('180'))),
    ]);
  });

  testWidgets('only the part that shows of something that is scrolled', (tester) async {
    final controller = ScrollController(initialScrollOffset: 20);
    addTearDown(controller.dispose);
    await pump(
      tester,
      SizedBox(
        width: 100,
        height: 200,
        child: SingleChildScrollView(
          controller: controller,
          child: const Column(children: [_secret, SizedBox(height: 600), _Below()]),
        ),
      ),
    );
    final box = tester.getRect(_secretBox);
    expect(rects().single, Rect.fromLTRB(box.left, box.top + 20, box.right, box.bottom));
  });

  testWidgets('what is drawn outside of its own box', (tester) async {
    await pump(
      tester,
      const InsightFlowMask(
        child: SizedBox(
          width: 100,
          height: 50,
          child: Stack(
            clipBehavior: Clip.none,
            children: [
              Positioned(left: 80, top: 30, width: 60, height: 60, child: ColoredBox(color: Color(0xFFFF0000)))
            ],
          ),
        ),
      ),
    );
    expect(rects().single, const Rect.fromLTRB(350, 275, 490, 365));
  });

  testWidgets('turned and scaled widgets where they end up', (tester) async {
    await pump(
      tester,
      Transform.rotate(angle: 3.14159265 / 2, child: Transform.scale(scale: 2, child: _secret)),
    );
    final rect = rects().single;
    final expected = Rect.fromCenter(center: const Offset(400, 300), width: 100, height: 200);
    for (final (a, b) in [
      (rect.left, expected.left),
      (rect.top, expected.top),
      (rect.right, expected.right),
      (rect.bottom, expected.bottom),
    ]) {
      expect(a, closeTo(b, 0.01));
    }
  });

  testWidgets('nothing that is not on the screen', (tester) async {
    await pump(
      tester,
      const Column(
        children: [
          SizedBox(width: 100, height: 50, child: IndexedStack(index: 1, children: [_secret, Text('second tab')])),
          Offstage(child: _secret),
          Opacity(opacity: 0, child: _secret),
          Visibility(visible: false, child: _secret),
          Visibility(visible: false, maintainState: true, child: _secret),
          Visibility.maintain(visible: false, child: _secret),
        ],
      ),
    );
    expect(rects(), isEmpty);
  });

  testWidgets('nothing of a screen below another one', (tester) async {
    await pump(tester, _secret);
    expect(rects(), hasLength(1));
    final navigator = tester.state<NavigatorState>(find.byType(Navigator));
    unawaited(navigator.push(MaterialPageRoute<void>(builder: (_) => const Scaffold(body: Text('next')))));
    await tester.pumpAndSettle();
    expect(rects(), isEmpty);
    navigator.pop();
    await tester.pumpAndSettle();
    expect(rects(), hasLength(1));
  });

  testWidgets('not the dialog in front of what is covered', (tester) async {
    await pump(tester, _secret);
    unawaited(
      showDialog<void>(
        context: tester.element(_secretBox),
        builder: (_) => const AlertDialog(title: Text('Sure?'), content: SizedBox(width: 300, height: 200)),
      ),
    );
    await tester.pumpAndSettle();
    final cover = findCovers().single;
    expect(cover.rect, covering(tester.getRect(_secretBox)));
    expect(cover.hiddenBy.any((surface) => surface.contains(tester.getCenter(find.byType(AlertDialog)))), isTrue);
    expect(cover.hiddenBy.any((surface) => surface.contains(const Offset(5, 5))), isFalse);
  });
}

class _Below extends StatelessWidget {
  const _Below();

  @override
  Widget build(BuildContext context) => const InsightFlowMask(child: SizedBox(width: 100, height: 50));
}
