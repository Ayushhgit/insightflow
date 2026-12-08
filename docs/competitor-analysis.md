# InsightFlow - Competitor Analysis (Phase 0)

Research date: 2026-12-08. Sources are public product pages, public docs, pricing pages and public repos only.
Every factual claim carries a source link. Anything not confirmed in a public source fetched during this
research is marked **unverified**. Pricing changes often; re-check before quoting it externally.

Legend for capability lists: **Yes** = documented; **Partial** = documented but limited; **No** = documented as
absent; **unverified** = not confirmed in a public source during this research.

---

## 1. Microsoft Clarity

**Positioning.** Free behavior-analytics tool (session recordings, heatmaps, "ML insights"). "Clarity is 100%
free - forever", with no traffic limits and unlimited projects
([FAQ](https://learn.microsoft.com/en-us/clarity/faq)).

**Core capabilities**

| Area | Status | Notes / source |
|---|---|---|
| Users, sessions, pageviews | Yes | Users overview: live users (active in last minute), unique users, new vs returning ([semantic metrics](https://learn.microsoft.com/en-us/clarity/insights/semantic-metrics)) |
| Session definition | Yes | "A session ends if the user is inactive for 30 minutes" ([glossary](https://learn.microsoft.com/en-us/clarity/setup-and-installation/glossary-of-terms)); returning to the same tab later starts a new session ([recordings overview](https://learn.microsoft.com/en-us/clarity/session-recordings/recordings-overview)) |
| Referrer / sources | Partial | Referrer, entry and exit URLs shown per session ([inline player](https://learn.microsoft.com/en-us/clarity/session-recordings/inline-player)); channel/UTM reporting unverified |
| Geo | Yes | Countries/Regions, States, Cities ([semantic metrics](https://learn.microsoft.com/en-us/clarity/insights/semantic-metrics)) |
| Device / browser / OS | Yes | Per-session screen resolution, browser, OS with version; filtering on resolution and OS version not supported ([inline player](https://learn.microsoft.com/en-us/clarity/session-recordings/inline-player)) |
| Landing / exit pages | Yes | Entry and exit URLs on session cards ([recordings overview](https://learn.microsoft.com/en-us/clarity/session-recordings/recordings-overview)) |
| Engagement time | unverified | Not defined in the glossary |
| Scroll depth | Yes | Scroll maps with "average fold" ([heatmaps overview](https://learn.microsoft.com/en-us/clarity/heatmaps/heatmaps-overview)) |
| Heatmaps | Yes | Click, scroll, area, conversion, attention maps; click maps are "elements-based ... instead of the absolute mouse position"; click-map variants: all, dead, rage, error, first, last clicks ([heatmaps overview](https://learn.microsoft.com/en-us/clarity/heatmaps/heatmaps-overview)); limit 100,000 page views per heatmap ([FAQ](https://learn.microsoft.com/en-us/clarity/faq)) |
| Session replay | Yes | DOM reconstruction, not video; speeds 0.25x-12x, skip inactivity, autoplay, notes on timeline, highlights mode ([inline player](https://learn.microsoft.com/en-us/clarity/session-recordings/inline-player)); up to 100,000 recordings/project/day then sampling ([client API](https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-api)) |
| Rage / dead clicks | Yes | Qualitative definitions only, no published thresholds ([semantic metrics](https://learn.microsoft.com/en-us/clarity/insights/semantic-metrics)) |
| Other frustration signals | Yes | Excessive scrolling, quick backs (same source) |
| JS errors | Yes | JS errors list + "click errors" (JS error after a click auto-tags session) (same source) |
| Form analytics | unverified | Only "Input" events in the replay timeline are documented |
| Funnels | Yes | No-code funnels ([semantic metrics](https://learn.microsoft.com/en-us/clarity/insights/semantic-metrics)) |
| Retention / cohorts | unverified | |
| Journeys / paths | unverified | |
| Custom events / properties | Yes | `clarity("event", name)`, `clarity("set", key, value)`, `clarity("identify", ...)`, plus no-code "smart events" ([client API](https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-api)) |
| Segmentation | Yes | Filters and saved segments ([recordings overview](https://learn.microsoft.com/en-us/clarity/session-recordings/recordings-overview)) |
| Dashboards | Partial | Fixed dashboard of widgets; user-built dashboards unverified |
| Goals | Partial | Smart events + funnels act as goals; no separate "goals" object verified |
| Performance / CWV | Yes | Per page visit: load time, LCP, INP, CLS, performance score ([inline player](https://learn.microsoft.com/en-us/clarity/session-recordings/inline-player)) |
| Feedback / surveys | unverified | |
| AI insights | Yes | Copilot session summaries, grouped summaries, heatmap insights, chat ([FAQ](https://learn.microsoft.com/en-us/clarity/faq)) |
| Data retention | Yes | Recordings 30 days; favorites and a ~1% / 10-per-day sample kept up to 9 months ([recordings overview](https://learn.microsoft.com/en-us/clarity/session-recordings/recordings-overview)) |

**SDK / install.** Single script tag (or GTM / platform integrations) defining a `window.clarity` function
queue; JS API calls listed above; HTML attributes `data-clarity-mask` / `data-clarity-unmask`
([client API](https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-api)). Mobile SDKs exist
(React Native, iOS, Flutter mentioned in [FAQ](https://learn.microsoft.com/en-us/clarity/faq)).

**Privacy.** Three masking modes, default **Balanced** (numbers and emails masked); input boxes and dropdowns
masked in *all* modes ([masking](https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-masking)).

**Pricing.** Free, no paid tier ([FAQ](https://learn.microsoft.com/en-us/clarity/faq)).

**Strengths.** Zero cost and no traffic caps; element-based click maps robust to responsive layouts; rich
frustration taxonomy (rage, dead, error clicks, excessive scroll, quick back); privacy-safe default; fast
"highlights" replay mode; CWV per pageview inside replay.

**Weaknesses.** Short replay retention (30 days); sampling above 100k sessions/day; no published signal
thresholds (black-box); limited product analytics (retention/paths unverified); no self-host or raw data
ownership verified; under-18 sites not allowed ([client API](https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-api)).

---

## 2. PostHog

**Positioning.** All-in-one, open-source product platform: product analytics, web analytics, session replay,
feature flags, experiments, surveys, error tracking, usage-based pricing with no per-seat charge
([pricing](https://posthog.com/pricing), [repo](https://github.com/PostHog/posthog)).

| Area | Status | Notes / source |
|---|---|---|
| Visitors, views, sessions, duration, bounce | Yes | Web analytics summary tiles; bounce = "session where the user only had one pageview, no autocaptures, and spent less than 10 seconds on the page" (configurable) ([web analytics](https://posthog.com/docs/web-analytics/dashboard)) |
| Session definition | Yes | 30 min inactivity (configurable `session_idle_timeout_seconds`), 24 h max ([sessions](https://posthog.com/docs/data/sessions)); SDK clamps idle timeout to 1 min-10 h, IDs are UUIDv7 ([sessionid.ts](https://github.com/PostHog/posthog-js/blob/main/packages/browser/src/sessionid.ts)) |
| Sources / UTMs / channels | Yes | Referrers, channel types, UTMs, session attribution explorer ([web analytics](https://posthog.com/docs/web-analytics/dashboard)) |
| Geo | Yes | Countries, regions, cities, timezones, languages (same) |
| Device / browser / OS | Partial | Available as filters; dedicated tile not described on that page (same) |
| Entry / exit pages, scroll depth | Yes | Entry and end paths, per-path scroll depth, outbound clicks (same) |
| Click/pageview autocapture | Yes | `$pageview`, `$pageleave`, clicks on interactive elements, form submits; form values not captured ([autocapture](https://posthog.com/docs/product-analytics/autocapture)) |
| Heatmaps | Yes | Heatmap (clicks, mouse moves, rage, dead), scrollmap, clickmap; heatmap data free to ingest ([heatmaps](https://posthog.com/docs/toolbar/heatmaps)) |
| Session replay | Yes | Web + mobile SDKs, console logs and network on by default, recording rules (sampling, URL, flag gating), collections ([replay](https://posthog.com/docs/session-replay)); skip inactivity, comments, clips GIF/MP4, keyboard shortcuts ([watching recordings](https://posthog.com/docs/session-replay/how-to-watch-recordings)) |
| Rage clicks | Yes | 3 clicks, each within 30 px and 1 s of previous ([autocapture](https://posthog.com/docs/product-analytics/autocapture)); constants `DEFAULT_THRESHOLD_PX=30`, `DEFAULT_TIMEOUT_MS=1000`, `DEFAULT_CLICK_COUNT=3` ([posthog-js source](https://github.com/PostHog/posthog-js)) |
| Dead clicks | Yes | Clicks not followed by a page change; opt-in `capture_dead_clicks` (autocapture doc) |
| JS errors | Yes | Error tracking product, 100k exceptions free ([pricing](https://posthog.com/pricing)) |
| Form analytics | Partial | Form submit/change events only; no dedicated form report verified |
| Funnels, paths, stickiness, lifecycle, trends | Yes | ([product analytics](https://posthog.com/docs/product-analytics)) |
| Retention | Yes | Cohort retention tile in web analytics ([web analytics](https://posthog.com/docs/web-analytics/dashboard)) |
| Custom events / properties | Yes | `capture`, `identify`, `data-ph-capture-attribute-*` ([autocapture](https://posthog.com/docs/product-analytics/autocapture)) |
| Dashboards, alerts | Yes | ([product analytics](https://posthog.com/docs/product-analytics)) |
| Goals | Yes | Conversion goals in web analytics |
| Web vitals | Yes | LCP p75 tile; LCP/CLS/FCP captured ([web analytics](https://posthog.com/docs/web-analytics/dashboard), [autocapture](https://posthog.com/docs/product-analytics/autocapture)) |
| Surveys | Yes | 1,500 responses free ([pricing](https://posthog.com/pricing)) |
| AI | Yes | PostHog AI finds/summarizes replays; MCP access ([replay](https://posthog.com/docs/session-replay)) |
| Feature flags / experiments | Yes | ([pricing](https://posthog.com/pricing)) |

**SDK / install.** Inline snippet creates a `window.posthog` stub that queues calls until `array.js` loads
asynchronously; npm `posthog-js`; default persistence is localStorage + cookie (cross-subdomain)
([JS docs](https://posthog.com/docs/libraries/js)).

**Privacy.** Web replay masks inputs by default; general text not masked by default; `ph-no-capture` blocks
elements; React Native masks all text, inputs and images by default
([replay privacy](https://posthog.com/docs/session-replay/privacy)).

**Pricing.** Monthly free tier: 1M analytics events, 5,000 recordings, 1M flag requests, 1,500 survey
responses, 100k exceptions; then from $0.00005/event and $0.005/recording, falling with volume. Retention
1 year free, 2 years paid, longer on Boost/Scale/Enterprise ([pricing](https://posthog.com/pricing)).

**Strengths.** Breadth; transparent usage pricing; open source; engineer-friendly (SQL, network/console in
replay); deterministic, documented rage-click rule; documented ClickHouse schema.

**Weaknesses.** Breadth costs simplicity (many products, many settings); text unmasked by default in web
replay is a privacy footgun; heatmap toolbar requires paid plan; no dedicated form analytics or
"frustration score" verified.

---

## 3. Contentsquare

**Positioning.** Enterprise "experience intelligence": Experience Analytics, Product Analytics, Experience
Monitoring, Voice of Customer, with Sense AI ([platform](https://contentsquare.com/platform/)). Now also has
Free and Growth self-serve tiers ([pricing](https://contentsquare.com/pricing/)).

| Area | Status | Notes / source |
|---|---|---|
| Sessions | Yes | "A session ends after 30 minutes of inactivity" ([pricing FAQ](https://contentsquare.com/pricing/)) |
| Sources / geo / device | unverified | Not confirmed on fetched pages |
| Heatmaps & zoning | Yes | Heatmaps & Zoning with per-element engagement and conversion metrics ([platform](https://contentsquare.com/platform/)); zone-based heatmaps from Growth tier ([pricing](https://contentsquare.com/pricing/)) |
| Session replay | Yes | Replay capture 5% (Free) to up to 100% (Pro/Enterprise); AI replay summaries ([pricing](https://contentsquare.com/pricing/)) |
| Frustration scoring | Yes | Growth and above ([pricing](https://contentsquare.com/pricing/)); exact rage/dead click thresholds unverified |
| Journeys | Yes | Journey analysis, cross-session/cross-device on Pro (same) |
| Funnels | Yes | All tiers (same) |
| Impact quantification | Yes | "Quantify revenue" impact of issues (same) - distinctive |
| Errors / RUM / synthetic | Partial | Add-ons on Pro, included in Enterprise (same) |
| Voice of Customer surveys | Yes | 100 responses free, more on paid (same) |
| Product analytics | Yes | Separate session allowance, 13-month data (same) |
| AI | Yes | Sense chat, Sense Analyst (autonomous), MCP tool calls (same) |
| Custom events / variables | Yes | `_uxa.push(["trackPageview"...])`, `setCustomVariable` (max 20), `trackDynamicVariable` ([web docs](https://docs.contentsquare.com/en/web/)) |
| Retention cohorts, dashboards, CWV | unverified | |

**SDK / install.** Async script tag; `window._uxa` command queue processed once the library loads; self-hosting
discouraged ([web docs](https://docs.contentsquare.com/en/web/)).

**Privacy.** CSS-selector-based text and attribute masking ([web docs](https://docs.contentsquare.com/en/web/));
default masking level unverified.

**Pricing.** Free ($0, up to 200k sessions, 1-month retention), Growth ($39-49/mo), Pro and Enterprise custom
([pricing](https://contentsquare.com/pricing/)).

**Strengths.** Zoning (metrics per page zone) and revenue impact quantification are best-in-class concepts;
autonomous AI analyst; full VoC + monitoring suite.

**Weaknesses.** Enterprise complexity and opaque upper-tier pricing; many capabilities are add-ons; limited
public developer detail (thresholds, schema) compared with PostHog.

---

## 4. FullStory

**Positioning.** "Behavioral data" platform: session replay plus product analytics for digital experience
teams ([pricing](https://www.fullstory.com/pricing/)).

| Area | Status | Notes / source |
|---|---|---|
| Session replay | Yes | All plans incl. free ([pricing](https://www.fullstory.com/pricing/)) |
| Heatmaps | Yes | Scroll, click and conversion maps (same) |
| Funnels, journeys, retention, dashboards | Yes | Listed in plan comparison; per-plan gating unclear (same) |
| Frustration signals | Yes | Rage clicks ("multiple times, rapidly, in the same area"), error clicks (click right before JS/console error), dead clicks ("nothing on the page changes within a few seconds"), thrashed cursor (erratic/circular mouse) - no numeric thresholds published ([help](https://help.fullstory.com/hc/en-us/articles/360020624154)) |
| Custom events / identity | Yes | Identify/anonymize, custom events, page properties, replay URL generation, capture stop/restart/consent ([dev docs](https://developer.fullstory.com/browser/getting-started/)) |
| Mobile | Yes (add-on) | ([pricing](https://www.fullstory.com/pricing/)) |
| Surveys | Yes (add-on) | "Guides and Surveys" add-on (same) |
| AI | Yes (paid) | StoryAI add-on (same) |
| Traffic sources, geo, CWV, form analytics | unverified | |

**SDK / install.** Snippet (v2.1 sets `data-fs-namespace`, injects `fs.js`) or npm `@fullstory/browser`
with `FS(...)` command API ([dev docs](https://developer.fullstory.com/browser/getting-started/)).

**Privacy.** Classes `fs-exclude` (not recorded), `fs-mask` (shape kept, text replaced), `fs-unmask`;
consent-aware variants. "Private by Default" captures masked versions of all elements and is enabled via
setup/support; Form Privacy (accounts since 10 Nov 2021) masks inputs, textareas, selects, contenteditable
([Private by Default](https://help.fullstory.com/hc/en-us/articles/360044349073)).

**Pricing.** Free plan: 30,000 sessions/month, 12 months retention, up to 10 users, replay + basic analytics;
Business / Advanced / Enterprise by quote ([pricing](https://www.fullstory.com/pricing/)).

**Strengths.** Mature replay and search; strong frustration taxonomy (thrashed cursor is unique);
privacy-class model with consent variants; generous free retention.

**Weaknesses.** Opaque paid pricing; key features (AI, mobile, surveys) are add-ons; thresholds undisclosed.

---

## 5. Mixpanel

**Positioning.** Event-based product analytics leader that has added session replay and heatmaps
([pricing](https://mixpanel.com/pricing/)).

| Area | Status | Notes / source |
|---|---|---|
| Sessions | Yes | Timeout-based (default 30 min), event-based or property-based; capped at 24 h; reset at midnight project timezone; Session Start/End are virtual, computed at query time ([sessions](https://docs.mixpanel.com/docs/features/sessions)) |
| Default properties | Yes | Browser, OS, device (mobile web), screen, city/region/country from IP (IP discarded), referrer, initial referrer, search engine, UTMs, current URL ([default properties](https://docs.mixpanel.com/docs/data-structure/property-reference/default-properties)) |
| Autocapture | Yes | Page view, click, dead click, rage click, input change, form submit, scroll on by default; page leave opt-in ([autocapture](https://docs.mixpanel.com/docs/tracking-methods/autocapture)) |
| Rage / dead clicks | Yes | Rage: 4 clicks within 1 s within 30 px; dead: no visible response within 0.5 s (configurable) (same) |
| Insights, funnels, flows, retention | Yes | ([reports](https://docs.mixpanel.com/docs/reports)) |
| Cohorts, boards, Lexicon | Yes | (same) |
| Session replay | Yes | Web, iOS, Android, React Native, Electron; console logs + network calls in Activity Feed; "View Replays" from charts ([replay](https://docs.mixpanel.com/docs/session-replay)) |
| Heatmaps | Yes | Click maps, coordinate heatmaps, scrollmaps with average fold; built from replay data ([heatmaps](https://docs.mixpanel.com/docs/session-replay/heatmaps)) |
| Experiments / flags | Yes | ([pricing](https://mixpanel.com/pricing/)) |
| AI | Partial | Mixpanel Agent, MCP server, NL date picker ([reports](https://docs.mixpanel.com/docs/reports)) |
| CWV, surveys, form analytics | unverified | |

**SDK / install.** JS snippet or npm; super properties persisted in a first-party cookie (365 days default);
localStorage option breaks cross-subdomain tracking ([JS SDK](https://docs.mixpanel.com/docs/tracking-methods/sdks/javascript)).

**Privacy.** Replay masks all text and all inputs by default; images/videos blocked; `mp-mask`, `mp-block`
classes ([replay privacy](https://docs.mixpanel.com/docs/session-replay/session-replay-privacy-controls)).
Autocapture excludes input values and page text by default ([autocapture](https://docs.mixpanel.com/docs/tracking-methods/autocapture)).

**Pricing.** Free up to 1M events/month, 10k replays; Growth tiered from 1M free events; Enterprise custom;
replay retention 30 days (7-360 days Enterprise add-on); event data 2 years default ([pricing](https://mixpanel.com/pricing/)).

**Strengths.** Best-in-class event analysis UX; strictest privacy defaults in replay; flexible session models.

**Weaknesses.** Heatmaps depend on replay sampling; scroll tracking only main window; no traffic-analytics
style overview verified; replay retention short.

---

## 6. Mouseflow

**Positioning.** SMB/mid-market behavior analytics: replay, heatmaps, funnels, form analytics, friction
detection, feedback ([platform](https://mouseflow.com/platform/)).

| Area | Status | Notes / source |
|---|---|---|
| Session replay | Yes | "live or recorded" ([platform](https://mouseflow.com/platform/)) |
| Heatmaps | Yes | Click, scroll, geo on all plans; attention, movement, interactive on Advanced+ ([pricing](https://mouseflow.com/pricing/)) |
| Funnels | Yes | 1-10 by plan; revenue impact on Enterprise (same) |
| Form analytics | Yes | Premium+; hesitation time, drop-offs per field ([blog](https://mouseflow.com/blog/getting-started-with-form-analytics/)); refill metric definition unverified |
| Friction detection | Yes | Friction score from click-errors, click-rage, bounce, mouse-out, speed-browsing, custom friction events; click-rage = 5 clicks on the same element in under 1 s ([friction](https://mouseflow.com/platform/friction-score), [blog](https://mouseflow.com/blog/rescue-lost-conversions-with-mouseflow/)) |
| Journeys | Yes | Journey analytics (Enterprise on pricing page) |
| Feedback surveys | Yes | Advanced+ ([pricing](https://mouseflow.com/pricing/)) |
| AI | Yes | Mouseflow AI, Ask Mina (NL query), weekly Mina insights (beta), MCP server ([platform](https://mouseflow.com/platform/)) |
| Product analytics (retention, custom dashboards), CWV | unverified | |

**SDK / install.** JS tracking code; GTM, Shopify, WordPress integrations ([platform](https://mouseflow.com/platform/)).

**Pricing.** Free 500 sessions/1 month retention; Essential $25/mo (5k); Advanced $109/mo (25k); Premium
$319/mo (100k, 12 months); Enterprise custom (annual billing) ([pricing](https://mouseflow.com/pricing/)).

**Strengths.** Form analytics and friction score packaged for marketers; clear, simple pricing.

**Weaknesses.** Session-capped plans are small; form analytics gated to Premium; limited product analytics.

---

## 7. Reference technologies

- **rrweb** - open-source DOM record/replay: full snapshot + incremental snapshots, replayer with speed,
  `skipInactive`, mouse tail ([guide](https://github.com/rrweb-io/rrweb/blob/master/guide.md)). PostHog's and
  others' web replay is commonly built on it (PostHog dependency on rrweb: unverified in this research).
- **ClickHouse** - column store used by PostHog for events (see technical-research.md) with built-in
  `windowFunnel` and `retention` aggregate functions
  ([parametric functions](https://clickhouse.com/docs/sql-reference/aggregate-functions/parametric-functions)).

## 8. Cross-competitor takeaways

1. Everyone converges on **30-minute inactivity sessions**; PostHog and Mixpanel add a 24 h cap.
2. Rage-click thresholds differ: PostHog 3 clicks/1 s/30 px; Mixpanel 4/1 s/30 px; Mouseflow 5 on same element
   in <1 s; Clarity and FullStory don't publish thresholds.
3. Masking defaults span a spectrum: PostHog web (inputs only) < Clarity Balanced (inputs + numbers + emails)
   < Mixpanel / FullStory Private by Default (everything).
4. Element-based heatmaps (Clarity, Contentsquare zoning, PostHog clickmap, Mixpanel click maps) are the trend;
   raw coordinate maps are kept as a secondary view.
5. AI summaries of replays/heatmaps and NL querying are now table stakes at every vendor.
