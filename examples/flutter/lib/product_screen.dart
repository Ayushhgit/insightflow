import 'package:material_ui/material_ui.dart';

import 'product.dart';

class ProductScreen extends StatefulWidget {
  const ProductScreen(this.product, {super.key});

  final Product product;

  @override
  State<ProductScreen> createState() => _ProductScreenState();
}

class _ProductScreenState extends State<ProductScreen> {
  int _inCart = 0;

  @override
  Widget build(BuildContext context) {
    final product = widget.product;
    final text = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          SizedBox(height: 160, child: ProductPicture(product, iconSize: 72)),
          const SizedBox(height: 16),
          Text(product.title, style: text.headlineMedium),
          Text(product.price, style: text.titleLarge?.copyWith(color: product.color)),
          const SizedBox(height: 8),
          const Text('Freshly made, with hot milk on the side. Served in a steel tumbler.'),
          const SizedBox(height: 8),
          Text('In cart: $_inCart'),
          const SizedBox(height: 16),
          FilledButton(
            key: const Key('add-to-cart'),
            onPressed: () => setState(() => _inCart++),
            child: const Text('Add to cart'),
          ),
          // Does nothing, on purpose: people tap it again and again.
          OutlinedButton(key: const Key('size-guide'), onPressed: () {}, child: const Text('Size guide')),
        ],
      ),
    );
  }
}
