# InsightFlow - Feature Matrix (Phase 0)

Cells: **Yes** / **Partial** / **No** / **Unverified** (not confirmed in a public source during this research).
Sources for each cell are in [competitor-analysis.md](./competitor-analysis.md). "InsightFlow MVP" is the
*target* for our first release: **Yes** = in MVP, **Partial** = basic version in MVP, **Later** = post-MVP.

## 1. Matrix

| # | Feature | Clarity | PostHog | Contentsquare | FullStory | Mixpanel | Mouseflow | InsightFlow MVP |
|---|---|---|---|---|---|---|---|---|
| 1 | Unique visitors / users | Yes | Yes | Unverified | Unverified | Yes | Unverified | Yes |
| 2 | Sessions & pageviews | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| 3 | Live / real-time users | Yes | Unverified | Unverified | Unverified | Unverified | Yes (live replay) | Partial |
| 4 | Referrers / traffic sources | Partial | Yes | Unverified | Unverified | Yes | Unverified | Yes |
| 5 | UTM / channel attribution | Unverified | Yes | Unverified | Unverified | Yes | Unverified | Yes |
| 6 | Geo (country/region/city) | Yes | Yes | Unverified | Unverified | Yes | Yes (geo heatmap) | Yes |
| 7 | Device / browser / OS | Yes | Partial | Unverified | Unverified | Yes | Unverified | Yes |
| 8 | Landing (entry) pages | Yes | Yes | Unverified | Unverified | Unverified | Unverified | Yes |
| 9 | Exit pages | Yes | Yes | Unverified | Unverified | Unverified | Unverified | Yes |
| 10 | Bounce rate | Unverified | Yes | Unverified | Unverified | Unverified | Yes (friction event) | Yes |
| 11 | Engagement / active time | Unverified | Yes (session duration) | Unverified | Unverified | Unverified | Unverified | Yes |
| 12 | Scroll depth metric | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| 13 | Click autocapture | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| 14 | Click heatmap | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| 15 | Scroll heatmap | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| 16 | Move / hover / attention heatmap | Yes (attention) | Yes (mouse moves) | Yes (hover) | Unverified | Unverified (documented types: click map, coordinate heatmap, scrollmap) | Yes | Later |
| 17 | Element-based / zone heatmap | Yes | Yes (clickmap) | Yes (zoning) | Unverified | Yes (click maps) | Unverified | Yes |
| 18 | Session replay (web) | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| 19 | Session replay (mobile apps) | Yes | Yes | Unverified | Yes (add-on) | Yes | Unverified | Later |
| 20 | Replay speed + skip inactivity | Yes | Yes | Unverified | Unverified | Unverified | Unverified | Yes |
| 21 | Replay event timeline / markers | Yes | Yes | Unverified | Unverified | Yes | Unverified | Yes |
| 22 | Console / network in replay | Partial (JS errors) | Yes | Unverified | Partial ("debugging tools") | Yes | Unverified | Partial (errors only) |
| 23 | Rage clicks | Yes | Yes | Partial (in frustration score) | Yes | Yes | Yes | Yes |
| 24 | Dead clicks | Yes | Yes | Unverified | Yes | Yes | Yes | Yes |
| 25 | Error clicks / JS error capture | Yes | Yes | Partial (add-on) | Yes | Partial (console in replay) | Yes | Yes |
| 26 | Other frustration signals | Yes (excessive scroll, quick back) | Unverified | Yes (score) | Yes (thrashed cursor) | Unverified | Yes (mouse-out, speed-browsing) | Partial (quick back) |
| 27 | Composite frustration score | Unverified | Unverified | Yes | Unverified | Unverified | Yes | Later |
| 28 | Form analytics (per-field) | Unverified | Partial | Unverified | Unverified | Partial (submit/input events) | Yes (Premium+) | Later |
| 29 | Funnels | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| 30 | Retention / cohorts | Unverified | Yes | Unverified | Yes | Yes | Unverified | Partial |
| 31 | Journeys / paths | Unverified | Yes | Yes | Yes | Yes | Yes (Enterprise) | Later |
| 32 | Custom events API | Yes | Yes | Yes | Yes | Yes | Unverified | Yes |
| 33 | Custom properties / identify | Yes | Yes | Yes | Yes | Yes | Unverified | Yes |
| 34 | Filters & saved segments | Yes | Yes | Unverified | Unverified | Yes (cohorts) | Unverified | Yes |
| 35 | Custom dashboards | Partial | Yes | Unverified | Yes | Yes (boards) | Unverified | Partial |
| 36 | Goals / conversions | Partial | Yes | Yes | Unverified | Yes | Yes | Yes |
| 37 | Core Web Vitals | Yes | Yes | Partial (RUM add-on) | Unverified | Unverified | Unverified | Yes |
| 38 | Feedback / surveys | Unverified | Yes | Yes | Yes (add-on) | Unverified | Yes | Later |
| 39 | AI summaries / NL query | Yes | Yes | Yes | Yes (add-on) | Partial | Yes | Later (rule-based insights in MVP) |
| 40 | Revenue / impact quantification | Partial (conversion maps) | Unverified | Yes | Unverified | Unverified | Yes (Enterprise) | Later |
| 41 | Feature flags / experiments | Unverified | Yes | Unverified | Unverified | Yes | Unverified | No (out of scope) |
| 42 | Privacy masking by default | Yes (Balanced) | Partial (inputs only) | Unverified | Partial (opt-in Private by Default; Form Privacy) | Yes (all text + inputs) | Unverified | Yes (strict) |
| 43 | Raw data export / SQL / API | Unverified | Yes | Unverified | Unverified | Partial (query API on Growth) | Unverified | Partial (CSV) |
| 44 | Free tier | Yes (unlimited) | Yes | Yes | Yes | Yes | Yes | Yes |
| 45 | Self-hostable, open-source server | Unverified | Yes | Unverified | Unverified | Unverified | Unverified | Later (decision pending) |

### Notes on key cells

- Rows 23-24: thresholds differ by vendor (PostHog 3 clicks/1 s/30 px; Mixpanel 4/1 s/30 px, dead click
  0.5 s; Mouseflow 5 clicks on same element <1 s; Clarity and FullStory qualitative only).
- Row 42: Clarity default Balanced masks inputs, dropdowns, numbers, emails; PostHog web masks inputs only;
  Mixpanel masks all text + inputs and blocks images; FullStory Private by Default is enabled via setup or
  support, Form Privacy masks form fields for accounts created since Nov 2021.
- Row 44: Clarity free with no traffic caps; PostHog 1M events + 5k recordings; Mixpanel 1M events + 10k
  replays; Contentsquare up to 200k sessions (5% replay capture); FullStory 30k sessions; Mouseflow 500 sessions.
- Many "Unverified" cells for Contentsquare and FullStory reflect thin public docs, not confirmed absence.

## 2. Must-have (MVP)

Table stakes every competitor ships; missing any blocks adoption:

- One-line async script install with a pre-load command queue.
- Visitors, sessions, pageviews, bounce, engagement time, entry/exit pages, referrers, UTMs, geo, device/browser/OS.
- Session replay (web) with speed control, skip inactivity, event timeline markers, and default-safe masking.
- Click and scroll heatmaps, element-anchored, segmented by device class.
- Rage clicks, dead clicks, JS errors / error clicks, auto-tagged on sessions and filterable.
- Funnels (ordered steps, conversion window) and basic retention grid.
- Custom events + properties + identify API.
- Filters on every view, saved segments, date range with comparison.
- Core Web Vitals (LCP, INP, CLS) per page.
- Projects, team invites with roles, masking settings.

## 3. Advanced (post-MVP)

- Journeys / path explorer (Sankey).
- Attention / movement heatmaps, area (zone) metrics.
- Form analytics per field (hesitation, drop-off, refill).
- Composite frustration score per page/session.
- Mobile SDK replay.
- Surveys / on-page feedback.
- Custom dashboards with drag-and-drop tiles, alerts.
- AI replay summaries and NL querying.
- Console/network capture in replay.

## 4. Unique per competitor

| Competitor | Distinctive feature(s) |
|---|---|
| Clarity | Completely free with no caps; "highlights" replay mode; quick backs + excessive scrolling signals; CWV inside replay timeline; conversion maps |
| PostHog | Single platform incl. flags, experiments, error tracking; open-source; documented ClickHouse schema; free heatmap ingestion; replay clips (GIF/MP4) |
| Contentsquare | Zoning with per-zone engagement/revenue metrics; revenue impact quantification; autonomous AI analyst |
| FullStory | Thrashed-cursor signal; privacy classes with consent-aware variants; Private by Default |
| Mixpanel | Three session models (timeout/event/property); strict replay masking defaults; "View Replays" from any chart data point |
| Mouseflow | Form analytics; friction score; live session viewing; geo heatmaps |

## 5. Worth combining

1. **Clarity's frustration taxonomy + PostHog's published thresholds** - transparent, deterministic signal rules
   the user can see and tune.
2. **Contentsquare zoning + element-anchored click maps** - per-element metrics (click rate, hover-to-click,
   revenue/conversion attribution) rather than just colour blobs.
3. **Mixpanel "View Replays" from charts + Clarity highlights** - every funnel drop-off, error, or heatmap
   hotspot links to the 30 s around the moment.
4. **Mixpanel masking defaults + FullStory privacy classes** - strict by default, granular unmask.
5. **PostHog web analytics overview + Clarity's insights cards** - one overview page that blends traffic KPIs
   with UX problems.

## 6. Postpone

- Feature flags and experiments (PostHog/Mixpanel territory, not our wedge).
- Mobile replay SDKs.
- Data warehouse / reverse ETL.
- Synthetic monitoring.
- Multi-touch attribution.
- Self-hosting distribution (decide after MVP architecture stabilises).

## 7. Differentiation opportunities

1. **"Issues, not charts"** - an auto-generated, ranked list of UX issues (rage/dead-click hotspots, error
   clicks, funnel step regressions, slow pages) each with affected sessions, estimated conversion impact, and
   jump-to-moment replay links. Contentsquare does impact at enterprise prices; we can make it default.
2. **Transparent signal definitions** - publish and expose thresholds in settings (Clarity/FullStory don't).
3. **Strict privacy by default with honest UX** - mask all text + inputs by default, visual masking preview
   in settings. Only Mixpanel defaults this strictly in replay.
4. **Unified traffic + behavior overview** - GA-style acquisition KPIs and Clarity-style UX insights on one
   screen; most tools force a split.
5. **Affordable long retention** - Clarity keeps replays 30 days, Mixpanel 30 days default; offering
   90+ days of replay metadata (and aggregates longer) at SMB pricing is a clear gap.
6. **Performance-to-behavior link** - correlate CWV (INP/LCP) with rage/dead clicks and conversion per page.

See [product-opportunities.md](./product-opportunities.md) for prioritisation.
