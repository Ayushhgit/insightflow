# InsightFlow - Technical Research (Phase 0)

Publicly documented approaches only. Numbers quoted are from the cited source at research time
(2026-12-08). **unverified** = not confirmed in a public source. No competitor code is copied; where we
describe open-source code (posthog-js, rrweb) it is to understand the approach, and InsightFlow will write
its own implementation.

---

## 1. Snippet loading (async stub + command queue)

All vendors use the same pattern: a tiny inline script defines a global function/array that **queues
calls** made before the real library has downloaded, then injects an `async` script tag; when the library
loads it drains the queue.

| Vendor | Global | Notes | Source |
|---|---|---|---|
| PostHog | `window.posthog` stub | Stub methods (`capture`, `identify`, `reset`, ...) queue until `array.js` loads async from an `-assets` host | [JS docs](https://posthog.com/docs/libraries/js) |
| Contentsquare | `window._uxa` array with `push()` | "instructions queued before the library loads run once it does", `mt.async = true`; self-hosting discouraged | [web docs](https://docs.contentsquare.com/en/web/) |
| Clarity | `window.clarity(...)` | Calls: `consent`, `identify`, `set`, `event`, `upgrade` | [client API](https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-api) |
| FullStory | `FS(...)` | Snippet 2.1 injects `fs.js` with `data-fs-namespace`; npm `@fullstory/browser` | [dev docs](https://developer.fullstory.com/browser/getting-started/) |

PostHog also documents CSP needs: `script-src`/`connect-src` for its hosts and `worker-src blob: data:`
(replay compression worker) ([JS docs](https://posthog.com/docs/libraries/js)).

## 2. Anonymous IDs and persistence

- **PostHog:** default persistence = localStorage + a shared cookie, enabling identity across subdomains
  ([JS docs](https://posthog.com/docs/libraries/js)). Anonymous until `identify`; `person_profiles` default
  `identified_only`. Window ID stored in **sessionStorage** (`ph_<name>_window_id`) with a
  "primary window exists" flag to detect duplicated tabs
  ([sessionid.ts](https://github.com/PostHog/posthog-js/blob/main/packages/browser/src/sessionid.ts)).
- **Mixpanel:** super properties in a first-party cookie, 365-day default expiry (`cookie_expiration`);
  `persistence: 'localStorage'` breaks cross-subdomain tracking; `.reset()` clears cookie/localStorage on
  logout ([JS SDK](https://docs.mixpanel.com/docs/tracking-methods/sdks/javascript)). IP used for geo then
  discarded ([default props](https://docs.mixpanel.com/docs/data-structure/property-reference/default-properties)).
- **Clarity:** glossary defines ANID (anonymous ID), CLID, MUID; under consent-required regions without
  consent, collection is limited ([glossary](https://learn.microsoft.com/en-us/clarity/setup-and-installation/glossary-of-terms),
  [FAQ](https://learn.microsoft.com/en-us/clarity/faq)). Cookie names/lifetimes: unverified.
- **Contentsquare:** `_cs_ex` exclusion cookie documented; other cookie names unverified
  ([web docs](https://docs.contentsquare.com/en/web/)).

## 3. Session definition

| Vendor | Inactivity timeout | Max length / other | Source |
|---|---|---|---|
| Clarity | 30 min ("A session ends if the user is inactive for 30 minutes") | Returning to same tab later = new session; mobile: resume if back within 30 min | [glossary](https://learn.microsoft.com/en-us/clarity/setup-and-installation/glossary-of-terms), [recordings](https://learn.microsoft.com/en-us/clarity/session-recordings/recordings-overview), [FAQ](https://learn.microsoft.com/en-us/clarity/faq) |
| PostHog | 30 min default, configurable 1 min-10 h (`session_idle_timeout_seconds`) | 24 h hard cap; UUIDv7 session IDs; activity persisted at most every 5 s | [sessions](https://posthog.com/docs/data/sessions), [sessionid.ts](https://github.com/PostHog/posthog-js/blob/main/packages/browser/src/sessionid.ts) |
| Mixpanel | 30 min default (timeout model) | 24 h cap; reset at midnight project timezone; alternative event-based or property-based models; computed at query time | [sessions](https://docs.mixpanel.com/docs/features/sessions) |
| Contentsquare | 30 min | - | [pricing FAQ](https://contentsquare.com/pricing/) |
| FullStory, Mouseflow | unverified | - | - |

Note: PostHog computes sessions **client-side** (ID on every event); Mixpanel computes them **at query
time** from event timestamps. Clarity does not document a midnight cut-off (unverified).

## 4. Batching and transport

- **web-vitals** library recommends queuing metrics and flushing with `navigator.sendBeacon()` on
  `visibilitychange` → hidden, preferring it over `beforeunload`/`unload`
  ([web-vitals](https://github.com/GoogleChrome/web-vitals)).
- **PostHog heatmaps:** buffer points per URL, flush every 5,000 ms (`DEFAULT_FLUSH_INTERVAL`), only while
  the document is visible, cap 1,000 buffered points, also flush on `beforeunload`; sent as a single
  `$$heatmap` event ([heatmaps.ts](https://github.com/PostHog/posthog-js/blob/main/packages/browser/src/heatmaps.ts)).
- **rrweb mouse moves:** sampled at most every 20 ms and emitted in batches at most every 500 ms with
  negative time offsets to correct timestamps ([observer.md](https://github.com/rrweb-io/rrweb/blob/master/docs/observer.md)).
- General SDK request batching parameters for PostHog/Mixpanel: unverified in this research.

## 5. Session recording model (rrweb)

rrweb records a **full snapshot** (serialized DOM tree with node IDs) followed by **incremental snapshots**
(diffs). Replay rebuilds the DOM in a sandboxed iframe and applies diffs; no page JS runs during replay, so
DOM mutations, not JS, are recorded ([observer.md](https://github.com/rrweb-io/rrweb/blob/master/docs/observer.md)).

**EventType** ([types](https://github.com/rrweb-io/rrweb/blob/master/packages/types/src/index.ts)):
`0 DomContentLoaded, 1 Load, 2 FullSnapshot, 3 IncrementalSnapshot, 4 Meta, 5 Custom, 6 Plugin, 7 Asset, 8 Annotation`.

**IncrementalSource:** `0 Mutation, 1 MouseMove, 2 MouseInteraction, 3 Scroll, 4 ViewportResize, 5 Input,
6 TouchMove, 7 MediaInteraction, 8 StyleSheetRule, 9 CanvasMutation, 10 Font, 11 Log, 12 Drag,
13 StyleDeclaration, 14 Selection, 15 AdoptedStyleSheet, 16 CustomElement`.

**MouseInteractions:** `0 MouseUp, 1 MouseDown, 2 Click, 3 ContextMenu, 4 DblClick, 5 Focus, 6 Blur,
7 TouchStart, 8 TouchMove_Departed, 9 TouchEnd, 10 TouchCancel`.

Mutation handling: MutationObserver batches are de-duplicated; new node serialization deferred; only the
final value of repeated attribute changes in one callback is kept (observer.md). Inputs captured via
input/change events plus hooked property setters for programmatic changes.

**Record options defaults** ([guide](https://github.com/rrweb-io/rrweb/blob/master/guide.md)):
`blockClass 'rr-block'`, `ignoreClass 'rr-ignore'`, `maskTextClass 'rr-mask'`, `maskAllInputs false`,
`maskInputOptions { password: true }`, `recordCanvas false`, `collectFonts false`; `checkoutEveryNth` /
`checkoutEveryNms` (periodic full snapshots) have no default.
**Replayer defaults:** `speed 1`, `skipInactive false`, `inactivePeriodThreshold 10000` ms, `mouseTail true`;
rrweb-player `speedOption [1,2,4,8]`.

Implication: rrweb's out-of-box defaults are **less strict** than commercial defaults; InsightFlow must
override them (mask all inputs + text).

## 6. Privacy masking defaults

| Vendor | Inputs | Page text | Images | Mechanisms | Source |
|---|---|---|---|---|---|
| Clarity | Masked in **all** modes (incl. dropdowns) | Default **Balanced**: numbers + emails masked; Strict = all; Relaxed = none | unverified (masked-image example shown, mode not stated) | `data-clarity-mask="true"`, `data-clarity-unmask="true"`, CSS selector rules in settings; masked content never uploaded; changes take ≤1 h, not retroactive | [masking](https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-masking), [API](https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-api) |
| PostHog web | Masked by default (`maskAllInputs`) | **Not** masked by default (`maskTextSelector: "*"` to mask) | Not masked by default (unverified detail) | `ph-no-capture` class blocks element (placeholder box) | [replay privacy](https://posthog.com/docs/session-replay/privacy) |
| PostHog React Native | Masked | Masked | Masked | Password always masked | same |
| Mixpanel | Masked by default; password/email/phone always masked | **Masked** by default (`record_mask_all_text: true`) | Blocked by default | `mp-mask`, `mp-block`, selector options | [replay privacy](https://docs.mixpanel.com/docs/session-replay/session-replay-privacy-controls) |
| FullStory | Form Privacy masks input/textarea/select/contenteditable (accounts since Nov 2021) | Private by Default = masked versions of all elements (enabled at setup/support) | Web images not masked; use `fs-exclude` | `fs-exclude`, `fs-mask`, `fs-unmask`, consent variants | [Private by Default](https://help.fullstory.com/hc/en-us/articles/360044349073) |
| Contentsquare | unverified | CSS-selector masking | unverified | selectors + data attributes | [web docs](https://docs.contentsquare.com/en/web/) |

Key principle shared by Clarity and FullStory: **mask on the client**, so masked content never leaves the
browser. Clarity notes it does not mask content inside stylesheets/style tags (masking page).

## 7. Frustration signal definitions

| Signal | Vendor | Published definition |
|---|---|---|
| Rage click | **PostHog** | ≥3 clicks, each within **30 px** (Manhattan distance) and **1,000 ms** of the previous; configurable `threshold_px`, `timeout_ms`, `click_count`; label-induced synthetic clicks within 50 ms ignored ([autocapture](https://posthog.com/docs/product-analytics/autocapture), [posthog-js](https://github.com/PostHog/posthog-js)) |
| Rage click | **Mixpanel** | 4 clicks within 1 s, each within 30 px ([autocapture](https://docs.mixpanel.com/docs/tracking-methods/autocapture)) |
| Rage click | **Mouseflow** | 5 clicks on the same element in < 1 s ([blog](https://mouseflow.com/blog/rescue-lost-conversions-with-mouseflow/)) |
| Rage click | Clarity / FullStory | Qualitative only ("multiple times in a clustered area in rapid succession"); no thresholds ([Clarity](https://learn.microsoft.com/en-us/clarity/insights/semantic-metrics), [FullStory](https://help.fullstory.com/hc/en-us/articles/360020624154)) |
| Dead click | **Mixpanel** | Click on interactive element with no visible response within **0.5 s** (configurable) ([autocapture](https://docs.mixpanel.com/docs/tracking-methods/autocapture)) |
| Dead click | PostHog | Click not followed by a page change; opt-in `capture_dead_clicks`; exclude with `.ph-no-deadclick` (timeout unverified) ([autocapture](https://posthog.com/docs/product-analytics/autocapture)) |
| Dead click | Clarity | No feedback "in a reasonable amount of time": no visual change, no navigation ([semantic metrics](https://learn.microsoft.com/en-us/clarity/insights/semantic-metrics)) |
| Dead click | FullStory | "nothing on the page changes within a few seconds" ([help](https://help.fullstory.com/hc/en-us/articles/360020624154)) |
| Error click | Clarity / FullStory / Mouseflow | JS (or console) error occurring right after a click/tap (sources above) |
| Excessive scroll, quick back | Clarity | Scroll above expected average; return to previous page faster than page dwell threshold |
| Thrashed cursor | FullStory | Erratic or circular mouse movement (desktop) |

## 8. Heatmap coordinate normalization

Two documented approaches:

1. **Element-relative (selector-anchored).** Clarity: click maps use "elements-based user clicks instead of
   the absolute mouse position", precise across viewport sizes, responsive layouts and page states
   ([heatmaps overview](https://learn.microsoft.com/en-us/clarity/heatmaps/heatmaps-overview)). Mixpanel
   "Click Maps" and PostHog "Clickmap" attach counts to elements
   ([Mixpanel](https://docs.mixpanel.com/docs/session-replay/heatmaps), [PostHog](https://posthog.com/docs/toolbar/heatmaps)).
2. **Page-relative pixels.** posthog-js records `x = clientX + scrollX`, `y = clientY + scrollY`, except for
   targets inside `fixed`/`sticky` ancestors where no scroll offset is added and `target_fixed = true`; types
   `click`, `rageclick`, `deadclick`, `mousemove` (mousemove recorded after 500 ms of rest)
   ([heatmaps.ts](https://github.com/PostHog/posthog-js/blob/main/packages/browser/src/heatmaps.ts)). The UI
   then uses a "viewport accuracy" tolerance to merge similar widths ([PostHog](https://posthog.com/docs/toolbar/heatmaps)).
   Mixpanel warns coordinate heatmaps are inaccurate with modals, dropdowns, fixed elements, cookie banners
   ([Mixpanel](https://docs.mixpanel.com/docs/session-replay/heatmaps)).

**InsightFlow approach:** store both — a stable element selector + offset within element as a ratio
(`rx = (clientX - rect.left)/rect.width`, `ry` likewise) **and** page-relative x/y + viewport width bucket +
`fixed` flag. Render element-anchored by default; fall back to page coordinates when the selector no longer
matches.

## 9. ClickHouse event storage (PostHog reference)

PostHog's open-source schema ([sql.py](https://github.com/PostHog/posthog/blob/master/posthog/models/event/sql.py)):

- Engine `ReplacingMergeTree` with version `_timestamp`, sharded.
- `PARTITION BY toYYYYMM(timestamp)`
- `ORDER BY (team_id, toDate(timestamp), event, cityHash64(distinct_id), cityHash64(uuid))`
- `SAMPLE BY cityHash64(distinct_id)`
- Columns: `uuid`, `event`, `properties` (JSON string, ZSTD(3)), `timestamp DateTime64(6,'UTC')`,
  `team_id`, `distinct_id`, `elements_chain`, `created_at`, `person_id`, `person_properties`, group columns.
- **Materialized columns** extracted from `properties` (`$session_id`, `$window_id`, groups) via
  `JSONExtractRaw`, with `minmax` skip indexes.
- Ingestion: Kafka engine table → materialized view → Distributed `writable_events` (sharded by
  `sipHash64(distinct_id)`) → `sharded_events`; reads via Distributed `events`.
- Events are immutable; persons live in PostgreSQL and are replicated to the warehouse
  ([how PostHog works](https://posthog.com/docs/how-posthog-works/clickhouse)).

**ClickHouse MergeTree guidance** ([MergeTree](https://clickhouse.com/docs/engines/table-engines/mergetree-family/mergetree)):
sparse primary index over granules of 8,192 rows; ORDER BY drives query speed, partitioning is for data
management; monthly partitions typical, "never use too granular partitioning"; put tenant ID first in
ORDER BY instead of partitioning by tenant; TTL (`TTL ts + INTERVAL N DAY [DELETE | TO VOLUME ...]`) is
applied during background merges, at most one DELETE rule; skip indexes `minmax`, `set`, `bloom_filter`.

## 10. Funnels and retention in ClickHouse

([parametric functions](https://clickhouse.com/docs/sql-reference/aggregate-functions/parametric-functions))

```sql
-- Funnel: deepest step reached per user within a 1-day window (seconds for DateTime)
SELECT level, count() AS users FROM (
  SELECT distinct_id,
         windowFunnel(86400, 'strict_increase')(ts,
             event = 'pageview' AND url LIKE '%/pricing%',
             event = 'signup_started',
             event = 'signup_completed') AS level
  FROM events WHERE project_id = {p} AND ts BETWEEN {from} AND {to}
  GROUP BY distinct_id)
GROUP BY level ORDER BY level;
```
Modes: `strict_deduplication`, `strict_order`, `strict_increase`, `strict_once`, `allow_reentry`.

```sql
-- Retention: retention(c1, c2, ...) returns UInt8 array; ci = 1 only if c1 AND ci
SELECT sum(r[1]) d0, sum(r[2]) d1, sum(r[3]) d7 FROM (
  SELECT distinct_id,
         retention(toDate(ts) = {d}, toDate(ts) = {d} + 1, toDate(ts) = {d} + 7) AS r
  FROM events WHERE project_id = {p} GROUP BY distinct_id);
```
`sequenceMatch` / `sequenceCount` support regex-like patterns with time gaps `(?t<=3600)` for paths.

## 11. Web vitals

`web-vitals` (~3 KB brotli; attribution build ~1.5 KB more): `onCLS`, `onINP`, `onLCP`, `onFCP`, `onTTFB`;
metric fields `name, value, rating, delta, id, entries, navigationType`. Thresholds good/needs-improvement:
**LCP 2500/4000 ms, INP 200/500 ms, CLS 0.1/0.25**. Core Web Vitals = CLS, INP, LCP (FID not listed).
`reportAllChanges` not recommended in production ([web-vitals](https://github.com/GoogleChrome/web-vitals)).
PostHog reports LCP as p75 of first pageview per session ([web analytics](https://posthog.com/docs/web-analytics/dashboard)).

## 12. Data retention reference points

| Vendor | Replay | Events / analytics | Source |
|---|---|---|---|
| Clarity | 30 days; favourites + ~1%/≥10 per day sample up to 9 months | - | [recordings](https://learn.microsoft.com/en-us/clarity/session-recordings/recordings-overview) |
| PostHog | unverified per plan | 1 y free, 2 y paid, up to 7 y Enterprise | [pricing](https://posthog.com/pricing) |
| Mixpanel | 30 days (7-360 d Enterprise add-on) | 2 years default | [pricing](https://mixpanel.com/pricing/) |
| Contentsquare | 1-3 months (up to 24) | 1-13 months | [pricing](https://contentsquare.com/pricing/) |
| FullStory | - | 12 months (free) | [pricing](https://www.fullstory.com/pricing/) |
| Mouseflow | 1-12 months by plan | - | [pricing](https://mouseflow.com/pricing/) |

---

## Implications for InsightFlow

1. **Snippet:** `<script>` stub defining `window.insightflow = function(){(q=q||[]).push(arguments)}` +
   async loader; also an npm package. Document CSP entries (`script-src`, `connect-src`, `worker-src blob:`).
2. **IDs:** anonymous UUIDv7 `anon_id` in first-party cookie (365 d, root domain) with localStorage
   fallback; `session_id` UUIDv7 client-side; `tab_id` in sessionStorage. Cookieless mode (in-memory IDs,
   per-pageview sessions) when consent is absent, matching Clarity's behaviour.
3. **Sessions:** 30 min inactivity (configurable 1 min-10 h), 24 h hard cap, new session on UTM/referrer
   campaign change (InsightFlow decision, not a verified competitor rule).
4. **Transport:** batch events, flush every 5 s or 50 events; `sendBeacon`/`fetch keepalive` on
   `visibilitychange=hidden`; gzip replay chunks in a Web Worker; separate endpoints for events and replay.
5. **Replay:** use rrweb (license: confirm before adoption) as a dependency or own recorder following the same snapshot + mutation model;
   override defaults: `maskAllInputs: true`, mask all text by default, block `<img>`/`<video>` optional;
   full snapshot checkout every 5 min to make seeking cheap.
6. **Privacy defaults (strictest common denominator):** inputs always masked (passwords/emails/phones
   never unmaskable), text masked by default with per-project mode (Strict default / Balanced / Relaxed) and
   `data-if-mask` / `data-if-unmask` / `data-if-block` attributes; masking applied **in the browser**.
7. **Signals (published in our docs, tunable per project):** rage = 3 clicks within 1 s, consecutive clicks
   ≤30 px apart (PostHog rule, the most permissive documented); dead = click on interactive element with no
   DOM mutation, navigation or network request within 1 s (stricter than Mixpanel's 0.5 s to cut false
   positives; tune with data); error click = uncaught error within 1 s after click.
8. **Heatmaps:** store selector + element-relative ratios + page coords + viewport bucket + fixed flag;
   render element-anchored by default.
9. **Storage:** ClickHouse `MergeTree` (or `ReplacingMergeTree` for dedupe by `uuid`),
   `PARTITION BY toYYYYMM(ts)`, `ORDER BY (project_id, toDate(ts), event, cityHash64(anon_id))`,
   materialize hot properties (`session_id`, `url_path`, `country`, `device_type`), `TTL ts + INTERVAL
   retention_days DAY`. Replay blobs in object storage, with a `session_replays` metadata table in ClickHouse.
10. **Analytics queries:** funnels via `windowFunnel(window, 'strict_increase')`, retention via `retention()`,
    paths via `groupArray` + `sequenceMatch`.
11. **Web vitals:** bundle `web-vitals` (license: confirm before adoption) and report LCP/INP/CLS with ratings; aggregate p75.
12. **Retention plan:** replay 30 d free / 90 d paid; events 1 y free / 2 y paid (competitive with
    Clarity/Mixpanel/PostHog).
