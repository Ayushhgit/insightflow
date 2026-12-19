# InsightFlow for iPhone, iPad and Mac

Who uses your app, on which device, for how long, what they tap and where it fails, with tap heatmaps and session replay.
Works in every app for iOS 13 and later, also on iPad and with Mac Catalyst: Swift or Objective-C, UIKit or SwiftUI. It is one
small library without dependencies, and it talks to your own InsightFlow server only.

## Install

### Swift Package Manager

In Xcode, choose **File → Add Package Dependencies…**, paste this address and pick the branch `main`:

```
https://github.com/Ayushhgit/insightflow
```

In a `Package.swift`:

```swift
dependencies: [
    .package(url: "https://github.com/Ayushhgit/insightflow", branch: "main"),
],
targets: [
    .target(name: "Shop", dependencies: [.product(name: "InsightFlow", package: "insightflow")]),
]
```

### CocoaPods

```ruby
pod 'InsightFlow', :git => 'https://github.com/Ayushhgit/insightflow.git', :branch => 'main'
```

Xcode 27 builds for iOS 15 and later only. If it complains about the deployment target of your pods, raise it in the Podfile:

```ruby
post_install do |installer|
  installer.pods_project.targets.each do |target|
    target.build_configurations.each { |config| config.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '15.0' }
  end
end
```

### Start it

Start the SDK as early as possible. The key and the address are in the dashboard under **Settings → App**.

SwiftUI:

```swift
import InsightFlow
import SwiftUI

@main
struct ShopApp: App {
    init() {
        InsightFlow.start(projectId: "if_your_key", apiHost: "https://insights.example.com")
    }

    var body: some Scene {
        WindowGroup {
            HomeView().insightFlowScreen("Home")
        }
    }
}
```

UIKit, with or without scenes:

```swift
import InsightFlow
import UIKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(
        _ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        InsightFlow.start(projectId: "if_your_key", apiHost: "https://insights.example.com")
        return true
    }
}
```

Objective-C:

```objc
@import InsightFlow;

- (BOOL)application:(UIApplication *)application didFinishLaunchingWithOptions:(NSDictionary *)launchOptions {
    [InsightFlow startWithProjectId:@"if_your_key" apiHost:@"https://insights.example.com"];
    return YES;
}
```

Or put both values into `Info.plist`, as `InsightFlowProjectID` and `InsightFlowAPIHost`, and call `InsightFlow.start()`.

That is all. Open the app, and you see the visit in the dashboard within 15 seconds.

## What is recorded

| | |
|---|---|
| Visits | When the app is opened, left and opened again. A visit ends after 30 minutes without the app. Only time with the app in front counts. |
| Start time | From the start of the process to the first frame people see. Launches that iOS prepared ahead of time are left out. |
| Screens | UIKit: every view controller that fills the window, named after its class (`OrderHistoryViewController` is "Order history"). SwiftUI: every view with `.insightFlowScreen`. |
| Taps | Where, and on what: the label and the `accessibilityIdentifier` of the button, row or view. Repeated taps on one spot are reported as rage taps. |
| Errors | Uncaught exceptions and crashes, Swift runtime errors included, from the moment the SDK was started. Written to the device while the app dies and sent at the next start. |
| Pictures | For heatmaps and replay: a small picture after each new screen and tap, and once a second while something moves. None while nothing changes. |
| Source | The link that opened the app, with its `utm_` parameters, and whether the app came from the App Store, TestFlight or Xcode. |
| Device | Model, iOS version, screen, language, time zone, memory, network type, battery level and the like. Nothing asks for a permission, and there is no advertising id. |

Everything is stored on the device first and sent every 15 seconds and when people leave the app. Without a connection, up to
500 events wait for up to 3 days.

## API

Every call works from any thread and at any time, also before `start`, and never throws or blocks.

```swift
InsightFlow.track("checkout_started", ["items": 1, "total": 180, "currency": "INR"])
InsightFlow.identify("user-42", ["plan": "pro"])     // when somebody signs in
InsightFlow.reset()                                  // when they sign out
InsightFlow.screen("Product", ["category": "coffee"]) // names a screen yourself
InsightFlow.captureError(error, ["order": 17])       // an error you caught
InsightFlow.flush()                                  // send now
```

```objc
[InsightFlow track:@"checkout_started" properties:@{@"items": @1, @"total": @180, @"currency": @"INR"}];
[InsightFlow identify:@"user-42" traits:@{@"plan": @"pro"}];
```

Name screens by what they are ("Product"), not by what is in them ("Filter coffee"): the reports group by name.

### SwiftUI

SwiftUI has no view controllers with names, so say where a screen begins. Put the modifier on its outermost view, also inside
sheets and tabs:

```swift
ProductView(product: product).insightFlowScreen("Product")
```

A plain `UIHostingController(rootView: ProductView())` in a UIKit app is named after the view, "Product".

## Privacy

Pictures are covered on the device, before they are compressed, stored or sent:

- Text fields that have content, and fields for passwords, card numbers, e-mail addresses and the like in any case.
- Web views and everything that another process draws, such as the photo picker.
- Everything you mask or block. A **masked** view is a solid block in pictures, and taps in it have no label. A **blocked**
  view is the same, and nothing inside it is ever looked at.

| | mask | block |
|---|---|---|
| UIKit | `view.insightFlowMasked = true` | `view.insightFlowBlocked = true` |
| SwiftUI | `BalanceView().insightFlowMask()` | `BalanceView().insightFlowBlock()` |

What is typed is never read, and the keyboard is never in a picture. Labels of taps lose e-mail addresses and numbers of 6 or
more digits. Links lose everything but `utm_` parameters.

### Consent

With the option `requireConsent`, or the setting of that name in the dashboard, nothing is stored or sent until you pass on the
answer. It is remembered.

```swift
InsightFlow.setConsent(true)
InsightFlow.setConsent(false) // stops, and deletes everything about the person from the device
```

### App Store privacy details

For the SDK alone, with your own server. Add what the rest of your app does.

| question | answer |
|---|---|
| Do you or your partners collect data from this app? | Yes |
| Identifiers | Device ID (a random number made for this install), and User ID if you call `identify()` |
| Usage Data | Product Interaction |
| Diagnostics | Crash Data, Performance Data, Other Diagnostic Data |
| Location | Coarse Location, from the IP address |
| What is it used for? | Analytics |
| Is it linked to the user's identity? | Yes |
| Is it used for tracking? | No, so there is nothing to ask with App Tracking Transparency |

The privacy manifest in the package says the same; Xcode adds it to the privacy report of your app.

## Options

```swift
let options = InsightFlowOptions()
options.requireConsent = true
InsightFlow.start(projectId: "if_your_key", apiHost: "https://insights.example.com", options: options)
```

What the dashboard's project settings switch off stays off, whatever the app says.

| option | default | |
|---|---|---|
| `captureScreens` | on | name screens after view controllers |
| `captureClicks` | on | taps |
| `captureSessions` | on | pictures |
| `captureErrors` | on | uncaught exceptions and crashes |
| `capturePerformance` | on | start time |
| `maskAllInputs` | on | cover text fields that have content |
| `maskAllText` | off | cover all text, and report taps without labels |
| `requireConsent` | off | wait for `setConsent(true)` |
| `sampleRate` | 1 | share of installs to track, 0 to 1 |
| `debug` | off | say in the console what the SDK does |

## Good to know

- **Nothing arrives?** Set `debug` to `true` and look at the console. iOS blocks servers without https; for one on your own
  machine, set `NSAllowsLocalNetworking` under `NSAppTransportSecurity` in `Info.plist` while you develop.
- SwiftUI draws its buttons and texts without views, so their taps are named after the text under the finger, and an
  `accessibilityIdentifier` set in SwiftUI is not used. Should a new version of iOS draw differently, those taps lose their
  label until the SDK is updated.
- The link that starts an app with scenes is always seen. A link that reaches an app without scenes, or one that is
  running already, is seen when your scene or app delegate has the method iOS calls for it: `scene(_:openURLContexts:)`,
  `scene(_:continue:)`, `application(_:open:options:)` or `application(_:continue:restorationHandler:)`. In a SwiftUI app
  that is always so.
- Crash reports name functions when the app still has its symbols. Otherwise they have addresses and the build's UUID, which
  `atos` and the dSYM turn into lines.
- A Mac app without Catalyst gets visits, time, custom events and errors. Name its screens with `InsightFlow.screen()` or
  `.insightFlowScreen`; taps and pictures are not recorded there.
- App extensions and tvOS, watchOS and visionOS are not supported.

## In this folder

`Sources/InsightFlow` is the library and `Sources/CInsightFlow` the part that runs inside a crashing process, where Swift is not
allowed. The example app is in [examples/ios](../../examples/ios), the protocol in
[docs/app-protocol.md](../../docs/app-protocol.md).

```bash
swift test                                     # from the root of the repository, on a Mac
cd examples/ios && xcodegen && open CornerShop.xcodeproj
```
