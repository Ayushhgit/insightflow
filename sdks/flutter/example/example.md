```dart
import 'package:flutter/material.dart';
import 'package:insightflow/insightflow.dart';

void main() => InsightFlow.runApp(
  const MyApp(),
  projectId: 'if_xxxxxxxxxxxxxxxxxxxxxxxx', // the project's key: Settings → App in the dashboard
  apiHost: 'https://YOUR_INSIGHTFLOW_HOST',
);

class MyApp extends StatelessWidget {
  const MyApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
    navigatorObservers: [InsightFlow.observer],
    home: const HomeScreen(),
  );
}

class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
    body: Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          // A solid block in heatmaps and replays.
          const InsightFlowMask(child: Text('Loyalty card 4921 8830 1177')),
          FilledButton(
            onPressed: () => InsightFlow.track('checkout_started', {'total': 180, 'currency': 'INR'}),
            child: const Text('Checkout'),
          ),
        ],
      ),
    ),
  );
}
```

A complete app with several screens:
[Corner Shop](https://github.com/Ayushhgit/insightflow/tree/main/examples/flutter).
