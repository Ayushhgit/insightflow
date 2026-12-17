import 'package:insightflow/insightflow.dart';
import 'package:material_ui/material_ui.dart';

import 'home_screen.dart';

/// Run with `--dart-define=IF_KEY=…`, the project's key (Settings → App in the dashboard), and
/// `--dart-define=IF_HOST=…`, the address of the server.
void main() => InsightFlow.runApp(
  const CornerShop(),
  projectId: const String.fromEnvironment('IF_KEY'),
  apiHost: const String.fromEnvironment('IF_HOST', defaultValue: 'http://localhost:5190'),
  options: const InsightFlowOptions(debug: bool.fromEnvironment('IF_DEBUG')),
);

class CornerShop extends StatelessWidget {
  const CornerShop({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'Corner Shop',
    debugShowCheckedModeBanner: false,
    theme: ThemeData(
      colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF1F6F54), surface: const Color(0xFFFAF6F0)),
    ),
    navigatorObservers: [InsightFlow.observer],
    home: const HomeScreen(),
  );
}
