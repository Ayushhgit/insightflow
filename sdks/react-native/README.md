# @insightflow/react-native

Analytics for React Native apps: who came, from where, on which device, for how long, and what they did, with tap
heatmaps and session replay. The data goes to your own [InsightFlow](https://github.com/Ayushhgit/insightflow) server.

- Works in every React Native app, with or without Expo, also in Expo Go. Plain JavaScript: nothing to link or rebuild.
- Android and iOS, the new and the old architecture, React Native 0.70 and later. In a browser (Expo web,
  react-native-web) it uses InsightFlow's web tracker.
- No permission prompts and no advertising ids. What people type is hidden before it leaves the device.

## Install

```bash
npm install @insightflow/react-native
```

Wrap your root component. In a plain React Native app that is `App.tsx`:

```tsx
import { InsightFlow } from "@insightflow/react-native";

function App() {
  // your app
}

export default InsightFlow.wrap(App, {
  projectId: "if_xxxxxxxxxxxxxxxxxxxxxxxx", // in the dashboard under Settings → App
  apiHost: "https://YOUR_INSIGHTFLOW_HOST",
});
```

With Expo Router it is the default export of `app/_layout.tsx`:

```tsx
function RootLayout() {
  return <Stack />;
}

export default InsightFlow.wrap(RootLayout, { projectId: "if_…", apiHost: "https://…" });
```

Open the app, and the visit is in the dashboard within 15 seconds. `debug: true` prints what the SDK does.

**Storage.** To recognize people when they come back, the SDK keeps a random id in the storage your app already has:
`@react-native-async-storage/async-storage`, `react-native-mmkv`, `expo-sqlite` or `expo-file-system`. If your app has none
of them, install AsyncStorage, or every launch looks like a new person. You can also pass your own `storage`, an object with
`getItem` and `setItem`.

**App version.** It is found on its own in Expo apps and where `react-native-device-info` is installed. Elsewhere, pass it:
`app: { id: "com.example.shop", version: "2.4.1", build: "241" }`.

## What is recorded

| | |
|---|---|
| Visits | When the app is opened, left and opened again. A visit ends after 30 minutes without the app. Only time with the app in front counts. |
| Start time | From the start of the app to the first screen people see. |
| Screens | From React Navigation (5 and later) and Expo Router, without any setup. |
| Taps | Where, and on what: the label and `testID` of the button or row. Repeated taps on one spot are reported as rage taps. |
| Errors | Uncaught JavaScript errors and promise rejections, also when they end the app. Crashes in native code are not seen. |
| Pictures | For heatmaps and replay. They are drawn from styles, texts and positions, not photographed, so they are small. Pictures from the web are shown; images and icon fonts inside your app appear as plain shapes. |
| Source | The link that opened the app, with its `utm_` parameters, and the Google Play campaign that led to the installation. |
| Device | Model, system version, screen, language, time zone, light or dark theme. With `expo-device`, `expo-battery`, `expo-network`, `react-native-device-info` or `@react-native-community/netinfo` in your app also memory, battery and connection type. |

Events wait on the device and are sent every 15 seconds and when the user leaves the app. Without a connection, up to 500
events wait for up to 3 days.

## API

```ts
InsightFlow.track("purchase_completed", { amount: 499, currency: "INR" });
InsightFlow.identify(user.id, { plan: "pro" }); // after sign-in
InsightFlow.reset();                             // after sign-out
InsightFlow.screen("Checkout");                  // with another navigator
InsightFlow.captureError(error, { order: 17 });  // an error you caught
InsightFlow.setConsent(true);
await InsightFlow.flush();                       // send now
InsightFlow.getVisitorId();                      // null while nothing is tracked
InsightFlow.getSessionId();
```

Every call returns at once, never throws, and can be made before the SDK is ready.

If you would rather not wrap with options, start first and wrap later: `InsightFlow.start({ … })`, then
`InsightFlow.wrap(App)`. Without `wrap`, events work, but taps, pictures and automatic screens don't.

### Screens

A screen is called by the name of its route: `Product`, or `/product/[id]` with Expo Router. Parameters are never sent. To
choose other names, or to leave a screen out, pass `screenName`:

```ts
screenName: (route) => (route.name === "Debug" ? null : route.path)
```

With another navigator, call `InsightFlow.screen("Cart")` when a screen opens. Name screens by what they are ("Product"),
not by what is in them ("Filter coffee"): the reports group by name.

## Privacy

Typed text is drawn as dots. Passwords, e-mail addresses, phone numbers and card fields always are, whatever the settings
say. Labels of taps lose e-mail addresses and numbers of 6 or more digits, and links everything but `utm_` parameters.

Wrap what else nobody should see:

```tsx
import { InsightFlowBlock, InsightFlowMask } from "@insightflow/react-native";

<InsightFlowMask>
  <Balance /> {/* texts become asterisks, and taps inside have no label */}
</InsightFlowMask>
<InsightFlowBlock>
  <Chat /> {/* a plain box; nothing inside is looked at */}
</InsightFlowBlock>
```

With `requireConsent: true`, or the setting of that name in the dashboard, nothing is stored or sent until you pass on the
user's answer. It is remembered; `setConsent(false)` stops tracking and deletes everything about the user from the device.

For the stores' privacy forms, as far as the SDK goes: it collects approximate location (from the IP address), a random
install id, app interactions, crash logs and device details, for analytics, linked to the user if you call `identify()`.
Nothing is shared with others or used for tracking across apps: it all goes to your server.

## Options

| option | default | |
|---|---|---|
| `projectId`, `apiHost` | | required |
| `app` | detected | `{ id, version, build }` |
| `captureScreens` | `true` | follow React Navigation and Expo Router |
| `captureClicks` | `true` | taps and rage taps |
| `captureErrors` | `true` | uncaught JavaScript errors |
| `capturePerformance` | `true` | how long the app takes to open |
| `captureSessions` | `true` | pictures, for heatmaps and replay |
| `maskAllInputs` | `true` | typed text as dots |
| `maskAllText` | `false` | all text as asterisks, and taps without labels |
| `sampleRate` | `1` | share of installs to track, 0 to 1 |
| `requireConsent` | `false` | store and send nothing before `setConsent(true)` |
| `sessionTimeoutMinutes` | `30` | a new visit starts after this long without the app |
| `screenName` | | your own names for screens |
| `beforeSend` | | look at every event; change it, or return `null` to drop it |
| `storage` | detected | where to keep the visitor id and unsent events |
| `debug` | `false` | print what the SDK does |

The project's settings in the dashboard apply as well. The stricter of the two wins.

## Good to know

- **Nothing arrives?** Set `debug: true`. Android blocks servers without https; for one on your own machine, add
  `android:usesCleartextTraffic="true"` while you develop, and use `http://10.0.2.2:PORT` from the emulator.
- Content that React doesn't draw (maps, web pages, video, camera) appears as a labelled placeholder in pictures.
- In Expo Go, app id and version come from your `app.json`.

The example app is in [examples/react-native](https://github.com/Ayushhgit/insightflow/tree/main/examples/react-native), the
protocol in [docs/app-protocol.md](https://github.com/Ayushhgit/insightflow/blob/main/docs/app-protocol.md).

MIT license.
