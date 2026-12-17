import 'package:insightflow/insightflow.dart';
import 'package:material_ui/material_ui.dart';

class CartScreen extends StatefulWidget {
  const CartScreen({super.key});

  @override
  State<CartScreen> createState() => _CartScreenState();
}

class _CartScreenState extends State<CartScreen> {
  bool _isPlaced = false;

  void _checkOut() {
    InsightFlow.track('checkout_started', {'items': 1, 'total': 180, 'currency': 'INR'});
    setState(() => _isPlaced = true);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Your cart')),
    body: ListView(
      padding: const EdgeInsets.all(16),
      children: [
        // The name by which tests outside of the app find the field.
        Semantics(
          container: true,
          identifier: 'coupon',
          child: const TextField(
            key: Key('coupon'),
            autocorrect: false,
            textInputAction: TextInputAction.done,
            decoration: InputDecoration(
              labelText: 'Coupon code',
              border: OutlineInputBorder(),
              filled: true,
              fillColor: Colors.white,
            ),
          ),
        ),
        const SizedBox(height: 16),
        FilledButton(key: const Key('checkout'), onPressed: _checkOut, child: const Text('Checkout')),
        if (_isPlaced)
          const ListTile(
            leading: Icon(Icons.check_circle, color: Color(0xFF1F6F54)),
            title: Text('Order placed'),
          ),
        OutlinedButton(
          key: const Key('sign-in'),
          onPressed: () => InsightFlow.identify('user-42', {'plan': 'pro'}),
          child: const Text('Sign in'),
        ),
        TextButton(
          key: const Key('break-things'),
          onPressed: () => throw StateError('Cart total is not a number'),
          child: const Text('Break things'),
        ),
      ],
    ),
  );
}
