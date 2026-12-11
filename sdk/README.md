# @insightflow/tracker

Browser tracker for [InsightFlow](https://insightflow.psnlink.workers.dev): pageviews, engagement time, clicks,
scroll depth, rage and dead clicks, JavaScript errors, Web Vitals, heatmaps and session replay.

Most sites don't need this package: the one-line script tag from the InsightFlow dashboard does the same job.
Use the package when you'd rather bundle the tracker with your app.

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
InsightFlow.reset();                             // on sign-out
```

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
