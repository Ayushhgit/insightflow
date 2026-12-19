# Installing InsightFlow

The dashboard shows the steps for your project with its key filled in, when you create the project and later under
**Settings → Site** or **Settings → App**. It also writes a prompt that lets a coding agent do the installation.

| You have | Use |
|---|---|
| A website | [the script tag](#script-tag) or [the npm package](#npm) |
| A React Native app, with or without Expo | [@insightflow/react-native](../sdks/react-native) |
| A Flutter app | [insightflow for Flutter](../sdks/flutter) |
| A native Android app | [insightflow-android](../sdks/android) |
| A native iOS app | [InsightFlow for Swift](../sdks/ios) |
| Electron, Tauri, Capacitor, Ionic, Cordova, or your own pages in a WebView | [the web tracker](#apps-built-with-web-technology) |
| Anything else that can send an HTTP request | [the protocol](app-protocol.md), with a [small client to copy](../examples/any-language/insightflow.mjs) |

The rest of this page is about the web tracker.

## Script tag

```html
<script async src="https://YOUR_INSIGHTFLOW_HOST/tracker.js" data-project-id="if_xxxxxxxxxxxxxxxxxxxxxxxx"></script>
```

`YOUR_INSIGHTFLOW_HOST` is the address of your InsightFlow deployment (the same origin as the dashboard, for example
`insightflow.<your-subdomain>.workers.dev`). The tracker and the replay recorder are served from there as static
files, and events go to `https://YOUR_INSIGHTFLOW_HOST/i`.

Optional attributes: `data-api-host` (defaults to the script's origin), `data-replay="false"`,
`data-require-consent="true"`, `data-respect-dnt="true"`, `data-debug="true"`.

Custom events and identity after load:

```js
InsightFlow.track("purchase_completed", { amount: 499, currency: "INR" });
InsightFlow.identify("user_123", { plan: "pro" });
```

Before the script has loaded, queue calls: `(window.insightflowq = window.insightflowq || []).push(["track", "signup_clicked"]);`

## npm

```bash
npm install @insightflow/tracker
```

```ts
import InsightFlow from "@insightflow/tracker";

InsightFlow.init({ projectId: "if_xxx", apiHost: "https://YOUR_INSIGHTFLOW_HOST" });
InsightFlow.track("signup_completed", { plan: "pro" });
InsightFlow.identify(user.id);
InsightFlow.captureError(error); // an error your code caught itself
InsightFlow.reset(); // on logout
```

The session recorder is loaded from your InsightFlow server when a visit is recorded. If your site's Content Security
Policy does not allow that, put it in your bundle with `import "@insightflow/tracker/recorder";`.

## Apps built with web technology

Electron, Tauri, Capacitor, Ionic and Cordova apps, and your own pages in a WebView, use the same package. Create a project
for an **app** in the dashboard, then start the tracker in the script of your window, with your app's id and version. In
Electron that is the renderer, not the main process.

```ts
import InsightFlow from "@insightflow/tracker";
import "@insightflow/tracker/recorder"; // in the bundle, because apps load nothing from other servers

InsightFlow.init({
  projectId: "if_xxx",
  apiHost: "https://YOUR_INSIGHTFLOW_HOST",
  app: { id: "com.example.shop", version: "2.4.1" },
});
```

Pages are then reported as the app's screens. A route in the hash (`#/cart`) becomes the screen `/cart`; a file on disk
becomes its name, never its folder. Error messages and stacks lose the folders of the user's computer too.

| `app` | |
|---|---|
| `id` | your app's id, for example `com.example.shop` |
| `version`, `build` | shown in reports, which can be filtered by version |
| `platform` | `windows`, `macos`, `linux`, `android` or `ios`; detected |
| `framework` | `electron`, `tauri`, `capacitor`, `cordova` or another name; detected |
| `startedAt` | when the app was started, in ms since 1970. The start time then counts from there, instead of from the moment the window begins to load. |

Pages that do not come from the web (`file://`, `app://`, `tauri://`, `capacitor://`) count as an app without the `app`
option, but then without id and version. With the script tag, use `data-app-id`, `data-app-version` and `data-app-build`.

**Content Security Policy.** Allow the connection: `connect-src 'self' https://YOUR_INSIGHTFLOW_HOST`. The script tag also
needs the address in `script-src`.

**Start time in Electron.** Only the main process knows when the app was started:

```js
// main process
new BrowserWindow({
  webPreferences: { preload, additionalArguments: [`--started-at=${process.getCreationTime() ?? ""}`] },
});
// preload script
const startedAt = Number(process.argv.find((a) => a.startsWith("--started-at="))?.split("=")[1]) || undefined;
contextBridge.exposeInMainWorld("appInfo", { startedAt });
// window
InsightFlow.init({ /* … */ app: { id: "com.example.shop", version: "2.4.1", startedAt: window.appInfo.startedAt } });
```

**Styles in recordings.** A page opened with `file://` in a plain WebView may not read its own linked stylesheets, so
recordings of it come out unstyled. Serve the files over `https://` instead (Android: `WebViewAssetLoader`), or put the styles
into the page. Electron, Tauri, Capacitor and Cordova are fine as they are.

**Phone models and system versions.** Since iOS 26, web views report a frozen iOS version (18.6 or 18.7), and no web view
names the iPhone model. With the device plugin in your app (`@capacitor/device`, or `cordova-plugin-device`) the tracker reads
the real version, the model and its maker from it; it never reads the device's name. Without it the dashboard shows
"iOS 18.6 or later".

[examples/web-app](../examples/web-app) is one small shop built for Electron and for Capacitor.

## Options (`init`)

| Option | Default | Notes |
|---|---|---|
| `projectId` | — | required |
| `apiHost` | script origin | |
| `app` | — | set it when the page is part of an app: [see above](#apps-built-with-web-technology) |
| `capturePageViews` / `captureClicks` / `captureScrolls` / `captureForms` / `captureErrors` / `capturePerformance` / `captureMouseMovement` | `true` | project settings can disable these remotely |
| `captureSessions` | `true` | session replay; also requires replay enabled in project settings; sampled per session |
| `maskAllInputs` | `true` | input values never leave the browser in replay |
| `maskAllText` | `false` | mask all page text in replay and click labels |
| `maskSelectors` / `blockSelectors` | `[]` | add `data-if-mask` / `data-if-block` (or classes `if-mask` / `if-block`) in markup for the same effect |
| `sampleRate` | `1` | fraction of visitors tracked |
| `respectDoNotTrack` | `false` | |
| `requireConsent` | `false` | nothing is stored or sent until `InsightFlow.setConsent(true)` |
| `excludeEvents` | `[]` | names or RegExps |
| `beforeSend(event)` | — | return a modified event, or `null` to drop it |
| `sessionTimeoutMinutes` | `30` | |

## Privacy guarantees

- Passwords, `autocomplete="cc-*"` fields, card/CVV/IBAN/SSN-named fields are **always** masked, even with
  `maskAllInputs: false`. Email and phone inputs are masked by default in replay.
- Click labels never read input values; emails and long digit runs in element text are replaced.
- Sensitive query parameters (`token`, `password`, `email`, `key`, `session`, …) are redacted from URLs.
- Blocked elements (`data-if-block`) are replaced by a placeholder in replay and their clicks are not recorded.

## What is sent, and when

While a visitor is active the tracker sends one request every 15 seconds at most, plus one beacon when the page is
hidden or closed. Each request carries the batched events and any pending replay data (compressed in the browser).
Project settings come back in the response and are cached for a day, so settings changed in the dashboard reach
visitors within a day, or immediately for visitors who are browsing. Events that cannot be sent (offline, rate
limited) are kept in `localStorage` and retried.

Uploads that carry events also carry the device details shown on each visit: screen and window size, pixel ratio,
colour depth, GPU, CPU cores, memory, touch, languages, timezone, colour scheme, connection type, visit number and,
in Chromium browsers, the device model and OS version. The GPU probe and client hints run when the page is idle.
The server adds the city, region, network and (unless the site turns it off) the IP address. If you keep IP
addresses, say so in your privacy policy.

Inside an app the request also says which app it is: id, version, platform and framework.

## SPA support

`history.pushState` / `replaceState` / `popstate` / `hashchange` produce pageviews automatically. Call
`InsightFlow.page()` only for custom routers that don't change the URL.

## Building the SDK

```bash
cd sdk && npm install && npm run build   # dist/: tracker.js and recorder.js for the script tag, the npm modules, types
npm test                                 # vitest unit tests
```
