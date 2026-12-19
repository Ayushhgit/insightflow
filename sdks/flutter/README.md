# InsightFlow for Flutter

Analytics for any Flutter app: who came, from where, on which device, for how long, and what they did, with heatmaps and
session replay. The data goes to your own [InsightFlow](https://github.com/Ayushhgit/insightflow) server.

- One line of setup, any router, any state management.
- Android, iOS, web, macOS, Windows and Linux. Dart only, no native code of its own.
- No permission prompts and no advertising ids. Typed text is covered before a picture leaves the device.
- It never throws into your app, and does nothing before the first frame is on the screen.

## Install

In `pubspec.yaml`:

```yaml
dependencies:
  insightflow:
    git:
      url: https://github.com/Ayushhgit/insightflow.git
      path: sdks/flutter
```

Then run `flutter pub get`. Once published on pub.dev, `insightflow: ^0.1.0` will do instead.

Flutter 3.24 (August 2024) or newer.

In `lib/main.dart`, replace `runApp` with `InsightFlow.runApp`:

```dart
import 'package:insightflow/insightflow.dart';

void main() => InsightFlow.runApp(
  const MyApp(),
  projectId: 'if_xxxxxxxxxxxxxxxxxxxxxxxx', // the project's key: Settings → App in the dashboard
  apiHost: 'https://YOUR_INSIGHTFLOW_HOST',
);
```

Then add the observer to your navigator, so that every screen is counted:

```dart
MaterialApp(
  navigatorObservers: [InsightFlow.observer],
  home: const HomeScreen(),
);
```

Open the app, and the visit is in the dashboard within 15 seconds. Set `options: const InsightFlowOptions(debug: true)`
to see in the console what the SDK does.

**Android:** `flutter create` allows network access in debug builds only. If your app does not use the network yet, add
this to `android/app/src/main/AndroidManifest.xml`, above `<application>`:

```xml
<uses-permission android:name="android.permission.INTERNET"/>
```

**macOS:** the app needs the entitlement `com.apple.security.network.client`.

### If you call `runApp` yourself

```dart
void main() {
  InsightFlow.start(projectId: 'if_…', apiHost: 'https://…');
  runApp(const InsightFlowApp(child: MyApp()));
}
```

`InsightFlow.runApp` does the same, and also catches asynchronous errors in a zone. If you create the binding first
(`WidgetsFlutterBinding.ensureInitialized()`), it leaves the zone alone; errors still arrive through Flutter's own handlers.

## Routers

| router | where the observer goes |
|---|---|
| `MaterialApp`, `CupertinoApp`, `WidgetsApp` | `navigatorObservers: [InsightFlow.observer]` |
| go_router | `GoRouter(observers: [InsightFlow.observer], routes: …)` |
| auto_route | `router.config(navigatorObservers: () => [InsightFlow.observer])` |
| a `Navigator` of your own, `CupertinoTabView` | `observers:` or `navigatorObservers: [InsightFlow.observer]` |

```dart
final router = GoRouter(
  observers: [InsightFlow.observer],
  routes: [
    GoRoute(path: '/', name: 'Home', builder: (_, __) => const HomeScreen()),
    GoRoute(path: '/orders/:id', name: 'Order', builder: (_, state) => OrderScreen(state.pathParameters['id']!)),
  ],
);
```

Write `InsightFlow.observer` every time you need one: each use makes a new observer, because Flutter does not let
navigators share them. Older versions of go_router do not tell the outer observer about the routes inside a `ShellRoute` or
`StatefulShellBranch`; add `observers: [InsightFlow.observer]` there, too. With newer versions this does no harm.

**Names.** A screen is called by the name of its route. A route without a name is called by its widget, so
`MaterialPageRoute(builder: (_) => const ProductScreen())` is the screen "Product". Ids in names become `[id]`, and route
arguments are never sent. Dialogs, sheets and menus are not screens.

**Tabs and other changes without a route:** say what is showing.

```dart
InsightFlow.screen('Search');
```

Apps built with `--obfuscate` have no readable widget names, and neither do minified web builds. Name your routes there.

## API

```dart
InsightFlow.screen('Checkout', {'step': 2});
InsightFlow.track('purchase_completed', {'amount': 499, 'currency': 'INR'});
InsightFlow.identify('user-42', {'plan': 'pro'}); // after sign-in, with your own id
InsightFlow.reset();                              // after sign-out
InsightFlow.captureError(error, stackTrace: stack, props: {'order': 7});
InsightFlow.setConsent(true);
await InsightFlow.flush();                        // send now instead of within 15 seconds
InsightFlow.visitorId;                            // null while nothing is tracked
InsightFlow.sessionId;
```

Every call returns at once and is safe at any time. Calls made before the SDK is ready are queued.

| option | default | |
|---|---|---|
| `captureClicks` | `true` | taps and rage taps |
| `captureErrors` | `true` | uncaught errors |
| `capturePerformance` | `true` | how long the app takes to start |
| `captureSessions` | `true` | pictures, for heatmaps and replay |
| `maskAllInputs` | `true` | cover every text field that has content |
| `maskAllText` | `false` | cover all text, and send taps without labels |
| `sampleRate` | `1` | share of installs to track |
| `replaySampleRate` | `1` | share of sessions to take pictures of |
| `requireConsent` | `false` | store and send nothing before `setConsent(true)` |
| `excludeEvents` | `[]` | names to drop, as `String` or `RegExp` |
| `beforeSend` | | look at every event; change it, or return `null` to drop it |
| `sessionTimeoutMinutes` | `30` | a new session starts after this time without activity |
| `debug` | `false` | print what the SDK does |

The project's settings in the dashboard apply as well. The stricter of the two wins.

Under `flutter test` the SDK does nothing, so your tests need no changes.

## What is recorded

| | |
|---|---|
| Visits | start, return from the background, time in the foreground, the link that opened the app (without its tokens) |
| Start time | from the start of the process to the first frame on the screen. Where the system does not tell when the process started, from `InsightFlow.start`. Left out when the app was started in the background |
| Screens | name, and time spent on each |
| Taps | position and control, such as `Button "Add to cart"`, also in dialogs and menus. The control is known by its `Key('…')` if it has one, otherwise by its semantics identifier, label, tooltip or text. Three quick taps on one spot count as a rage tap |
| Errors | message, place and stack of uncaught errors. Handlers you set yourself keep working. An error in the app's first moments is saved at once, so that the next launch reports it if the app ends before it could be sent |
| Device | model, system version, screen, language, time zone, memory, processor, light or dark, text size |
| App | id, version, build number, installer |
| Pictures | the screen at up to 480 pixels wide, when it changes and at most twice a second, and where it was touched |

City and network come from the connection, on the server. Events wait on the device while it is offline, up to 500 of them
and 3 days.

## Privacy

**In pictures,** solid blocks cover text fields with content, password fields always, and whatever you mark. The blocks are
painted before the picture is encoded, so what is under them is never stored or sent.

```dart
// A solid block in pictures. Taps inside are counted, without the label of what was tapped.
InsightFlowMask(child: Text('Account ${account.number}')),

// The same, and the position of a tap is left out too. For PIN pads and the like.
InsightFlowBlock(child: PinPad()),
```

Text that a `CustomPainter` draws is not found by `maskAllText`; mask such a widget yourself. Android's `FLAG_SECURE` cannot be
seen from Dart: put `InsightFlowBlock` around screens that set it.

**Consent.** With `requireConsent: true`, nothing is stored or sent until `setConsent(true)`, errors included. What you
call in the meantime is remembered and sent then. If consent took longer than a minute, the visit begins with it.
`setConsent(false)` stops tracking and deletes what is on the device. The choice is remembered.

You can also require consent in the dashboard. The app hears of that from the server, and sends nothing about the person
before it has. While it cannot reach the server, it keeps events on the device, and deletes them unsent if the answer is
that consent is needed. To rule that out too, set the option in the app.

**Store questions.** What the SDK collects, if you use all of it:

| App Store | Google Play | |
|---|---|---|
| Usage data: product interaction | App activity: app interactions | always |
| Diagnostics: crash, performance and other diagnostic data | App info and performance: crash logs, diagnostics | with `captureErrors`, `capturePerformance` |
| Identifiers: user ID | Personal info: user IDs | if you call `identify` |
| Identifiers: device ID | Device or other IDs | a random id of the install, made by the SDK |
| Location: coarse location | Location: approximate location | the city, worked out from the IP address |

Purpose: analytics. Linked to the person: only if you call `identify`. Used for tracking across other companies' apps: no. Shared
with third parties: no, it goes to your own server. Encrypted in transit: yes, if `apiHost` begins with `https`. Add whatever
you send in `track` and `identify` yourself.

## Good to know

- Maps, web views, videos and other platform views are blank in pictures: their content never passes through Flutter.
- A switch between tabs that each have a navigator is noticed after a tap. If your code switches them, call
  `InsightFlow.screen()`.
- On the web and on desktops, time stops while the window does not have the focus.
- Buttons pressed with a screen reader or the keyboard are not counted as taps: the screen is not touched. What they open is.
- A Flutter app goes on after an uncaught error, so no error is reported as fatal. Crashes in native code, of the engine or
  a plugin, are not seen.
- Pictures are kept out of the way of animations: nothing is captured while a page slides in.
- Use the SDK with hot reload and hot restart as usual. A hot restart looks like a new start of the app.

## Example

[Corner Shop](https://github.com/Ayushhgit/insightflow/tree/main/examples/flutter) is a small shop with this SDK. The same app runs
on a real Android emulator and iPhone simulator for every change of this package.
