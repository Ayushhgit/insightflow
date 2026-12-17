import 'dart:async';

import 'package:flutter/widgets.dart' as flutter show runApp;
import 'package:flutter/widgets.dart' show NavigatorObserver, Widget, WidgetsBinding;

import 'capture/screens.dart';
import 'client.dart';
import 'options.dart';
import 'widgets/app.dart';

/// Analytics for this app.
///
/// ```dart
/// void main() => InsightFlow.runApp(
///   const MyApp(),
///   projectId: 'if_xxxxxxxxxxxxxxxxxxxxxxxx',
///   apiHost: 'https://YOUR_INSIGHTFLOW_HOST',
/// );
/// ```
///
/// Every method returns at once and never throws. Calls made before the SDK is ready are queued.
abstract final class InsightFlow {
  /// Starts the SDK and runs [app], in place of Flutter's own `runApp`. Also catches errors that nobody else does.
  ///
  /// [projectId] is the public key of the project, which the dashboard shows under Settings → App, and [apiHost] the
  /// address of your InsightFlow server.
  static void runApp(
    Widget app, {
    required String projectId,
    required String apiHost,
    InsightFlowOptions options = const InsightFlowOptions(),
  }) {
    void run() {
      start(projectId: projectId, apiHost: apiHost, options: options);
      flutter.runApp(InsightFlowApp(child: app));
    }

    // Flutter wants its binding and the app in the same zone, so an app that made the binding itself stays in its own.
    // Its errors still arrive through the handlers that start() sets.
    if (_hasBinding) return run();
    final outside = Zone.current;
    runZonedGuarded(run, (error, stack) {
      Client.instance.errors.uncaught(error, stack);
      outside.handleUncaughtError(error, stack);
    });
  }

  /// Starts the SDK, for apps that call `runApp` themselves. Wrap the app in [InsightFlowApp] as well, for taps and
  /// pictures:
  ///
  /// ```dart
  /// void main() {
  ///   InsightFlow.start(projectId: 'if_…', apiHost: 'https://…');
  ///   runApp(const InsightFlowApp(child: MyApp()));
  /// }
  /// ```
  static void start({
    required String projectId,
    required String apiHost,
    InsightFlowOptions options = const InsightFlowOptions(),
  }) =>
      Client.instance.start(projectId: projectId, apiHost: apiHost, options: options);

  /// Reports screens as people move through the app. Add it to every navigator whose screens should count:
  ///
  /// ```dart
  /// MaterialApp(navigatorObservers: [InsightFlow.observer], …)
  /// GoRouter(observers: [InsightFlow.observer], …)
  /// ```
  ///
  /// Each call returns a new observer, because Flutter does not let navigators share one.
  static NavigatorObserver get observer => ScreenObserver(Client.instance.screens);

  /// Reports that the screen [name] is showing, for tabs and other changes that no navigator knows of, or to give the
  /// current screen another name. Use the name of the screen, not its data: `Order`, not `Order 8231`.
  static void screen(String name, [Map<String, Object?>? props]) => Client.instance.screen(name, props);

  /// Records an event of your own, such as `purchase_completed` with `{'amount': 499}`.
  static void track(String event, [Map<String, Object?>? props]) => Client.instance.track(event, props);

  /// Says who is using the app, after they signed in. [userId] is your own id for them.
  static void identify(String userId, [Map<String, Object?>? traits]) => Client.instance.identify(userId, traits);

  /// Reports an error that the app caught itself. Uncaught errors are reported without this.
  static void captureError(Object error, {StackTrace? stackTrace, Map<String, Object?>? props}) =>
      Client.instance.captureError(error, stackTrace, props);

  /// Forgets the person, after they signed out. What follows belongs to a new, anonymous visitor.
  static void reset() => Client.instance.reset();

  /// Gives or withdraws consent. The choice is remembered. Withdrawing stops tracking and deletes what was not sent
  /// yet.
  static void setConsent(bool granted) => Client.instance.setConsent(granted);

  /// Sends what is waiting now instead of within 15 seconds.
  static Future<void> flush() => Client.instance.flush();

  /// The random id of this install, or null while nothing is tracked.
  static String? get visitorId => Client.instance.visitorId;

  /// The id of the current session, or null while nothing is tracked.
  static String? get sessionId => Client.instance.sessionId;

  static bool get _hasBinding {
    try {
      WidgetsBinding.instance;
      return true;
    } catch (_) {
      return false;
    }
  }
}
