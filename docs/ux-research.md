# InsightFlow - UX Research (Phase 0)

Scope: how competitors structure their product UI, based only on public docs, demo descriptions and help
pages. We did **not** log into any product. Anything not documented publicly is marked **unverified**;
in particular, exact visual layouts are mostly unverified and inferred only from documentation text.
We describe patterns, not branding; InsightFlow's UI must be original.

---

## 1. Dashboard layout and navigation

| Competitor | Documented structure | Source |
|---|---|---|
| Clarity | Top-level verticals: Dashboard, Recordings, Heatmaps, Settings (plus Copilot / Chat). Recordings page is three-pane: session list (left), inline player, filters/segments | [recordings overview](https://learn.microsoft.com/en-us/clarity/session-recordings/recordings-overview), [FAQ](https://learn.microsoft.com/en-us/clarity/faq) |
| PostHog | Product-per-section (Web analytics, Product analytics, Session replay, Heatmaps, Surveys, Error tracking, Flags...) with dashboards of saved insights | [product analytics](https://posthog.com/docs/product-analytics), [web analytics](https://posthog.com/docs/web-analytics/dashboard) |
| Contentsquare | Product pillars (Experience Analytics, Product Analytics, Monitoring, VoC) with Sense AI chat across them | [platform](https://contentsquare.com/platform/) |
| FullStory | Replay, analytics (funnels/journeys/retention), dashboards; exact nav unverified | [pricing](https://www.fullstory.com/pricing/) |
| Mixpanel | Reports (Insights, Funnels, Flows, Retention) saved into Boards; Lexicon for data governance | [reports](https://docs.mixpanel.com/docs/reports) |
| Mouseflow | Replay, Heatmaps, Funnels, Forms, Friction, Feedback, Journeys modules | [platform](https://mouseflow.com/platform/) |

**Done well.** Clarity's three-pane recordings layout keeps list, player and filters visible together.
Mixpanel's report-then-board model separates exploration from curation.

**Opportunities.** PostHog's breadth means many sidebars and settings; Contentsquare splits by pillar, so
behavior and traffic live in different places. InsightFlow should keep **one left nav of ≤8 items**:
Overview, Sessions (replay), Heatmaps, Funnels, Retention, Events, Issues, Settings.

## 2. Project selection

- Clarity: unlimited projects; admin/member roles per project; 10 pending invites max
  ([FAQ](https://learn.microsoft.com/en-us/clarity/faq)).
- PostHog: allowances are shared across all projects in an organization ([pricing](https://posthog.com/pricing)).
- Contentsquare: project counts gated by plan (1 / 3 / up to 6 / unlimited) ([pricing](https://contentsquare.com/pricing/)).
- Switcher placement/UI: unverified for all.

**InsightFlow.** Org → Projects hierarchy; project switcher at top of sidebar with search and recent
projects; usage meter per project visible in the switcher.

## 3. Onboarding and script install

- Clarity: sign up, add project, install tag; tags reflect in 30 min-2 h; GTM/WordPress/Shopify integrations
  ([FAQ](https://learn.microsoft.com/en-us/clarity/faq)).
- PostHog: HTML snippet, npm package, or an AI wizard (`npx @posthog/wizard`) that detects framework and
  configures the install; CSP guidance included ([JS docs](https://posthog.com/docs/libraries/js)).
- Contentsquare: tag before `</body>` or via tag manager; self-hosting discouraged; verification via a tag
  debugger message such as "Browser excluded by cookie" ([web docs](https://docs.contentsquare.com/en/web/)).
- FullStory: copy snippet from Settings > Data Capture and Privacy, or GTM/Segment/Tealium
  ([dev docs](https://developer.fullstory.com/browser/getting-started/)).

**Opportunities.** Long "waiting for data" gaps (Clarity's 30 min-2 h) hurt first-run experience.
InsightFlow should provide: (1) copy-paste snippet + npm + framework tabs; (2) a **live "first event
received" checker** that turns green within seconds; (3) CSP header snippet generated for the user's
domain; (4) a masking preview step before going live.

## 4. Overview page

- PostHog web analytics: summary KPIs (visitors, views, sessions, session duration, bounce) each vs previous
  period; then paths, sources/channels/UTMs, world map, retention, active-hours heatmap, goals, LCP p75
  ([web analytics](https://posthog.com/docs/web-analytics/dashboard)).
- Clarity dashboard: users overview (live users, unique users, new vs returning), insights (rage/dead clicks,
  excessive scrolling, quick backs), JS errors, smart events, funnels, inactive pages, regions
  ([semantic metrics](https://learn.microsoft.com/en-us/clarity/insights/semantic-metrics)).

**Done well.** PostHog's period-over-period deltas; Clarity's insight cards that click through to filtered
recordings and heatmaps.

**InsightFlow.** KPI strip with deltas → traffic block (sources, pages, geo, devices) → "Top issues" card
(ranked frustration/error/perf issues) → funnels summary. Every number is clickable to the filtered
sessions list.

## 5. Session replay player

| Control | Clarity | PostHog | rrweb-player (OSS baseline) |
|---|---|---|---|
| Speeds | 0.25x, 0.5x, 1x, 1.5x, 2x, 4x, 8x, 12x | "Change playback speed" (values unverified) | default options 1, 2, 4, 8 |
| Skip inactivity | Yes (video settings) | Yes (... menu) | `skipInactive` (default false), threshold 10,000 ms |
| Seek | -10 s / +30 s buttons | alt for 1 ms steps | progress bar |
| Timeline markers | Insights (rage, dead, excessive scroll, quick back), actions, page visible/hidden, JS error, custom tags | Activity panel of all events, network waterfall, performance score | custom events via plugins |
| Next/prev recording, autoplay | Yes (autoplay next in 5 s) | `N` = next recording | n/a |
| Notes / comments | Notes at a timestamp (auto-favourites) | Comments (`C`), "Add as task" | n/a |
| Export | Share link | Screenshot (`S`), clips 5/10/15 s as GIF/MP4 (`X`) | n/a |
| Heatmap from replay | Click/area/scroll/attention for this recording | Recording-mode clickmap | n/a |

Sources: [Clarity inline player](https://learn.microsoft.com/en-us/clarity/session-recordings/inline-player),
[PostHog watching recordings](https://posthog.com/docs/session-replay/how-to-watch-recordings),
[rrweb guide](https://github.com/rrweb-io/rrweb/blob/master/guide.md). Mixpanel adds an Activity Feed with
events, console logs and network calls, and "View Replays" from any chart
([Mixpanel replay](https://docs.mixpanel.com/docs/session-replay)).

**Done well.** Clarity's "highlights" mode auto-cuts long sessions into key moments
([inline player](https://learn.microsoft.com/en-us/clarity/session-recordings/inline-player)). PostHog's
keyboard-first controls.

**Gaps.** Clarity disables speed control and heatmaps in highlights mode; heatmaps unavailable when a
recording is opened in a new tab or shared (same source). Third-party iframes and canvas not captured.

**InsightFlow player spec (MVP).**
- Speeds 0.5x/1x/2x/4x/8x; skip inactivity **on by default** with greyed inactive spans on the scrubber.
- Colour-coded markers on the scrubber: navigation, click, rage, dead, error, custom event.
- Right panel tabs: Events (clickable, jump to time), Page info (URL, device, geo, referrer), Errors.
- Shortcuts: space, ←/→ (5 s), `]`/`[` next/prev session, `S` skip toggle.
- "Copy link at current time".

## 6. Heatmap UX

- Clarity: zero state lists popular pages; enter URL or partial URL with path operators; toggle exact-match
  URL parameters; click-map variants (all, dead, rage, error, first, last); compare heatmaps; device tabs
  ([heatmaps overview](https://learn.microsoft.com/en-us/clarity/heatmaps/heatmaps-overview)).
- PostHog: aggregation by count or unique users; viewport-accuracy tolerance slider; colour palette; fixed
  element handling; click an area to see events and linked recordings; wildcard URL grouping
  ([heatmaps](https://posthog.com/docs/toolbar/heatmaps)).
- Mixpanel: click maps, coordinate heatmaps, scrollmaps with average fold, "Goal mode" overlay weighting
  elements by a conversion event; documented inaccuracy with modals/dropdowns/fixed elements
  ([heatmaps](https://docs.mixpanel.com/docs/session-replay/heatmaps)).

**InsightFlow.** Page picker with popular pages + wildcard grouping; device tabs (desktop/tablet/mobile);
mode toggle (element clicks / raw clicks / scroll); click a hotspot → element stats panel (clicks, CTR,
rage %, dead %) + sessions. Capture a DOM snapshot per page/device rather than relying on live iframe
(avoids PostHog's CSP `frame-ancestors` failure mode documented in the same source).

## 7. Funnel builder

- Clarity: no-code funnels on the dashboard ([semantic metrics](https://learn.microsoft.com/en-us/clarity/insights/semantic-metrics)).
- Mixpanel / PostHog: funnels are a core report type with breakdowns; Mixpanel adds "View Replays" on a
  step ([Mixpanel replay](https://docs.mixpanel.com/docs/session-replay)).
- Step-level UI details (drag reorder, conversion window picker): unverified.

**InsightFlow.** Steps = pageview (URL pattern) or event (+ property filters); conversion window
(default 1 day); ordered vs any-order toggle; per-step drop-off with "watch dropped sessions" link and
median time-to-convert.

## 8. Retention grid

- PostHog web analytics includes a cohort retention view ([web analytics](https://posthog.com/docs/web-analytics/dashboard)).
- Mixpanel retention + frequency retention ([reports](https://docs.mixpanel.com/docs/reports)).
- Grid visuals: unverified.

**InsightFlow.** Classic triangle: rows = cohort period (day/week), columns = period N, cell shade by %;
start event / return event selectors; default "any pageview".

## 9. Event explorer

- Mixpanel Lexicon manages events/properties, tags, hiding ([reports](https://docs.mixpanel.com/docs/reports)).
- Autocapture naming: PostHog names events by element and text (e.g. `clicked span with text "Delete"`)
  ([autocapture](https://posthog.com/docs/product-analytics/autocapture)); Mixpanel prefixes `$mp_`
  ([autocapture](https://docs.mixpanel.com/docs/tracking-methods/autocapture)).

**InsightFlow.** Live event stream (last N events, auto-refresh) + event catalogue with volume sparkline,
first/last seen, property list, rename/hide. Prevents "mystery event" sprawl.

## 10. Filters, date picker, segments

- Clarity: filters + saved segments shared across recordings, heatmaps and dashboard; Visited-URL filter
  carries into heatmaps ([heatmaps overview](https://learn.microsoft.com/en-us/clarity/heatmaps/heatmaps-overview)).
- PostHog: "Add filter" next to date range; browser, path, device, country, UTM
  ([web analytics](https://posthog.com/docs/web-analytics/dashboard)).
- Mixpanel: natural-language date ranges via AI ([reports](https://docs.mixpanel.com/docs/reports)).

**InsightFlow.** Global filter bar (date + compare + segment + ad-hoc filters) persisted in URL and carried
across all views; presets (Today, 7d, 30d, 90d, custom); timezone shown explicitly.

## 11. Dashboards

PostHog dashboards with alerts ([product analytics](https://posthog.com/docs/product-analytics)); Mixpanel
Boards inherit sharing permissions ([reports](https://docs.mixpanel.com/docs/reports)); FullStory dashboards
require paid upgrade ([pricing](https://www.fullstory.com/pricing/)).

**InsightFlow MVP.** Fixed overview + "pin to dashboard" for funnels/charts; full drag-and-drop later.

## 12. Export and sharing

- Clarity: share recordings via link/email with guest-link expiry ([FAQ](https://learn.microsoft.com/en-us/clarity/faq)).
- PostHog: private or public recording links; clips; collections ([watching recordings](https://posthog.com/docs/session-replay/how-to-watch-recordings)).
- Mouseflow: heatmap export on Premium+ ([pricing](https://mouseflow.com/pricing/)).
- CSV export of tables: unverified for most.

**InsightFlow MVP.** CSV export on every table; share link to a replay at timestamp; PNG export of heatmap.

## 13. Settings, team, billing

- Clarity: admin vs member roles; masking settings by admins only; masking changes take up to 1 h and are
  not retroactive ([masking](https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-masking)).
- Mixpanel: session definition configured in Project Settings > Overview > Session Settings
  ([sessions](https://docs.mixpanel.com/docs/features/sessions)).
- PostHog: usage-based billing, shared org allowances ([pricing](https://posthog.com/pricing)).

**InsightFlow.** Settings sections: General (domain, timezone), Install, Privacy (masking mode + selector
rules + preview), Signals (rage/dead thresholds), Sessions (timeout), Team (Owner/Admin/Member/Viewer),
Billing (usage meter, limits, alerts at 80/100%), Data retention.

## 14. UX principles for InsightFlow (derived)

1. Every aggregate links to the sessions behind it (pattern shared by Clarity, Mixpanel, PostHog).
2. One global filter bar, persisted across views.
3. Show *why* a signal fired (threshold + evidence) - nobody else does this transparently.
4. Fast first value: live install check in seconds.
5. Privacy visible: masking preview before the first recording.
