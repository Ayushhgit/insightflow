import 'package:flutter/widgets.dart';

/// Hides what is inside from InsightFlow: pictures show a solid block in its place, and taps in there are reported
/// without the label of what was tapped.
///
/// ```dart
/// InsightFlowMask(child: Text('Account ${account.number}'))
/// ```
class InsightFlowMask extends StatelessWidget {
  /// Masks [child].
  const InsightFlowMask({super.key, required this.child});

  /// What to hide.
  final Widget child;

  @override
  Widget build(BuildContext context) => child;
}

/// Like [InsightFlowMask], and nothing inside is ever looked at: taps only say that the block was tapped, not where.
/// Meant for things like a PIN pad, where the position of a tap gives the digit away.
class InsightFlowBlock extends StatelessWidget {
  /// Blocks [child].
  const InsightFlowBlock({super.key, required this.child});

  /// What to leave out.
  final Widget child;

  @override
  Widget build(BuildContext context) => child;
}
