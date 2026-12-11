# Installing the InsightFlow tracker

Find your project key under **Settings → Project → Tracking** (the dashboard also shows the ready-made snippet and a
live "installation detected" check).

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

## SPA support

`history.pushState` / `replaceState` / `popstate` / `hashchange` produce pageviews automatically. Call
`InsightFlow.page()` only for custom routers that don't change the URL.

## Building the SDK

```bash
cd sdk && npm install && npm run build   # dist/tracker.js, dist/recorder.js, dist/index.mjs, dist/index.cjs, types
npm test                                 # vitest unit tests
```
