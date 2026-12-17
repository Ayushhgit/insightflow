import 'package:cornershop/main.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:insightflow/insightflow.dart';
import 'package:material_ui/material_ui.dart';

/// The shop works, with the SDK around it, which does nothing in the tests of an app.
void main() {
  testWidgets('buy a coffee', (tester) async {
    await tester.pumpWidget(const InsightFlowApp(child: CornerShop()));
    expect(find.text('Loyalty card 4921 8830 1177'), findsOneWidget);
    expect(find.text('₹120'), findsOneWidget);

    await tester.tap(find.byKey(const Key('product-filter-coffee')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('add-to-cart')));
    await tester.tap(find.byKey(const Key('size-guide')));
    await tester.pumpAndSettle();
    expect(find.text('In cart: 1'), findsOneWidget);

    await tester.pageBack();
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('open-cart')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('coupon')), 'SECRET123');
    await tester.tap(find.byKey(const Key('checkout')));
    await tester.pumpAndSettle();
    expect(find.text('Order placed'), findsOneWidget);

    await tester.tap(find.byKey(const Key('sign-in')));
    await tester.tap(find.byKey(const Key('break-things')));
    expect(tester.takeException(), isStateError);
    expect(InsightFlow.sessionId, isNull);
  });
}
