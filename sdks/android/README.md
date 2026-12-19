# InsightFlow for Android

Who uses your app, on which device, for how long, what they tap and where it fails, with tap heatmaps and session replay.
Works in every app for Android 5 (API 21) and later: Java or Kotlin, Views or Jetpack Compose. It is one small library
without dependencies, and your own InsightFlow server hosts it.

## Install

**1.** In `settings.gradle.kts`, add your InsightFlow server to the repositories:

```kotlin
dependencyResolutionManagement {
    repositories {
        google()
        mavenCentral()
        maven("https://insights.example.com/maven") { content { includeGroup("io.github.ayushhgit") } }
    }
}
```

**2.** In `app/build.gradle.kts`, add the library:

```kotlin
dependencies {
    implementation("io.github.ayushhgit:insightflow-android:0.1.0")
}
```

**3.** In `AndroidManifest.xml`, inside `<application>`, say where to send what is recorded. Both values are in the dashboard
under **Settings → App**:

```xml
<meta-data android:name="dev.insightflow.PROJECT_ID" android:value="if_your_key" />
<meta-data android:name="dev.insightflow.API_HOST" android:value="https://insights.example.com" />
```

That is all. Start the app, and you see the visit in the dashboard within 15 seconds.

In Groovy build files, the repository is `maven { url 'https://insights.example.com/maven'; content { includeGroup
'io.github.ayushhgit' } }` and the library `implementation 'io.github.ayushhgit:insightflow-android:0.1.0'`.

### Or start it in code

Leave out step 3 and start the SDK in your `Application` class:

```kotlin
class ShopApp : Application() {
    override fun onCreate() {
        super.onCreate()
        InsightFlow.start(this, "if_your_key", "https://insights.example.com")
    }
}
```

```java
public class ShopApp extends Application {
  @Override
  public void onCreate() {
    super.onCreate();
    InsightFlow.start(this, "if_your_key", "https://insights.example.com");
  }
}
```

Options are the fourth argument: `InsightFlowOptions().requireConsent(true).maskAllText(true)`, in Java with `new`.

## What is recorded

| | |
|---|---|
| Visits | When the app is opened, left and opened again. A visit ends after 30 minutes without the app. Only time with the app in front counts. |
| Start time | From the start of the process to the first frame the user sees. |
| Screens | Named after the activity (`CheckoutActivity` is "Checkout"), or after the fragment that fills it. |
| Taps | Where, and on what: the label and the id of the button, row or Compose control, also in dialogs and sheets. Repeated taps on one spot are reported as rage taps. |
| Errors | Uncaught exceptions, written to the device before the app dies and sent at the next start. That includes a crash in the app's first moments. |
| Pictures | For heatmaps and replay: a small picture after each new screen and tap, and once a second while something moves. None while nothing changes. |
| Source | The link that opened the app, with its `utm_` parameters, the app or web page it came from, and the store it was installed from. |
| Device | Model, Android version, screen, language, time zone, memory, network type, battery level and the like. No permission is needed, and there is no advertising id. |

Everything is stored on the device first and sent every 15 seconds and when the user leaves the app. Without a connection,
up to 500 events wait for up to 3 days.

## API

All of it is in `dev.insightflow.InsightFlow`, can be called from any thread and at any time, and never throws.

```kotlin
InsightFlow.track("checkout_started", mapOf("items" to 1, "total" to 180, "currency" to "INR"))
InsightFlow.identify("user-42", mapOf("plan" to "pro"))     // when somebody signs in
InsightFlow.reset()                                          // when they sign out
InsightFlow.screen("Product", mapOf("category" to "coffee")) // names a screen yourself
InsightFlow.captureError(error, mapOf("order" to 17))        // an error you caught
InsightFlow.flush()                                          // send now
```

Name screens by what they are ("Product"), not by what is in them ("Filter coffee"): the reports group by name.

### Navigation component and Compose

An app with one activity and Compose screens tells the SDK about its `NavController`, once:

```kotlin
val navController = rememberNavController()
InsightFlow.trackNavigation(navController)
```

Screens are then named after the routes (`user/{id}` is "user/[id]") or, in a navigation graph with fragments, after the ids
(`productFragment` is "Product"). Without the Navigation component, call `InsightFlow.screen(name)` in a
`LaunchedEffect(name)`.

## Privacy

Pictures are covered on the device, before they are compressed, stored or sent:

- Text fields that have content, and passwords always.
- Web views, maps, video and camera previews.
- Everything you mask or block. A **masked** view is a solid block in pictures, and taps in it have no label. A **blocked** view
  is the same, and nothing inside it is ever looked at.
- Windows that Android protects from screenshots (`FLAG_SECURE`) are not captured at all.

| | mask | block |
|---|---|---|
| Layout | `android:tag="if-mask"` | `android:tag="if-block"` |
| Code | `InsightFlow.mask(view)` | `InsightFlow.block(view)` |
| Compose | `Modifier.testTag("if-mask")` | `Modifier.testTag("if-block")` |

In Compose the tag only has to begin like that: `if-mask-balance` works too. If an element has the modifier
`clearAndSetSemantics`, put the tag in front of that: what comes after it or is inside the element can't be found.

What is typed is never read. Labels of taps lose e-mail addresses and numbers of 6 or more digits. Links lose everything but
`utm_` parameters.

### Consent

With `requireConsent(true)`, or the setting of that name in the dashboard, nothing about the user is stored or sent until you
pass on their answer, not even a crash. What your app reports meanwhile waits in memory. The answer is remembered.

```kotlin
InsightFlow.setConsent(true)
InsightFlow.setConsent(false) // stops, and deletes everything about the user from the device
```

### Google Play: Data safety

For the SDK alone, with your own server. Add what the rest of your app does.

| question | answer |
|---|---|
| Does your app collect or share data? | Yes, it collects. It shares nothing: the data goes to your server. |
| Is it encrypted in transit? | Yes, if your server's address begins with `https`. |
| Can users ask for deletion? | Yes, if you offer it: the dashboard deletes everything about a person. |
| Location | Approximate location, from the IP address. |
| Personal info | User IDs, if you call `identify()`, and whatever else you send as properties. |
| App activity | App interactions. |
| App info and performance | Crash logs, diagnostics. |
| Device or other IDs | Yes: a random number made for this install. |
| Purpose | Analytics. |
| Required or optional | Optional if you ask with `setConsent()`, otherwise required. |

## Options

What the dashboard's project settings switch off stays off, whatever the app says.

| `InsightFlowOptions()` | in the manifest | default | |
|---|---|---|---|
| `captureScreens` | `dev.insightflow.CAPTURE_SCREENS` | on | name screens automatically |
| `captureClicks` | `dev.insightflow.CAPTURE_CLICKS` | on | taps |
| `captureErrors` | `dev.insightflow.CAPTURE_ERRORS` | on | uncaught exceptions |
| `capturePerformance` | `dev.insightflow.CAPTURE_PERFORMANCE` | on | start time |
| `captureSessions` | `dev.insightflow.CAPTURE_SESSIONS` | on | pictures |
| `maskAllInputs` | `dev.insightflow.MASK_ALL_INPUTS` | on | cover text fields that have content |
| `maskAllText` | `dev.insightflow.MASK_ALL_TEXT` | off | cover all text, and report taps without labels |
| `maskWebViews` | `dev.insightflow.MASK_WEB_VIEWS` | on | cover web views |
| `requireConsent` | `dev.insightflow.REQUIRE_CONSENT` | off | wait for `setConsent(true)` |
| `sampleRate` | `dev.insightflow.SAMPLE_RATE` | 1 | share of installs to track, 0 to 1 |
| `debug` | `dev.insightflow.DEBUG` | off | write to logcat, under the tag `InsightFlow` |
| `allProcesses` | | off | also track activities in other processes of the app; start the SDK in `Application.onCreate` for that |

## Good to know

- **Nothing arrives?** Set `dev.insightflow.DEBUG` to `true` and look at logcat. Android blocks servers without https; for one on
  your own machine, add `android:usesCleartextTraffic="true"` while you develop. Gradle does the same: there, add
  `isAllowInsecureProtocol = true` next to `content`.
- Taps in popups that are not dialogs, such as the list of a `Spinner`, are not reported.
- Before Android 8, pictures are drawn by the app's own thread instead of the graphics chip, so there are fewer of them, and
  none while something moves.
- An activity that is reused for a new link has to call `setIntent()` in `onNewIntent()`, or the link goes unnoticed.

## In this folder

| | |
|---|---|
| `insightflow-android` | the library |
| `consumer` | a minimal app in Java that gets the published library from a server |
| `device-tests` | tests that need a real Android: what pictures show, what a finger hits, what becomes of screens |

The example app is in [examples/android](../../examples/android), the protocol in
[docs/app-protocol.md](../../docs/app-protocol.md). To try and to publish the library:

```bash
./gradlew :insightflow-android:testDebugUnitTest
./gradlew :insightflow-android:publishReleasePublicationToServerRepository   # writes app/public/maven
```

CI publishes as well and compares the result with `app/public/maven`, so that servers never host an older library than the
sources. After a change to the library, commit the folder from the artifact `library` of that run: there the same sources
always give the same files, on another machine they may not.
