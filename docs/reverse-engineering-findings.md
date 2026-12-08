# Reverse-engineering findings (public tracker packages)

**Scope and method.** Static analysis of the **publicly published npm packages** of two open trackers
(`clarity-js`, Microsoft Clarity's MIT-licensed client; `posthog-js`, PostHog's MIT-licensed client), using the REA CLI
(`rea-agents analyze-javascript-application --source-path …`) plus direct reading of the shipped sources. No private
code, internal APIs, accounts or network endpoints of any vendor were accessed. Nothing was copied: InsightFlow's SDK is
an independent implementation; the findings below only informed thresholds and protocol choices. REA evidence records
are retained locally under `~/.cache/rea/evidence/`.

Closed products (FullStory, Contentsquare, Mixpanel, Mouseflow) were studied only through their public documentation
(see `technical-research.md` and `competitor-analysis.md`).

## Microsoft Clarity client (`clarity-js`)

| Constant / behaviour | Observed value | How InsightFlow uses it |
|---|---|---|
| Session timeout | 30 min inactivity | same (configurable) |
| Session expiry | 1 day | 24 h hard cap |
| Upload delay | min 100 ms, max 30 s | 5 s batches; immediate beacon on `pagehide` |
| Max beacon payload | 64 KB | 60 KB beacon chunks (browser limit is 64 KB per keepalive budget) |
| Upload timeout | 15 s | fetch keepalive + exponential backoff (max ~2 min) |
| Click precision | element-relative click coordinates scaled to 2¹⁵−1, up to 10 parent traversals | `ex`/`ey` ∈ [0,1] relative to the target element + stable selector |
| Script error limit | 5 per error | 5 per message/source/line per page |
| Page limit | 128 pages per session | replay capped at 2000 chunks per session |

## PostHog client (`posthog-js`)

| Constant / behaviour | Observed value | How InsightFlow uses it |
|---|---|---|
| Session idle timeout | 30 min | same |
| Session max length | 24 h | same |
| Rage click | 3 clicks within 1000 ms within 30 px | same; emitted **once per burst** with the final click count |
| Dead click | no DOM mutation within 2500 ms; selection-change threshold 100 ms | 1000 ms window (faster feedback in UI), mutation + URL change + scroll + selection; only on elements that look interactive (`cursor:pointer`, button/link roles) |
| Replay | rrweb (snapshot + incremental mutations), chunked upload, mask inputs by default | Own recorder/player built on the same public snapshot + mutation idea (no rrweb code), 5 s / 500-event chunks, gzip via `CompressionStream`, inputs masked by default, passwords and `cc-*` always |

## Decisions where public products differ

- **Engaged time.** Products disagree (GA4 "engagement time" vs. Clarity "active time"). InsightFlow counts time only
  while the tab is visible **and** there was input within the last 30 s; the e2e suite verifies background time is
  excluded.
- **Bounce.** GA4-style: a session with one pageview, < 10 s engaged and no conversion.
- **Heatmap normalisation.** Element-relative coordinates (Clarity's approach) rather than viewport percentages, so
  clicks stay on the right element across responsive layouts.
