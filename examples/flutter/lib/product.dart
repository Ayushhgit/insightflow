import 'package:material_ui/material_ui.dart';

/// What the shop sells.
enum Product {
  filterCoffee('filter-coffee', 'Filter coffee', '₹180', Icons.coffee, Color(0xFF6F4E37)),
  masalaChai('masala-chai', 'Masala chai', '₹120', Icons.emoji_food_beverage, Color(0xFFC77F3A));

  const Product(this.id, this.title, this.price, this.icon, this.color);

  final String id;
  final String title;
  final String price;
  final IconData icon;
  final Color color;
}

/// The picture of a [Product].
class ProductPicture extends StatelessWidget {
  const ProductPicture(this.product, {super.key, required this.iconSize});

  final Product product;
  final double iconSize;

  @override
  Widget build(BuildContext context) => DecoratedBox(
    decoration: BoxDecoration(
      borderRadius: BorderRadius.circular(12),
      gradient: LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [Color.lerp(product.color, Colors.white, 0.35)!, product.color],
      ),
    ),
    child: Center(
      child: Icon(product.icon, size: iconSize, color: Colors.white),
    ),
  );
}
