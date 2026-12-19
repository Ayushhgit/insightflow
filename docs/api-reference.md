# InsightFlow API reference

Everything is served by one Worker. With a deployment at `https://insightflow.<your-subdomain>.workers.dev`
(or `http://localhost:5190` under `cf dev`):

| Path | What |
|---|---|
| `/i` | Uploads from the web tracker and the app SDKs (project public key, no login) |
| `/tracker.js`, `/recorder.js` | The tracker and the lazily loaded replay recorder (static files) |
| `/api/*` | Accounts, organizations, projects, saved objects, raw analytics data, AI proxy |
| everything else | The dashboard (static files, single-page app) |

`/api/*` routes, except `/api/health` and the register/login/refresh routes, need `Authorization: Bearer <token>`,
where the token is an access token from login or a personal API key (`ifk_...`). Errors are
`{"detail": "<message>"}` with a matching HTTP status.

There are no report endpoints. The Worker hands out raw session data (`/api/data/*`) and the dashboard's engine
(`app/src/engine/`) computes every report from it in the browser. The report shapes are documented
[below](#reports-computed-in-the-browser) because the dashboard, the end-to-end tests and the AI tools all use them.

Roles: `owner > admin > member > viewer`. Viewers read; members create reports; admins manage projects and members;
owners manage the organization.

Channels (derived at ingest): `direct, organic_search, social, referral, paid, email, app_store`.
Device types: `desktop, tablet, mobile`.

A project tracks a website (`kind: "web"`) or an app (`kind: "app"`). Both use the same routes, records and reports, and the
same names: in an app, a `pageview` is a screen view, a `path` is `/` and the screen's name, and `browser` is the app's
version.

---

## Auth

`POST /api/auth/register` `{email, password, name}` → `201 TokenPair`
`POST /api/auth/login` `{email, password}` → `TokenPair`
`POST /api/auth/refresh` `{refresh_token}` → `TokenPair` (rotates; reusing an old refresh token revokes all of them)
`POST /api/auth/logout` `{refresh_token}` → `204`
`GET /api/auth/me` → `{user: User, organizations: [{id, name, role}]}`
`PATCH /api/auth/me` `{name?, password?, current_password?}` → `User` (a password change signs out other devices)

`password` and `current_password` are never the password itself. The client sends
`stretchPassword(email, password)` from `app/shared/kdf.ts`: PBKDF2-SHA256, 600,000 rounds, salted with
`"insightflow:v1:" + lowercase email`, encoded as `pbkdf2-sha256:<base64 of 32 bytes>`. Anything else is refused
with 422. Minimum password length (8) is checked in the dashboard before stretching.

`TokenPair = {access_token, refresh_token, token_type: "bearer", expires_in, user: User}` (access tokens last 15 minutes)
`User = {id, email, name, created_at}`

Registering turns pending invitations for that email into memberships. Without any, it creates a personal
organization ("<name>'s Org") where the user is owner.

### Personal API keys

`GET /api/auth/api-keys` → `[{id, label, prefix, created_at, last_used_at}]`
`POST /api/auth/api-keys` `{label}` → `201 {id, label, prefix, key, created_at}` — `key` is shown only once
`DELETE /api/auth/api-keys/{id}` → `204`

A key acts as the user who created it, with the same organization roles.

## Organizations

`GET /api/organizations` → `[{id, name, role, created_at}]`
`POST /api/organizations` `{name}` → `Organization`
`GET /api/organizations/{id}` → `{id, name, role, created_at, members:[{user_id, email, name, role}], invitations:[{id,email,role,created_at}], subscription: Subscription}`
`PATCH /api/organizations/{id}` `{name}` → `{id, name}`. admin+.
`POST /api/organizations/{id}/members` `{email, role}` → existing user is added immediately (`{status:"added"}`); an unknown email creates an invitation accepted on registration (`{status:"invited"}`). admin+.
`DELETE /api/organizations/{id}/invitations/{invitation_id}` → `204`. admin+.
`PATCH /api/organizations/{id}/members/{user_id}` `{role}` → admin+ (the last owner cannot be demoted).
`DELETE /api/organizations/{id}/members/{user_id}` → admin+.

`Subscription = {plan: "free"|"pro"|"business", status, monthly_event_quota, events_this_month, billing_provider: null, current_period_end}`.
There is no billing integration; every organization is on the free plan with a quota of 1,000,000 events a month.
Uploads past the quota are acknowledged with `quota: 1` and dropped.

## Projects

`GET /api/projects?organization_id=` → `[Project]` (all projects visible to the user when omitted)
`POST /api/projects` `{organization_id, name, domain, kind?}` → `201 Project` (admin+). `kind` is `web` (default) or `app`, and
cannot be changed later; for an app, `domain` is its bundle id and may be empty.
`GET /api/projects/{id}` → `Project`
`PATCH /api/projects/{id}` `{name?, domain?, settings?: Partial<ProjectSettings>}` → `Project` (admin+)
`DELETE /api/projects/{id}` → `204` (admin+; the project's Durable Objects erase all of its data)
`POST /api/projects/{id}/tracking-key` → `Project` with a new `public_key` (the old key stops working)
`GET /api/projects/{id}/install-status` → `{installed, events_received, last_event_at, last_url}`
`POST /api/projects/{id}/data/delete` `{visitor_id?, user_id?}` (one is required) → `{status: "completed"|"scheduled", id, sessions_deleted}` — deletes the visitor's sessions, events, replays and heatmap snapshots. Large projects finish in the background. admin+.

```
Project = {
  id, organization_id, name, kind: "web"|"app", domain, public_key, created_at,
  settings: ProjectSettings,
  snippet: string,          // <script> tag to paste
  npm_snippet: string
}
ProjectSettings = {
  replay_enabled: bool, replay_sample_rate: float(0-1), sample_rate: float(0-1),
  capture_clicks: bool, capture_scroll: bool, capture_mousemove: bool, capture_errors: bool,
  capture_performance: bool, mask_all_inputs: bool, mask_all_text: bool,
  mask_selectors: [str], block_selectors: [str], allowed_domains: [str],
  conversion_events: [str], retention_days: int, respect_dnt: bool, require_consent: bool,
  store_ip: bool            // keep the IP address with each session; city and network are kept either way
}
```

## Project resources (saved objects)

`GET|POST /api/projects/{id}/event-definitions` — `{name, display_name?, description?, is_conversion}`; `DELETE /api/projects/{id}/event-definitions/{def_id}`
`GET|POST /api/projects/{id}/funnels` — `{name, steps:[FunnelStep], window_days}`; `GET|PUT|DELETE /api/projects/{id}/funnels/{funnel_id}`
`GET|POST /api/projects/{id}/dashboards` — `{name, widgets:[Widget]}`; `GET|PUT|DELETE /api/projects/{id}/dashboards/{dashboard_id}`

`FunnelStep = {event: str, path?: str, label?: str}` (`$pageview` + `path` matches a page; `path` supports a `*` suffix wildcard)
`Widget = {id, type: "metric"|"timeseries"|"breakdown"|"funnel"|"retention"|"events", title, config: object}`
- metric: `{metric: "visitors"|"sessions"|"pageviews"|"bounce_rate"|"avg_engagement_s"|"conversion_rate"|"crash_free_pct"}`
- timeseries: `{metric: "visitors"|"sessions"|"pageviews"}`
- breakdown: `{dimension: "channel"|"device_type"|"browser"|"os"|"country"|"path"|"city"|"network"|"model"|"os_version"|"language"}`
- funnel: `{funnel_id}`; retention: `{interval}`; events: `{event?}`

## Ingestion: `POST /i`

This is the web tracker's side. Apps add `a` (which app) and `d` (which device) to the first line and have events of their own:
see [app-protocol.md](app-protocol.md), which is also what you need to write a client for anything else.

The body is sent as `text/plain` so browsers send it (including with `navigator.sendBeacon`) without a CORS
preflight. It has two parts:

```
{"k":"if_...","v":"<visitor id>","fs":<first seen ms>,"t":<send time ms>,"tz":"Asia/Kolkata","rs":"<session id>","e":[Event,...]}\n
<replay frames for session rs: [u32 index][u32 length][payload] ..., big-endian, optional>
```

Without replay frames, the JSON may also be spread over several lines.

```
Event = { n: name, u: uuid, t: time ms, s: session id, p?: pageview id, url, r?: referrer, i?: user id,
          nv?: 1 if new visitor, vh?: viewport height, dw?, dh?: document size, pr?: props object }
```

A frame payload is a gzip-compressed JSON array of replay events (format: [replay-format.md](replay-format.md));
if the high bit of the index is set, the payload is plain JSON. Limits: 1 MB body, 300 events, 300 frames, 16 KB of
props per event. Session ids are `<start time in base 36>-<random>`.

Response: `{ok: 1, accepted, config: TrackerConfig, quota?: 1}`, where `TrackerConfig` is `ProjectSettings` without
`allowed_domains`, `conversion_events`, `retention_days` and `store_ip`. Unknown key → `404`; malformed body → `400`; too
large → `413`. Bot user agents, opted-out visitors and pages on hosts outside `allowed_domains` get `accepted: 0`. For apps
the user agent is not checked, and the bundle id counts as the host.

Reserved event names: `$pageview $pageleave $engagement $click $rageclick $deadclick $mousemove $scroll
$form_start $form_submit $form_abandon $exception $resource_error $web_vitals $performance $identify $quickback
$app_open $app_background`.

## Raw data (`/api/data/*`, GET, `project_id` required)

`/api/data/index` → `{epoch, days: ["YYYY-MM-DD", ...], open: [...], today}` — days with data (UTC), and which of
them can still change. `epoch` changes when stored data is rewritten (visitor deletion).

`/api/data/days?days=D1,D2,...` (at most 14) → `{epoch, days: [DayFile]}`
```
DayFile = { day, final: bool, sessions: [SessionRecord], hx: HeatIndex }
HeatIndex = { [path]: { [device]: [clicks, pageviews, has_snapshot 0|1] } }
```
`SessionRecord` is defined in `app/shared/model.ts`. Days that are not final include still-open sessions.

`/api/data/heat?path=/pricing&days=...` → `{path, parts: [{path, d: {[device]: HeatDevice}}]}` — heatmap parts for one
page (one per day, plus unsaved data), merged by the dashboard.

`/api/data/session?id=...&day=YYYY-MM-DD` → `{live: bool, record: SessionRecord, log: [event]}`. `day` is the
session's start day; open sessions are found without it.

`/api/data/replay?id=...&day=YYYY-MM-DD` → `application/octet-stream`: the session's replay frames in the upload
framing above. `404` when the session has no replay.

## Reports (computed in the browser)

The dashboard calls these through `analyticsApi`, `heatmapApi` and `aiApi` in `app/src/api/endpoints.ts`. They are
methods of `Analysis` in `app/src/engine/analysis.ts` and take:

| Param | Meaning |
|---|---|
| date range | `from`, `to` as `YYYY-MM-DD`, inclusive, UTC. Sessions belong to the range by their start time. |
| `filters` | `[{"key": K, "op": "eq"|"neq"|"contains", "value": V}]`. Keys: `device_type, browser, os, country, channel, path, referrer_domain, utm_source, utm_medium, utm_campaign, city, network, model, os_version, language`. Filters select whole sessions. |
| `compare` | include previous-period values (same length, immediately before). |

### Analytics (`analyticsApi` in `app/src/api/endpoints.ts`, all take the date range and filters)

`/analytics/overview` →
```
{ range:{from,to,prev_from,prev_to}, interval:"hour"|"day",
  metrics:{ visitors, sessions, pageviews, avg_engagement_s, pages_per_session, bounce_rate,
            returning_pct, conversion_rate, crash_free_pct }   // each {value: number|null, previous: number|null, change_pct: number|null}
  timeseries:[{date, visitors, sessions, pageviews}], previous_timeseries?: [same, for the period before],
  sources:[{channel, visitors, sessions}], devices:[{device_type, visitors}],
  versions:[{version, visitors}], platforms:[{os, visitors}],      // apps only, else empty
  top_pages:[{path, pageviews, visitors}] }
```
`conversion_rate` uses project `conversion_events` (or event definitions marked conversion); `null` when none.

`/analytics/traffic` → `{channels:[{channel,visitors,sessions,bounce_rate,conversion_rate}], referrers:[{referrer_domain,visitors,sessions}], utm:[{utm_source,utm_medium,utm_campaign,visitors,sessions}], countries:[{country,visitors}], devices:[{device_type,visitors}], browsers:[{browser,visitors}], os:[{os,visitors}], details:{city|network|model|os_version|language: [{value,visitors}]}, landing_pages:[{path,sessions,bounce_rate}], exit_pages:[{path,exits,exit_rate}]}`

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

`/analytics/sessions` (+`page`, `page_size`≤100, `sort`=`start|duration|clicks|errors`, `order`, and session filters `min_duration`, `max_duration`, `visited_path`, `min_clicks`, `has_rage`, `has_dead`, `has_errors`, `has_crash`, `event`, `has_replay`, `visitor_id`) →
`{items:[Session], total, page, page_size}`
```
Session = {session_id, visitor_id, user_id, start, end, duration_s, engaged_s, pageviews, events, clicks,
           rage_clicks, dead_clicks, errors, entry_url, exit_url, entry_path, exit_path, country, device_type, browser, os,
           channel, referrer_domain, has_replay, is_new,
           city, geo: VisitorGeo|null, device: VisitorDevice|null,       // app/shared/model.ts
           app: AppInfo|null, start_ms, crashes}                         // apps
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
{ app: AppHealth | null,         // null for websites
  vitals:{lcp,inp,cls,fcp,ttfb}  // each {p75, good_pct, needs_pct, poor_pct, samples}
  timeseries:[{date,lcp,inp,cls,fcp,ttfb}], by_page:[{path,lcp,inp,cls,fcp,ttfb,samples}],
  by_device:[{device_type,lcp,inp,cls,samples}], by_browser:[{browser,lcp,inp,cls,samples}],
  errors:[{message, source, count, crashes, sessions, last_seen}], failed_resources:[{url, resource_type, count}],
  page_load:[{path, avg_load_ms, avg_dom_ready_ms, avg_ttfb_ms, samples}] }

Health = { sessions, visitors, crash_free_pct, errors, start_p50, start_p90 }   // start_*: ms from launch to the first screen
AppHealth = Health & { crashes, crash_free_users_pct, start_samples, timeseries:[{date, crash_free_pct, start_p50, start_p90}],
                       by_version:[Health & {value}], by_model:[Health & {value}] }
```

### Heatmaps (`heatmapApi`; date range, `path`, `device_type`=`desktop|tablet|mobile`)

`/heatmaps/pages` → `[{path, clicks, pageviews, has_snapshot, scrolls}]` (`scrolls`: someone scrolled it; native apps never report that)
`/heatmaps/clicks` → `{total_clicks, points:[{x, y, doc_w, doc_h, selector, ex, ey, count}], top_elements:[{selector, text, clicks, rage_clicks, dead_clicks, pct}]}`
 — `x,y` page coordinates (px) in the recorded document of width `doc_w`; `ex,ey` ∈[0,1] relative position inside element `selector` (preferred for placement).
`/heatmaps/scrolls` → `{pageviews, avg_fold_px, avg_doc_height, buckets:[{depth_pct, reached_pct}]}` (depth_pct 0..100 step 5)
`/heatmaps/movement` → `{total_points, points:[{x, y, doc_w, count}]}`
`/heatmaps/snapshot` → `{session_id, timestamp, doc_w, doc_h, events:[ReplayEvent]} | 404` — the Meta + Snapshot for the page (plus DOM/style changes in the following 1.5 s) for rendering the page behind the overlay.

### AI (`aiApi`)

`ask({project_id, question, date_from?, date_to?})` →
```
{ mode:"llm"|"rules", model:str|null, answer_markdown,
  facts:[{label, value}], hypotheses:[str],
  evidence:[{tool, args, summary}], charts:[{kind:"bar"|"line", title, x, y, data:[object]}],
  sessions:[{session_id, reason}] }
```
`insights(project_id, from, to)` → `{generated_at, range, insights:[{id, kind, severity:"info"|"warning"|"critical", title, description, metric, current, previous, change_pct, link}]}`
Insight kinds: `traffic_change, conversion_drop, high_abandonment_page, frustration, device_gap, retention_change, error_spike, slow_page, crashes, slow_start`.

`ask` uses two Worker routes:

`GET /api/ai/status` → `{llm: bool, model: str|null}` — whether the server has a model key.
`POST /api/ai/messages` `{project_id, messages: [MessageParam]}` (1–40 messages, user/assistant turns in the Anthropic
Messages format) → `{id, model, content, stop_reason, stop_details}`. The Worker adds the system prompt and tool list
from `app/shared/ai.ts`; the browser runs requested tools with the engine and sends the results back as the next
turn. `404` when no key is configured, `429` past 300 calls per project per day.

## Health

`GET /api/health` → `{status: "ok"}`
