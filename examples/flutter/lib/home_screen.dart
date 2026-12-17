import 'package:insightflow/insightflow.dart';
import 'package:material_ui/material_ui.dart';

import 'cart_screen.dart';
import 'product.dart';
import 'product_screen.dart';

class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Corner Shop')),
    body: ListView(
      padding: const EdgeInsets.all(16),
      children: [
        // Pictures show a solid block here.
        const InsightFlowMask(child: _LoyaltyCard()),
        const SizedBox(height: 16),
        for (final product in Product.values)
          Card(
            color: Colors.white,
            child: ListTile(
              key: Key('product-${product.id}'),
              leading: SizedBox.square(dimension: 48, child: ProductPicture(product, iconSize: 26)),
              title: Text(product.title),
              trailing: Text(product.price),
              onTap: () => Navigator.push(
                context,
                // No name: the SDK calls the screen "Product", after its widget.
                MaterialPageRoute<void>(builder: (_) => ProductScreen(product)),
              ),
            ),
          ),
        const SizedBox(height: 16),
        FilledButton(
          key: const Key('open-cart'),
          onPressed: () => Navigator.push(
            context,
            MaterialPageRoute<void>(
              settings: const RouteSettings(name: 'Cart'),
              builder: (_) => const CartScreen(),
            ),
          ),
          child: const Text('Cart'),
        ),
      ],
    ),
  );
}

class _LoyaltyCard extends StatelessWidget {
  const _LoyaltyCard();

  @override
  Widget build(BuildContext context) => const Card(
    color: Color(0xFFEFE3D3),
    child: Padding(padding: EdgeInsets.all(16), child: Text('Loyalty card 4921 8830 1177')),
  );
}
