# InsightFlow - Product Opportunities and MVP Scope (Phase 0)

Builds on [competitor-analysis.md](./competitor-analysis.md), [feature-matrix.md](./feature-matrix.md),
[ux-research.md](./ux-research.md) and [technical-research.md](./technical-research.md). Competitive claims
here are summarized from those docs (which carry the source links); opportunity sizing is our judgement,
not verified market data.

---

## 1. Market read

- **Free behavior analytics is commoditized.** Clarity gives replay + heatmaps + frustration signals free
  with no traffic caps. InsightFlow cannot win on "free replay" alone.
- **Product analytics leaders (Mixpanel, PostHog) added replay/heatmaps**, but their overviews are
  event/report-centric and need setup to answer "what's broken on my site?"
- **Enterprise DX tools (Contentsquare, FullStory)** have the best "impact" and "frustration" concepts, but
  hide pricing, gate features behind add-ons, and don't publish their signal rules.
- **SMB tools (Mouseflow)** package form analytics and friction scores well but cap sessions low
  (500-100k/month) and have shallow product analytics.

**Wedge:** a single tool that answers, out of the box, *"What is hurting conversion on my site this week,
how much, and show me"* — combining traffic analytics, UX signals, performance and funnels, with
transparent rules and privacy-strict defaults, at SMB-friendly pricing.

## 2. Prioritized differentiation opportunities

Scored 1-5 on Impact (user value), Gap (how poorly competitors serve it), Effort (5 = cheap).
Priority = Impact × Gap × Effort. Rows are grouped by strategic importance; the top five scores are
#2, #1, #3/#4/#6 (tie) and #9. Build order within the MVP follows those scores.

| # | Opportunity | Impact | Gap | Effort | Score | Phase |
|---|---|---|---|---|---|---|
| 1 | **Issues inbox**: auto-ranked list of UX issues (rage/dead/error-click hotspots, slow pages, funnel step regressions) with affected sessions, % of traffic, est. conversion impact, jump-to-moment replays | 5 | 4 | 3 | 60 | MVP (rule-based) |
| 2 | **Transparent, tunable signal rules** (thresholds shown in settings and on every flagged event: "3 clicks in 0.8 s within 12 px") | 4 | 4 | 5 | 80 | MVP |
| 3 | **Strict-by-default privacy with live masking preview** | 4 | 3 | 4 | 48 | MVP |
| 4 | **Unified overview**: traffic KPIs + UX issues + CWV on one page with period deltas | 4 | 3 | 4 | 48 | MVP |
| 5 | **Every number → sessions**: click any metric, funnel step, heatmap hotspot, error → filtered replays at the relevant timestamp | 5 | 2 | 4 | 40 | MVP |
| 6 | **Performance ↔ behavior correlation**: INP/LCP per page vs rage/dead click rate and conversion | 4 | 4 | 3 | 48 | MVP-lite (side-by-side), full later |
| 7 | **Element analytics** (zone-style): per-element clicks, CTR, rage %, dead %, conversion contribution | 4 | 3 | 3 | 36 | Later (v1.1) |
| 8 | **Longer affordable replay retention** (90 d paid) | 3 | 4 | 3 | 36 | MVP pricing decision |
| 9 | **Instant install verification** (first event in seconds, CSP helper) | 3 | 3 | 5 | 45 | MVP |
| 10 | **Form analytics** (field hesitation, drop-off, refill, error) without enterprise gating | 4 | 3 | 2 | 24 | Later |
| 11 | **AI weekly digest + replay summaries** grounded in the Issues inbox | 4 | 1 | 2 | 8 | Later (everyone has it; do it once data model is solid) |
| 12 | **Journeys / paths** | 3 | 1 | 2 | 6 | Later |
| 13 | **Surveys / on-page feedback tied to replays** | 3 | 2 | 2 | 12 | Later |
| 14 | **Self-host / open-core** | 3 | 2 | 1 | 6 | Decide after MVP |

## 3. Positioning statement (draft)

> InsightFlow shows you what is breaking your website's experience and what it costs you — traffic,
> frustration, performance and funnels in one place, with privacy-safe replays behind every number.

## 4. MVP scope

### In MVP

**Collection (SDK)**
- Async snippet with command queue + npm package; `init`, `track(event, props)`, `identify(id, traits)`,
  `set(props)`, `reset()`, `consent(granted)`.
- Auto: pageviews (incl. SPA history changes), page leave with engagement time and max scroll %, clicks
  (element selector, text hash, href), rage/dead/error clicks, JS errors, web vitals (LCP, INP, CLS, FCP, TTFB).
- Session replay via snapshot + incremental mutation model; client-side masking (strict default).
- Heatmap data: element selector + relative offset + page coords + viewport bucket.
- Batching, `sendBeacon` on hide, retry with backoff, sampling rate per project.
- Cookieless mode when consent not granted.

**Ingestion & storage**
- Ingest API (validation, bot filtering, geo-IP → country/region/city then discard IP, UA parsing).
- ClickHouse events table (monthly partitions, project-first ORDER BY, TTL); replay chunks in object storage.

**App**
- Auth, orgs, projects, invites, roles (Owner/Admin/Member/Viewer).
- Onboarding: snippet, framework tabs, live install check, masking preview.
- Overview: visitors, sessions, pageviews, bounce, avg engagement time, deltas; sources/referrers/UTMs;
  top pages, entry/exit pages; geo; device/browser/OS; Top Issues card; CWV p75.
- Sessions: list with filters (signal, page, device, country, source, duration, custom event), replay player
  (speeds, skip inactivity, marker timeline, events panel, share-at-time).
- Heatmaps: click (element + raw) and scroll, device tabs, popular pages picker, URL wildcard grouping.
- Issues inbox (rule-based ranking: frequency × sessions affected × page traffic share).
- Funnels: 2-10 steps (URL or event), conversion window, drop-off sessions link.
- Retention: weekly/daily grid, any-pageview or custom event.
- Events: live stream + catalogue.
- Global filter bar + date picker with compare; saved segments.
- CSV export on tables; settings (privacy, signals, session timeout, retention, team); usage + billing meter.

### Later (post-MVP, roughly ordered)

1. Element analytics / zone metrics and conversion attribution per element.
2. Performance-behaviour correlation views.
3. Form analytics.
4. Custom dashboards (drag-and-drop), alerts (email/Slack) on issues and KPIs.
5. Journeys / path explorer.
6. AI: replay summaries, weekly digest, natural-language query.
7. Console/network capture in replay.
8. Movement/attention heatmaps, heatmap comparison (before/after deploy).
9. Surveys / feedback widget.
10. Mobile SDKs (React Native first).
11. Public query API, raw export to S3/BigQuery.
12. Self-host distribution (decision gate).

### Explicitly out of scope

Feature flags, A/B experimentation, synthetic monitoring, data warehouse, multi-touch attribution, CDP.

## 5. Pricing hypotheses (to validate)

Reference points (see competitor-analysis.md): Clarity free/unlimited; PostHog 1M events + 5k recordings
free; Mixpanel 1M events + 10k replays free; Contentsquare free up to 200k sessions with 5% replay capture;
FullStory free 30k sessions; Mouseflow free 500 sessions.

- **Free:** 1 project, 10k sessions/month, all analytics, replay sampled, 30-day replay retention.
- **Pro:** usage-based on sessions, 90-day replay retention, 1-year events, unlimited seats.
- **Business:** SSO, longer retention, higher limits, priority support.
- Principle: no per-seat pricing; signal rules, heatmaps and funnels never gated.

## 6. Risks

| Risk | Mitigation |
|---|---|
| Clarity is free and "good enough" | Differentiate on Issues inbox, transparency, analytics depth, data ownership |
| Replay storage cost | Client compression, sampling controls, tiered retention, object storage lifecycle rules |
| Privacy/regulatory exposure | Client-side strict masking, IP discard after geo, cookieless mode, DPA, EU region later |
| False-positive signals erode trust | Published thresholds, per-project tuning, exclusion attributes, "why flagged" evidence |
| Heatmap accuracy on dynamic sites | Element-anchored storage, snapshot per device bucket, fallback rendering |
| Scope creep toward PostHog breadth | Out-of-scope list above; revisit only after MVP retention metrics |

## 7. Success metrics for MVP

- Time from signup to first event < 5 minutes (median).
- ≥60% of activated projects open a replay from the Issues inbox in week 1.
- SDK ≤ 30 KB gzipped core (replay lazy-loaded), < 1% main-thread long-task overhead (to measure).
- p95 dashboard query < 2 s for 30-day range at 10M events/project.
