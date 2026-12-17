// The copy of Material inside Flutter works with every version; the package that replaces it needs the newest.
// ignore_for_file: deprecated_member_use
import 'dart:async';

import 'package:auto_route/auto_route.dart';
import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:insightflow/src/capture/screen_names.dart';
import 'package:insightflow/src/capture/screens.dart';

class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context) => const Center(child: Text('home'));
}

class ProductPage extends StatefulWidget {
  const ProductPage({super.key});

  @override
  State<ProductPage> createState() => _ProductPageState();
}

class _ProductPageState extends State<ProductPage> {
  @override
  Widget build(BuildContext context) => const Center(child: Text('product'));
}

class _AutoRouter extends RootStackRouter {
  @override
  List<AutoRoute> get routes => [
        AutoRoute(page: PageInfo('HomeRoute', builder: (_) => const HomeScreen()), initial: true),
        AutoRoute(page: PageInfo('ProductRoute', builder: (_) => const ProductPage())),
      ];
}

void main() {
  late List<String> seen;
  late Screens screens;
  final navigator = GlobalKey<NavigatorState>();

  setUp(() {
    seen = [];
    screens = Screens(now: () => 0, onScreen: (screen, at) => seen.add(screen.name));
  });

  ScreenObserver observer() => ScreenObserver(screens);

  Future<void> pumpApp(WidgetTester tester, {Widget home = const HomeScreen()}) async {
    await tester.pumpWidget(MaterialApp(navigatorKey: navigator, navigatorObservers: [observer()], home: home));
    await tester.pumpAndSettle();
  }

  MaterialPageRoute<void> routeTo(Widget page, {String? name}) =>
      MaterialPageRoute(builder: (_) => page, settings: RouteSettings(name: name));

  Future<void> go(WidgetTester tester, void Function(NavigatorState navigator) move) async {
    move(navigator.currentState!);
    await tester.pumpAndSettle();
  }

  testWidgets('screens have the name of their route, or else of their widget', (tester) async {
    await pumpApp(tester);
    await go(tester, (it) => it.push(routeTo(const ProductPage())));
    await go(tester, (it) => it.push(routeTo(const ProductPage(), name: '/users/8231?tab=orders')));
    await go(tester, (it) => it.pop());
    await go(tester, (it) => it.pop());
    expect(seen, ['Home', 'Product', 'users/[id]', 'Product', 'Home']);
  });

  testWidgets('the app theme, a scaffold and providers are not the name of a screen', (tester) async {
    await pumpApp(
      tester,
      home: Theme(
        data: ThemeData.light(),
        child: Builder(builder: (_) => const SafeArea(child: KeyedSubtree(child: ProductPage()))),
      ),
    );
    await go(tester, (it) => it.push(routeTo(const Scaffold(body: HomeScreen()))));
    expect(seen, ['Product', 'Unnamed screen']);
  });

  testWidgets('dialogs, sheets and menus leave the screen where it is', (tester) async {
    await pumpApp(tester);
    final context = navigator.currentContext!;
    for (final open in <void Function()>[
      () => showDialog<void>(context: context, builder: (_) => const AlertDialog(title: Text('Sure?'))),
      () => showModalBottomSheet<void>(context: context, builder: (_) => const Text('sheet')),
      () => showCupertinoModalPopup<void>(context: context, builder: (_) => const Text('popup')),
      () => showMenu<int>(
            context: context,
            position: RelativeRect.fill,
            items: const [PopupMenuItem(value: 1, child: Text('one'))],
          ),
    ]) {
      open();
      await tester.pumpAndSettle();
      await go(tester, (it) => it.pop());
    }
    expect(seen, ['Home']);
  });

  testWidgets('replacing a screen, or clearing the way to one, is one change', (tester) async {
    await pumpApp(tester);
    await go(tester, (it) => it.push(routeTo(const ProductPage(), name: 'a')));
    await go(tester, (it) => it.pushReplacement(routeTo(const ProductPage(), name: 'b')));
    await go(tester, (it) => it.push(routeTo(const ProductPage(), name: 'c')));
    await go(tester, (it) => it.pushAndRemoveUntil(routeTo(const ProductPage(), name: 'd'), (_) => false));
    await go(tester, (it) {
      it
        ..pop()
        ..push(routeTo(const ProductPage(), name: 'e'));
    });
    expect(seen, ['Home', 'a', 'b', 'c', 'd', 'e']);
  });

  testWidgets('the app can give a screen another name, also for later', (tester) async {
    await pumpApp(tester);
    screens.name('Offers', const {'sort': 'price'});
    await go(tester, (it) => it.push(routeTo(const ProductPage())));
    await go(tester, (it) => it.pop());
    expect(seen, ['Home', 'Offers', 'Product', 'Offers']);
  });

  testWidgets('every tab can have a navigator of its own', (tester) async {
    final controller = CupertinoTabController();
    addTearDown(controller.dispose);
    final inProduct = GlobalKey<NavigatorState>();
    await tester.pumpWidget(
      CupertinoApp(
        navigatorObservers: [observer()],
        home: CupertinoTabScaffold(
          controller: controller,
          tabBar: CupertinoTabBar(
            items: const [
              BottomNavigationBarItem(icon: Icon(CupertinoIcons.home), label: 'Home'),
              BottomNavigationBarItem(icon: Icon(CupertinoIcons.cart), label: 'Product'),
            ],
          ),
          tabBuilder: (_, index) => CupertinoTabView(
            navigatorKey: index == 1 ? inProduct : null,
            navigatorObservers: [observer()],
            builder: (_) => index == 0 ? const HomeScreen() : const ProductPage(),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    Future<void> open(int tab) async {
      controller.index = tab;
      screens.lookAgain(); // as after every tap
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pumpAndSettle();
    }

    await open(1);
    unawaited(inProduct.currentState!.push(routeTo(const ProductPage(), name: 'Sizes')));
    await tester.pumpAndSettle();
    await open(0);
    await open(1);
    expect(seen, ['Home', 'Product', 'Sizes', 'Home', 'Sizes']);
  });

  testWidgets('go_router, with a navigator for every branch', (tester) async {
    late StatefulNavigationShell branches;
    final router = GoRouter(
      observers: [observer()],
      routes: [
        StatefulShellRoute.indexedStack(
          builder: (context, state, shell) => branches = shell,
          branches: [
            StatefulShellBranch(
              observers: [observer()],
              routes: [GoRoute(path: '/', builder: (_, __) => const HomeScreen())],
            ),
            StatefulShellBranch(
              observers: [observer()],
              routes: [
                GoRoute(
                  path: '/orders',
                  builder: (_, __) => const HomeScreen(),
                  routes: [GoRoute(path: ':id', builder: (_, __) => const ProductPage())],
                ),
              ],
            ),
          ],
        ),
        GoRoute(path: '/cart', name: 'Cart', builder: (_, __) => const ProductPage()),
      ],
    );
    addTearDown(router.dispose);
    await tester.pumpWidget(MaterialApp.router(routerConfig: router));
    await tester.pumpAndSettle();
    router.go('/orders');
    await tester.pumpAndSettle();
    router.go('/orders/8231');
    await tester.pumpAndSettle();
    branches.goBranch(0);
    screens.lookAgain();
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pumpAndSettle();
    unawaited(router.push('/cart?coupon=SECRET'));
    await tester.pumpAndSettle();
    router.pop();
    await tester.pumpAndSettle();
    expect(seen, ['Home', 'orders', 'Product', 'Home', 'Cart', 'Home']);
  });

  testWidgets('auto_route', (tester) async {
    final router = _AutoRouter();
    await tester.pumpWidget(MaterialApp.router(routerConfig: router.config(navigatorObservers: () => [observer()])));
    await tester.pumpAndSettle();
    unawaited(router.push(const PageRouteInfo('ProductRoute')));
    await tester.pumpAndSettle();
    expect(seen, ['Home', 'Product']);
  });

  testWidgets('without an observer the first screen is found', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: ProductPage()));
    screens.findFirst(WidgetsBinding.instance.rootElement!, 0);
    expect(seen, ['Product']);
    screens.findFirst(WidgetsBinding.instance.rootElement!, 0);
    expect(seen, hasLength(1));
  });

  testWidgets('an app without a navigator has one screen', (tester) async {
    await tester.pumpWidget(const Directionality(textDirection: TextDirection.ltr, child: ProductPage()));
    screens.findFirst(WidgetsBinding.instance.rootElement!, 0);
    expect(seen, ['Home']);
  });

  test('names do not hold data', () {
    expect(tidyScreenName('/users/8231?tab=orders'), 'users/[id]');
    expect(tidyScreenName('https://shop.example/orders/5f0c6a9e-32b1-4c70#top'), 'orders/[id]');
    expect(tidyScreenName('/invite/ana%40example.com'), 'invite/[id]');
    expect(tidyScreenName('Order 8231'), 'Order [id]');
    expect(tidyScreenName('/step/2'), 'step/[id]');
    expect(tidyScreenName('/facade/deadbeef'), 'facade/deadbeef');
    expect(tidyScreenName('/über/jürgen%40example.com'), 'über/[id]');
    expect(tidyScreenName('/'), '/');
  });
}
