# InsightFlow API Reference (v1)

Base URL (dev): `http://localhost:8000`. Interactive OpenAPI docs: `GET /docs`, schema at `/openapi.json`.

All management/analytics endpoints require `Authorization: Bearer <access_token>`.
Ingestion endpoints authenticate with the project's **public key** (safe to embed in pages).
Errors use `{"detail": "<message>"}` (or FastAPI validation error list) with proper HTTP status.

## Conventions

| Param | Meaning |
|---|---|
| `project_id` | UUID of project. Caller must be a member of the owning organization. |
| `date_from`, `date_to` | `YYYY-MM-DD`, inclusive, interpreted in UTC. Default: last 7 days incl. today. |
| `filters` | URL-encoded JSON array of `{"key": K, "op": "eq"|"neq"|"contains", "value": V}`. Keys: `device_type, browser, os, country, channel, path, referrer_domain, utm_source, utm_medium, utm_campaign`. |
| `compare` | `true` → response includes previous-period values (same length immediately before). |

Roles: `owner > admin > member > viewer`. Viewers read; members create reports; admins manage projects/members; owners manage billing/delete org.

Channels (derived at ingest): `direct, organic_search, social, referral, paid, email`.
Device types: `desktop, tablet, mobile`.

---

## Auth

`POST /auth/register` `{email, password (>=8), name}` → `201 TokenPair`
`POST /auth/login` `{email, password}` → `TokenPair`
`POST /auth/refresh` `{refresh_token}` → `TokenPair` (rotates; old refresh token revoked)
`POST /auth/logout` `{refresh_token}` → `204`
`GET /auth/me` → `{user: User, organizations: [{id, name, role}]}`
`PATCH /auth/me` `{name?, password?, current_password?}` → `User`

`TokenPair = {access_token, refresh_token, token_type: "bearer", expires_in, user: User}`
`User = {id, email, name, created_at}`

Registering creates a personal organization ("<name>'s Org") where the user is owner.

## Organizations

`GET /organizations` → `[{id, name, role, created_at}]`
`POST /organizations` `{name}` → `Organization`
`GET /organizations/{id}` → `{id, name, role, created_at, members:[{user_id, email, name, role}], invitations:[{id,email,role,created_at}], subscription: Subscription}`
`POST /organizations/{id}/members` `{email, role}` → existing user is added immediately (`{status:"added"}`); unknown email creates invitation accepted on registration (`{status:"invited"}`). admin+.
`DELETE /organizations/{id}/invitations/{invitation_id}` → 204. Revokes a pending invitation. admin+.
`PATCH /organizations/{id}/members/{user_id}` `{role}` → admin+ (cannot demote last owner).
`DELETE /organizations/{id}/members/{user_id}` → admin+.
`Subscription = {plan: "free"|"pro"|"business", status, monthly_event_quota, events_this_month, billing_provider: null|"stripe", current_period_end}`

## Projects

`GET /projects?organization_id=` → `[Project]` (all projects visible to user when omitted)
`POST /projects` `{organization_id, name, domain}` → `201 Project` (admin+)
`GET /projects/{id}` → `Project`
`PATCH /projects/{id}` `{name?, domain?, settings?: Partial<ProjectSettings>}` → `Project` (admin+)
`DELETE /projects/{id}` → `204` (owner/admin; deletes analytics data too)
`POST /projects/{id}/tracking-key` → `Project` with new `public_key` (old key stops working)
`GET /projects/{id}/install-status` → `{installed: bool, events_received: int, last_event_at: str|null, last_url: str|null}`
`POST /projects/{id}/data/delete` `{visitor_id?: str, user_id?: str}` → `{status:"scheduled"}` — deletes matching events/replays (all project data when both omitted). admin+.

```
Project = {
  id, organization_id, name, domain, public_key, created_at,
  settings: ProjectSettings,
  snippet: string,          // <script> tag to paste
  npm_snippet: string
}
ProjectSettings = {
  replay_enabled: bool, replay_sample_rate: float(0-1), sample_rate: float(0-1),
  capture_clicks: bool, capture_scroll: bool, capture_mousemove: bool, capture_errors: bool,
  capture_performance: bool, mask_all_inputs: bool, mask_all_text: bool,
  mask_selectors: [str], block_selectors: [str], allowed_domains: [str],
  conversion_events: [str], retention_days: int, respect_dnt: bool, require_consent: bool
}
```

## Project resources (saved objects)

`GET|POST /projects/{id}/event-definitions` — `{name, display_name?, description?, is_conversion}`; `DELETE /projects/{id}/event-definitions/{def_id}`
`GET|POST /projects/{id}/funnels` — `{name, steps:[FunnelStep], window_days}`; `GET|PUT|DELETE /projects/{id}/funnels/{funnel_id}`
`GET|POST /projects/{id}/dashboards` — `{name, widgets:[Widget]}`; `GET|PUT|DELETE /projects/{id}/dashboards/{dashboard_id}`

`FunnelStep = {event: str, path?: str, label?: str}` (`$pageview` + `path` matches a page; `path` supports `*` suffix wildcard)
`Widget = {id, type: "metric"|"timeseries"|"breakdown"|"funnel"|"retention"|"events", title, config: object}`
- metric: `{metric: "visitors"|"sessions"|"pageviews"|"bounce_rate"|"avg_engagement_s"|"conversion_rate"}`
- timeseries: `{metric: "visitors"|"sessions"|"pageviews"}`
- breakdown: `{dimension: "channel"|"device_type"|"browser"|"os"|"country"|"path"}`
- funnel: `{funnel_id}`; retention: `{interval}`; events: `{event?}`

## Ingestion (public key)

`GET /tracker.js` — SDK core (IIFE). `GET /recorder.js` — lazily loaded replay recorder.
`GET /ingest/config/{public_key}` → SDK remote config (subset of ProjectSettings) — cached by SDK per page.
`POST /ingest/batch` `{api_key, sent_at, events:[TrackedEvent]}` → `{accepted, rejected}`
`POST /ingest/events` `{api_key, event: TrackedEvent}` (single)
`POST /ingest/sessions` `{api_key, events:[TrackedEvent]}` session lifecycle events (alias of batch)
`POST /ingest/replay` `{api_key, session_id, visitor_id, chunk_index, events:[ReplayEvent], url?}` → `{stored}` (format: [replay-format.md](replay-format.md))

Bodies may be `application/json` or `text/plain` (sendBeacon, avoids CORS preflight) and optionally gzip (`Content-Encoding: gzip`).

```
TrackedEvent = {
  uuid, event, timestamp (ms epoch), visitor_id, session_id, pageview_id?, user_id?,
  url, referrer?, title?, screen_w?, screen_h?, viewport_w?, viewport_h?, doc_w?, doc_h?,
  lang?, tz?, is_new_visitor?, props?: object
}
```
Reserved events: `$pageview $pageleave $engagement $click $rageclick $deadclick $mousemove $scroll
$form_start $form_submit $form_abandon $exception $resource_error $web_vitals $performance $identify $quickback`.

## Analytics (all GET, `project_id` + date params + `filters`)

`/analytics/overview` →
```
{ range:{from,to,prev_from,prev_to}, interval:"hour"|"day",
  metrics:{ visitors, sessions, pageviews, avg_engagement_s, pages_per_session, bounce_rate,
            returning_pct, conversion_rate }   // each {value: number|null, previous: number|null, change_pct: number|null}
  timeseries:[{date, visitors, sessions, pageviews}],
  sources:[{channel, visitors, sessions}], devices:[{device_type, visitors}],
  top_pages:[{path, pageviews, visitors}] }
```
`conversion_rate` uses project `conversion_events` (or event definitions marked conversion); `null` when none.

`/analytics/traffic` → `{channels:[{channel,visitors,sessions,bounce_rate,conversion_rate}], referrers:[{referrer_domain,visitors,sessions}], utm:[{utm_source,utm_medium,utm_campaign,visitors,sessions}], countries:[{country,visitors}], devices:[{device_type,visitors}], browsers:[{browser,visitors}], os:[{os,visitors}], landing_pages:[{path,sessions,bounce_rate}], exit_pages:[{path,exits,exit_rate}]}`

`/analytics/pages` → `{pages:[{path,pageviews,visitors,avg_engagement_s,avg_scroll_pct,entries,exits}]}`

`/analytics/engagement` →
```
{ avg_engagement_s, avg_session_duration_s, median_session_duration_s, avg_scroll_pct, interactions_per_session,
  frustration:{rage_clicks, dead_clicks, errors, quickbacks, sessions_with_rage, sessions_with_errors, total_sessions},
  timeseries:[{date, avg_engagement_s, avg_session_duration_s}],
  scroll_distribution:[{bucket, pageviews}],      // bucket = 0,10,...,100 (max depth reached)
  duration_distribution:[{bucket, sessions}],     // "0-10s","10-30s","30-60s","1-3m","3-10m","10m+"
  top_rage_elements:[{selector, text, path, count}], top_dead_elements:[{selector, text, path, count}],
  forms:[{form, path, starts, submits, abandons, completion_rate}] }
```

`/analytics/events` (no `event`) → `{events:[{event, count, visitors, last_seen, is_custom}]}`
`/analytics/events?event=NAME` → `{event, total, visitors, timeseries:[{date,count,visitors}], properties:[{key, values:[{value,count}]}], recent:[{timestamp, visitor_id, session_id, path, props}]}`

`/analytics/sessions` (+`page`, `page_size`≤100, `sort`=`start|duration|clicks|errors`, `order`, and session filters `min_duration`, `max_duration`, `visited_path`, `min_clicks`, `has_rage`, `has_dead`, `has_errors`, `event`, `has_replay`, `visitor_id`) →
`{items:[Session], total, page, page_size}`
```
Session = {session_id, visitor_id, user_id, start, end, duration_s, engaged_s, pageviews, events, clicks,
           rage_clicks, dead_clicks, errors, entry_url, exit_url, entry_path, exit_path, country, device_type, browser, os,
           channel, referrer_domain, has_replay, is_new}
```
`/analytics/sessions/{session_id}?project_id=` → `{session: Session, events:[{uuid,timestamp,event,path,url,props}]}`
`/analytics/replay/{session_id}?project_id=` → `{session_id, events:[ReplayEvent], chunks:int, start, end}` (sorted by timestamp)

`/analytics/funnels?funnel_id=` (saved) or `POST /analytics/funnels` `{project_id, steps:[FunnelStep], window_days=7, date_from?, date_to?, breakdown?: "device_type"|"browser"|"channel"|"country", identity:"visitor"|"user"}` →
```
{ total_entered, steps:[{index,label,count,conversion_from_start,conversion_from_prev,dropoff,median_time_from_prev_s}],
  breakdown:[{value, counts:[int], conversion}], previous?: {steps:[{count}]} }
```

`/analytics/retention` (+`interval`=`day|week|month`, `identity`=`visitor|user`, `periods`≤12) →
`{interval, identity, cohorts:[{cohort, size, values:[int]}], summary:{d1,d7,d30}}` (`values[k]` = identities active in period k after cohort start; `values[0]==size`). `d*` are % or null.

`/analytics/journeys` (+`page`=path optional, `steps`≤5) →
`{top_paths:[{path:[str], sessions}], entries:[{path,sessions}], exits:[{path,sessions}], sankey:{nodes:[{name}], links:[{source,target,value}]}, page?:{path, previous:[{path,count}], next:[{path,count}], exit_count}}`
`previous` path `"(entrance)"` = page was entry; `next` path `"(exit)"`.

`/analytics/performance` →
```
{ vitals:{lcp,inp,cls,fcp,ttfb}  // each {p75, good_pct, needs_pct, poor_pct, samples}
  timeseries:[{date,lcp,inp,cls,fcp,ttfb}], by_page:[{path,lcp,inp,cls,fcp,ttfb,samples}],
  by_device:[{device_type,lcp,inp,cls,samples}], by_browser:[{browser,lcp,inp,cls,samples}],
  errors:[{message, source, count, sessions, last_seen}], failed_resources:[{url, resource_type, count}],
  page_load:[{path, avg_load_ms, avg_dom_ready_ms, avg_ttfb_ms, samples}] }
```

## Heatmaps (GET, `project_id`, date params, `path`, `device_type`=`desktop|tablet|mobile`)

`/heatmaps/pages` → `[{path, clicks, pageviews, has_snapshot}]`
`/heatmaps/clicks` → `{total_clicks, points:[{x, y, doc_w, doc_h, selector, ex, ey, count}], top_elements:[{selector, text, clicks, rage_clicks, dead_clicks, pct}]}`
 — `x,y` page coordinates (px) in the recorded document of width `doc_w`; `ex,ey` ∈[0,1] relative position inside element `selector` (preferred for placement).
`/heatmaps/scrolls` → `{pageviews, avg_fold_px, avg_doc_height, buckets:[{depth_pct, reached_pct}]}` (depth_pct 0..100 step 5)
`/heatmaps/movement` → `{total_points, points:[{x, y, doc_w, count}]}`
`/heatmaps/snapshot` → `{session_id, timestamp, doc_w, doc_h, events:[ReplayEvent]} | 404` — the Meta + Snapshot for the page (plus DOM/style changes in the following 1.5 s) for rendering the page behind the overlay.

## AI

`POST /ai/ask` `{project_id, question, date_from?, date_to?}` →
```
{ mode:"llm"|"rules", model:str|null, answer_markdown,
  facts:[{label, value}], hypotheses:[str],
  evidence:[{tool, args, summary}], charts:[{kind:"bar"|"line", title, x, y, data:[object]}],
  sessions:[{session_id, reason}] }
```
`GET /ai/insights?project_id=&date_from&date_to` → `{generated_at, range, insights:[{id, kind, severity:"info"|"warning"|"critical", title, description, metric, current, previous, change_pct, link}]}`
Insight kinds: `traffic_change, conversion_drop, high_abandonment_page, frustration, device_gap, retention_change, error_spike, slow_page`.

## Health

`GET /health` → `{status, postgres, clickhouse, redis}`
