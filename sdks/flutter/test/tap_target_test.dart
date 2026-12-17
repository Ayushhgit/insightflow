// The copy of Material inside Flutter works with every version; the package that replaces it needs the newest.
// ignore_for_file: deprecated_member_use
import 'dart:async';

import 'package:flutter/cupertino.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:insightflow/insightflow.dart';
import 'package:insightflow/src/capture/tap_target.dart';

class ProductCard extends StatelessWidget {
  const ProductCard(this.name, {super.key});

  final String name;

  @override
  Widget build(BuildContext context) => GestureDetector(
        onTap: () {},
        child: Container(padding: const EdgeInsets.all(20), color: const Color(0xFFEEEEEE), child: Text(name)),
      );
}

void main() {
  final window = GlobalKey();

  Future<void> pump(WidgetTester tester, Widget body) async {
    await tester.pumpWidget(
      RepaintBoundary(key: window, child: MaterialApp(home: Scaffold(body: Center(child: body)))),
    );
    await tester.pumpAndSettle();
  }

  TapTarget at(Offset position, {bool hideText = false}) =>
      findTapTarget(window.currentContext! as Element, position, hideText: hideText)!;

  TapTarget on(WidgetTester tester, Finder finder, {bool hideText = false}) =>
      at(tester.getCenter(finder), hideText: hideText);

  testWidgets('a button is known by its key, and says what is on it', (tester) async {
    await pump(
      tester,
      ElevatedButton(key: const Key('add-to-cart'), onPressed: () {}, child: const Text('Add to cart')),
    );
    expect(on(tester, find.text('Add to cart')).props, {
      'x': 400,
      'y': 300,
      'ex': 0.5,
      'ey': 0.5,
      'selector': '#add-to-cart',
      'text': 'Add to cart',
      'tag': 'Button',
    });
  });

  final selectors = <String, (Widget, Finder, Object)>{
    'a Material button': (FilledButton(onPressed: () {}, child: const Text('Buy')), find.text('Buy'), 'Button "Buy"'),
    'a Cupertino button': (
      CupertinoButton(onPressed: () {}, child: const Text('Buy')),
      find.text('Buy'),
      'Button "Buy"'
    ),
    'a disabled button': (const TextButton(onPressed: null, child: Text('Buy')), find.text('Buy'), 'Button "Buy"'),
    'a button with a key that holds data': (
      TextButton(key: const Key('order-8231'), onPressed: () {}, child: const Text('Open')),
      find.text('Open'),
      'Button "Open"',
    ),
    'an icon with a tooltip': (
      IconButton(tooltip: 'Close', onPressed: () {}, icon: const Icon(Icons.close)),
      find.byType(Icon),
      'Button "Close"',
    ),
    'an icon without one': (
      IconButton(onPressed: () {}, icon: const Icon(Icons.close)),
      find.byType(Icon),
      matches(r'^Button\[icon=[0-9a-f]{4,5}\]$'),
    ),
    'an icon with a label for screen readers': (
      GestureDetector(onTap: () {}, child: const Icon(Icons.play_arrow, semanticLabel: 'Play')),
      find.byType(Icon),
      'Icon "Play"',
    ),
    'a card': (
      Card(
        child: InkWell(
          onTap: () {},
          child: const SizedBox(width: 300, height: 90, child: Column(children: [Text('Filter coffee'), Text('₹180')])),
        ),
      ),
      find.text('₹180'),
      'View "Filter coffee ₹180"',
    ),
    "the app's own widget": (const ProductCard('Masala chai'), find.text('Masala chai'), 'ProductCard "Masala chai"'),
    'a switch': (Switch(value: true, onChanged: (_) {}), find.byType(Switch), 'Switch'),
    'text that does nothing': (const Text('Corner Shop'), find.text('Corner Shop'), 'Text "Corner Shop"'),
    'a page that closes the keyboard when tapped': (
      GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: () {},
        child: const SizedBox.expand(child: Center(child: Text('Nothing here'))),
      ),
      find.text('Nothing here'),
      'Text "Nothing here"',
    ),
    'a developer name for tests and screen readers': (
      Semantics(identifier: 'pay-now', child: GestureDetector(onTap: () {}, child: const Text('Pay'))),
      find.text('Pay'),
      '#pay-now',
    ),
    'a tab': (
      DefaultTabController(
        length: 2,
        child: TabBar(onTap: (_) {}, tabs: const [Tab(text: 'Offers'), Tab(text: 'Orders')]),
      ),
      find.text('Orders'),
      endsWith('"Orders"'),
    ),
    'a tile with a switch': (
      SwitchListTile(title: const Text('Dark mode'), value: true, onChanged: (_) {}),
      find.text('Dark mode'),
      endsWith('"Dark mode"'),
    ),
  };
  for (final MapEntry(key: what, value: (widget, finder, selector)) in selectors.entries) {
    testWidgets('finds $what', (tester) async {
      await pump(tester, widget);
      expect(on(tester, finder).props['selector'], selector);
    });
  }

  testWidgets('a row has all of its text, and the same name wherever it is tapped', (tester) async {
    await pump(
      tester,
      ListView(
        children: [
          ListTile(
            key: const Key('product-filter-coffee'),
            leading: const Icon(Icons.coffee),
            title: const Text('Filter coffee'),
            trailing: const Text('₹180'),
            onTap: () {},
          ),
          ListTile(key: const Key('product-masala-chai'), title: const Text('Masala chai'), onTap: () {}),
        ],
      ),
    );
    for (final finder in [find.byType(Icon), find.text('Filter coffee'), find.text('₹180')]) {
      final props = on(tester, finder).props;
      expect(props['selector'], '#product-filter-coffee');
      expect(props['text'], 'Filter coffee ₹180');
    }
    expect(on(tester, find.text('₹180')).props['ex'], greaterThan(0.9));
    expect(on(tester, find.text('Masala chai')).props['selector'], '#product-masala-chai');
  });

  testWidgets('finds buttons in dialogs, sheets and menus', (tester) async {
    await pump(tester, const Text('page'));
    final context = tester.element(find.text('page'));
    unawaited(
      showDialog<void>(
        context: context,
        builder: (_) => AlertDialog(
          title: const Text('Delete this order?'),
          actions: [TextButton(onPressed: () {}, child: const Text('Delete'))],
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(on(tester, find.text('Delete')).props['selector'], 'Button "Delete"');
    expect(at(const Offset(5, 5)).props['selector'], startsWith('ModalBarrier'));

    unawaited(
      showMenu<int>(
        context: context,
        position: RelativeRect.fill,
        items: const [PopupMenuItem(value: 1, child: Text('Share'))],
      ),
    );
    await tester.pumpAndSettle();
    expect(on(tester, find.text('Share')).props['text'], 'Share');
  });

  testWidgets('finds links inside of text', (tester) async {
    final recognizer = TapGestureRecognizer()..onTap = () {};
    addTearDown(recognizer.dispose);
    await pump(
      tester,
      Text.rich(
        TextSpan(
          text: 'I accept the ',
          children: [TextSpan(text: 'terms', recognizer: recognizer)],
        ),
        key: const Key('consent'),
      ),
    );
    expect(at(tester.getTopRight(find.byType(RichText)) + const Offset(-5, 5)).props['selector'], 'Link "terms"');
    expect(at(tester.getTopLeft(find.byType(RichText)) + const Offset(5, 5)).props['selector'], '#consent');
  });

  testWidgets('a field is known by its label, and what was typed is never read', (tester) async {
    await pump(
      tester,
      const SizedBox(width: 300, child: TextField(decoration: InputDecoration(labelText: 'Coupon code'))),
    );
    for (final text in ['', 'SECRET123']) {
      await tester.enterText(find.byType(TextField), text);
      await tester.pumpAndSettle();
      final props = on(tester, find.byType(TextField)).props;
      expect(props['selector'], 'TextField "Coupon code"');
      expect(props['tag'], 'TextField');
      expect('$props', isNot(contains('SECRET')));
    }
  });

  testWidgets('labels are cleaned', (tester) async {
    await pump(tester, TextButton(onPressed: () {}, child: const Text('Call 9876543210')));
    expect(on(tester, find.byType(TextButton)).props['text'], 'Call [number]');
  });

  testWidgets('what is masked has no label', (tester) async {
    await pump(
      tester,
      Column(
        children: [
          InsightFlowMask(
            child: TextButton(onPressed: () {}, child: const Text('Card 4921')),
          ),
          InkWell(
            onTap: () {},
            child: const Row(
              children: [
                Text('Balance'),
                InsightFlowMask(child: Text('5000')),
              ],
            ),
          ),
        ],
      ),
    );
    final button = on(tester, find.text('Card 4921'));
    expect(button.props['selector'], 'Button');
    expect(button.props, isNot(contains('text')));
    expect(button.isBlocked, isFalse);
    expect(on(tester, find.text('Balance')).props['text'], 'Balance');
    expect(on(tester, find.text('5000')).props, isNot(contains('text')));
  });

  testWidgets('with all text hidden, taps have no label', (tester) async {
    await pump(tester, TextButton(onPressed: () {}, child: const Text('Open')));
    final props = on(tester, find.text('Open'), hideText: true).props;
    expect(props['selector'], 'Button');
    expect(props, isNot(contains('text')));
  });

  testWidgets('a blocked area says neither what was tapped nor where', (tester) async {
    await pump(
      tester,
      InsightFlowBlock(
        key: const Key('pin-pad'),
        child: SizedBox(
          width: 200,
          height: 100,
          child: Row(
            children: [
              for (final digit in ['1', '2'])
                Expanded(child: TextButton(key: Key('digit-$digit'), onPressed: () {}, child: Text(digit))),
            ],
          ),
        ),
      ),
    );
    final first = on(tester, find.text('1'));
    expect(first.isBlocked, isTrue);
    expect(first.position, const Offset(400, 300));
    expect(first.props, {'x': 400, 'y': 300, 'ex': 0.5, 'ey': 0.5, 'selector': '#pin-pad', 'tag': 'Blocked'});
    expect(on(tester, find.text('2')).props, first.props);
  });

  testWidgets('knows where inside of a turned and scaled control a tap was', (tester) async {
    await pump(
      tester,
      Transform.rotate(
        angle: 3.14159265,
        child: Transform.scale(
          scale: 0.5,
          child: GestureDetector(
            onTap: () {},
            child: const ColoredBox(color: Color(0xFF00AA00), child: SizedBox(width: 200, height: 100)),
          ),
        ),
      ),
    );
    final props = at(const Offset(375, 300)).props; // a quarter from the left, so three quarters seen from the control
    expect(props['ex'], closeTo(0.75, 0.001));
    expect(props['ey'], closeTo(0.5, 0.001));
  });
}
