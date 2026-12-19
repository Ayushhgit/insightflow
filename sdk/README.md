# @insightflow/tracker

Tracker for websites, and for apps built with web technology (Electron, Tauri, Capacitor, Cordova), by
[InsightFlow](https://insightflow.psnlink.workers.dev): pageviews, engagement time, clicks, scroll depth, rage and dead
clicks, JavaScript errors, Web Vitals, heatmaps and session replay.

Most sites don't need this package: the one-line script tag from the InsightFlow dashboard does the same job.
Use the package when you'd rather bundle the tracker with your code, and in apps. React Native apps have a package of their
own, `@insightflow/react-native`.

## Install

```bash
npm install @insightflow/tracker
```

```ts
import InsightFlow from "@insightflow/tracker";

InsightFlow.init({
  projectId: "if_xxxxxxxxxxxxxxxxxxxxxxxx", // your site's public key, from the dashboard
  apiHost: "https://insightflow.psnlink.workers.dev",
});
```

Call `init` once, in the browser, as early as possible (for example in your app's root component or entry file).
It does nothing on the server, so importing the package in server-rendered code is safe. Route changes in
single-page apps are recorded automatically.

## Custom events and users

```ts
InsightFlow.track("purchase_completed", { amount: 499, currency: "INR" });
InsightFlow.identify(user.id, { plan: "pro" }); // after sign-in
InsightFlow.captureError(error);                 // an error your code caught itself
InsightFlow.reset();                             // on sign-out
```

## In an app

In the script of your window (in Electron the renderer, not the main process):

```ts
import InsightFlow from "@insightflow/tracker";
import "@insightflow/tracker/recorder"; // session replay, in your bundle instead of loaded from the server

InsightFlow.init({
  projectId: "if_…",
  apiHost: "https://insightflow.psnlink.workers.dev",
  app: { id: "com.example.shop", version: "2.4.1" },
});
```

Pages are then reported as the app's screens, with its version, and how long the app took to open. If your app has a Content
Security Policy, add the server to `connect-src`. Details are in the
[installation guide](https://github.com/Ayushhgit/insightflow/blob/main/docs/sdk-installation.md#apps-built-with-web-technology).

## Consent

```ts
InsightFlow.init({ projectId: "if_…", apiHost: "https://insightflow.psnlink.workers.dev", requireConsent: true });
// nothing is stored or sent until:
InsightFlow.setConsent(true);
```

## Options

| Option | Default | |
|---|---|---|
| `projectId` | (required) | public key from the dashboard |
| `apiHost` | (required with npm) | address of your InsightFlow server |
| `app` | | `{ id, version, build }` when the page is part of an app |
| `captureSessions` | `true` | session replay (also needs replay on in the site's settings) |
| `maskAllInputs` | `true` | typed values never leave the browser |
| `maskAllText` | `false` | hide all page text in replays and click labels |
| `maskSelectors` / `blockSelectors` | `[]` | or mark elements with `data-if-mask` / `data-if-block` |
| `requireConsent` | `false` | wait for `setConsent(true)` |
| `respectDoNotTrack` | `false` | |
| `sampleRate` | `1` | share of visitors tracked |
| `excludeEvents` | `[]` | names or RegExps |
| `beforeSend(event)` | | return a changed event, or `null` to drop it |
| `sessionTimeoutMinutes` | `30` | |

Passwords and payment fields are always masked, and sensitive URL parameters (`token`, `password`, `email`, …) are
removed before anything is sent.

MIT licensed.
