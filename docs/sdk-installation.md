# Installing the InsightFlow tracker

Find your project key under **Settings → Project → Tracking** (the dashboard also shows the ready-made snippet and a
live "installation detected" check).

## Script tag

```html
<script async src="https://YOUR_API_HOST/tracker.js" data-project-id="if_xxxxxxxxxxxxxxxxxxxxxxxx"></script>
```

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

InsightFlow.init({ projectId: "if_xxx", apiHost: "https://YOUR_API_HOST" });
InsightFlow.track("signup_completed", { plan: "pro" });
InsightFlow.identify(user.id);
InsightFlow.reset(); // on logout
```

## Options (`init`)

| Option | Default | Notes |
|---|---|---|
| `projectId` | — | required |
| `apiHost` | script origin | |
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

## SPA support

`history.pushState` / `replaceState` / `popstate` / `hashchange` produce pageviews automatically. Call
`InsightFlow.page()` only for custom routers that don't change the URL.

## Building the SDK

```bash
cd sdk && npm install && npm run build   # dist/tracker.js, dist/recorder.js, dist/index.mjs, dist/index.cjs, types
npm test                                 # vitest unit tests
```
