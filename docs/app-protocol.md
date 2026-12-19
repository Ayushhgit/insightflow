# App SDK contract

InsightFlow tracks apps the same way it tracks websites: an SDK inside the app batches events and posts them to
`POST /i`. This document is the contract every app SDK follows (React Native, Flutter, Android, iOS, and the web
tracker when it runs inside Electron, Tauri, Capacitor or Cordova). It is also all you need to connect a platform
that has no SDK yet: see [Minimal integration](#minimal-integration).

Server side: `app/worker/ingest.ts`, `app/worker/do/sessionize.ts`. Data model: `app/shared/model.ts`.

## Upload

`POST {apiHost}/i` with `Content-Type: text/plain`. No authentication header: the project's public key is in the body.

Line 1 is JSON, ended by `\n`. Replay frames may follow (see [Pictures and replay](#pictures-and-replay)); without them, the
JSON may also span several lines.

```json
{
  "k": "if_xxxxxxxxxxxxxxxxxxxxxxxx",
  "v": "6f0c1c0e-6f0e-4b57-9a30-0f5b7c0f5a11",
  "fs": 1765432100000,
  "t": 1765432109999,
  "tz": "Asia/Kolkata",
  "a": { "pl": "android", "id": "com.example.shop", "v": "2.4.1", "b": "241", "fw": "flutter", "sdk": "0.1.0", "in": "com.android.vending" },
  "d": { "mf": "Google", "mdl": "Pixel 8", "osv": "15", "ff": "phone", "sc": "412x915", "vn": 3 },
  "rs": "mj10oyeg-1f2e3d4c5b6a",
  "e": [
    { "u": "0d3b…", "n": "$pageview", "t": 1765432105000, "s": "mj10oyeg-1f2e3d4c5b6a", "p": "a81b…",
      "url": "app://com.example.shop/Product%20details", "vh": 915, "dh": 915, "dw": 412, "nv": 1, "pr": {} }
  ]
}
```

| head | meaning |
|---|---|
| `k` | project public key |
| `v` | visitor id: random UUID made on first launch and kept on the device |
| `fs` | when this install was first seen, epoch ms |
| `t` | time of sending, epoch ms by the device clock (the server corrects clocks that are more than 2 minutes off) |
| `tz` | IANA timezone |
| `a` | app info. **Its presence marks the upload as coming from an app** |
| `d` | device details |
| `rs` | session id of the replay frames after the first line |
| `e` | events, oldest first |

`a`: `pl` platform (`android`, `ios`, `macos`, `windows`, `linux`, `tvos`, `web`; required), `id` bundle id or package
name, `v` app version, `b` build number, `fw` framework (`react-native`, `flutter`, `android`, `ios`, `electron`,
`tauri`, `capacitor`, `cordova`, or any short name), `sdk` SDK version, `in` installer package or store.

`d` (all optional, first value seen per session wins): `mf` manufacturer, `mdl` model (an Apple identifier such as
`iPhone16,1` is shown by its name), `osv` OS version, `api` Android API
level, `ff` form factor (`phone`, `tablet`, `desktop`, `tv`), `sc` screen `"412x915"` in logical px, `vp` window size, `dpr`
pixel ratio, `fsz` font scale, `cd` colour depth, `cpu` cores, `mem` RAM in GB, `arch` CPU architecture, `gpu`, `gv`, `tp` touch
points, `ln` locale, `lns` preferred locales (comma separated), `tz`, `cs` `dark` or `light`, `rm` 1 when reduced motion is on, `net`
(`wifi`, `cellular`, `ethernet`, `vpn`, `none`), `car` mobile carrier, `bt` battery percent, `bc` 1 when charging, `emu` 1 on an
emulator or simulator, `vn` visit number of this install. Never send advertising ids, contacts, precise GPS
location or anything that needs a permission prompt.

Event fields: `u` unique id (the server drops repeats, so a retried upload is safe), `n` name, `t` epoch ms, `s` session id,
`p` screen-view id, `i` your own user id after `identify`, `url`, `r` referrer (screen views only), `dw`/`dh` window
width/height in logical px, `vh` same as `dh`, `nv` 1 during the install's first session, `pr` properties.

Limits: body 1 MB, 300 events (send at most 100), 300 frames, 16 KB of JSON properties per event, 200 characters per
event name. Ids match `^[A-Za-z0-9_.:-]{8,64}$`.

### Response

`200 {"ok":1,"accepted":1,"config":{…}}`, plus `"quota":1` when the monthly quota is used up.

| response | do this |
|---|---|
| 200 | drop the batch; apply and cache `config` |
| 200 with `quota` | also stop uploading for an hour |
| 404 | unknown key: stop tracking until the next launch |
| 413 | drop the replay frames of this batch, keep the events |
| other 4xx | drop the batch |
| 429, 5xx, network error | keep the batch, retry after 2, 4, 8 … 120 seconds |

`config` holds the project's settings: `replay_enabled`, `replay_sample_rate`, `sample_rate`, `capture_clicks`,
`capture_errors`, `capture_performance`, `mask_all_inputs`, `mask_all_text`, `require_consent` (others are for the web
tracker). The stricter of the app's own options and the project settings wins. On a first launch, ask for the config
with an upload that has only `k`, `t` and `e: []` **before** sending anything about the visitor; later launches use the
cached copy if it is younger than 24 hours. If the request fails, start with the defaults.

## Screens

A screen is sent as a URL: `app://{bundle id}/{screen name}`, percent-encoded per segment. The dashboard shows the name
("Product details"). Use the name of the screen, not its data: `/user/[id]` or `UserProfile`, never `/user/8231`.

Deep links and campaigns: put `utm_source`, `utm_medium`, `utm_campaign` on the URL of the first screen view, and
what opened the app in `r` (a web URL, or `android-app://com.whatsapp`). That fills the traffic source.

Links that open an app often carry sign-in tokens, so clean every URL before sending it (`url`, `r`, `link`): drop the fragment,
keep only `utm_*` query parameters, and replace path segments of 20 or more characters that contain a digit with `[redacted]`.

## Sessions and time

- Session id: `{start ms in base 36}-{12 random hex chars}`. The server reads the start time from it.
- A new session starts after 30 minutes without activity (including time in the background), after 24 hours, or after
  `reset()`. Every new session begins with `$app_open`, then a `$pageview` of the current screen.
- An SDK needs a moment to get ready, and the app is in use meanwhile. Keep what happens with its own time. The session, and
  its `$app_open`, begin no later than the first screen.
- Only time with the app in the foreground counts. Nothing is counted while it is in the background.

## Events

| event | when | properties |
|---|---|---|
| `$app_open` | process start, and every return to the foreground | `cold` true on process start, `start_ms` time from process start to the first drawn screen (cold only), `link` the URL that opened the app |
| `$app_background` | the app leaves the foreground | |
| `$pageview` | a screen is shown | extra route params, if any |
| `$engagement` | every 15 s in the foreground, and on leaving it | `engaged_ms` foreground time since the last report |
| `$pageleave` | a screen is replaced | `engaged_ms` since the last report, `total_engaged_ms`, `duration_ms` (foreground time on the screen) |
| `$click` | a tap (finger moved less than 10 px, lifted within 500 ms) | `x`, `y` in the window, `ex`, `ey` position inside the element 0..1, `selector`, `text`, `tag` |
| `$rageclick` | 3 or more taps within 1 s and 30 px, reported once when the burst ends | same, plus `clicks` |
| `$deadclick` | optional: a tap on something tappable that changed nothing within 1 s | same as `$click` |
| `$exception` | uncaught error or crash, or `captureError()` for one the app caught | `message`, `source` (file and line), `stack` (max 2000 characters), `fatal` true when it ended the process |
| `$identify` | `identify()` | traits |
| any other name | `track()` | yours |

Order when the user moves on: `$pageleave` of the old screen, then `$pageview` of the new one. Going to the background:
`$engagement`, `$app_background`, then upload at once. A screen that is still open when the app goes to the background is
not "left"; it continues when the user comes back in the same session.

Showing the screen that is already showing (same name and same parameters) is not a new screen view.

### Tap targets

`selector` groups taps on the same control, so it must be stable across launches: the developer's own id when there is
one (`#login_button`), otherwise type and label (`Button "Add to cart"`). An SDK that draws screens as elements sends a CSS
selector that matches the drawn element (`#login_button`, `[aria-label="Add to cart"]`). `text` is what the user sees on it: white space
collapsed, `[^\s@]+@[^\s@]+` replaced by `[email]`, runs of 6 or more digits by `[number]`, at most 60 characters. Never read
the content of text inputs. Taps inside masked or blocked views, and all taps when `mask_all_text` is on, are sent without
`text` and with a selector that has no label.

The target is the nearest view around the touch point that reacts to taps; if there is none, the deepest view there.

## Delivery

Upload at launch, then every 15 seconds while there is something to send, at 100 queued events, and when the app goes to the
background. Keep unsent events on the device (at most 500, at most 3 days old: the server re-dates anything older) and
send them on the next launch. Never block the main thread on the network or the disk, and never throw into the app.

A crash report must survive the crash: write it to disk before handing over to the previous crash handler. That includes
crashes before the SDK was ready, for example in the very first screen. The next launch then reports that start as well, with
the times of back then: `$app_open` with `cold`, and `$exception` with `fatal`.

## Sampling

`unit(s)` is the 32-bit FNV-1a hash of the string divided by 4294967295 (offset basis 2166136261, prime 16777619, one
step per character; ids are ASCII). An install is tracked when `unit(visitor id) < sample_rate`. A session is recorded when
`replay_enabled` is on and `unit(session id + ":replay") < replay_sample_rate`.

## Consent and opting out

With `requireConsent` (option or project setting) nothing is stored on the device or sent until `setConsent(true)`, crashes
included. `setConsent(false)` stops tracking and deletes the queue; the choice is remembered. Calls made while waiting are
kept in memory and sent after consent. When that took longer than a minute, they count from the moment consent was given.

## Pictures and replay

Heatmaps need a picture of each screen, and session replay is a sequence of such pictures plus the touches. Both use the
replay format of the web tracker ([replay-format.md](replay-format.md)), appended to the upload as frames:

`[u32 index][u32 length][payload]`, big-endian. The payload is a JSON array of replay events, gzip-compressed, or plain
JSON when the high bit of `index` is set. `index` counts up from 0 within a session, and goes on counting when the app is
restarted during the session: the dashboard drops repeated numbers. Gaps do no harm, so after a restart skip ahead of the
last number you saved.

Two ways to draw a screen:

- **Elements** (React Native, web): the view tree as positioned `<div>`s.
- **Image** (Android, iOS, Flutter): a screenshot at logical resolution, at most 480 px wide, as WebP or JPEG at about
  50% quality, in a fixed document:

```json
[ { "type": 1, "timestamp": 1765432105400, "data": { "v": 1, "href": "app://com.example.shop/Cart", "width": 412, "height": 915 } },
  { "type": 2, "timestamp": 1765432105400, "data": { "scroll": [0, 0], "node": { "id": 1, "t": 9, "c": [
    { "id": 2, "t": 1, "g": "html", "a": {}, "c": [
      { "id": 3, "t": 1, "g": "head", "a": {}, "c": [] },
      { "id": 4, "t": 1, "g": "body", "a": { "style": "margin:0;background:#000" }, "c": [
        { "id": 5, "t": 1, "g": "img", "a": { "src": "data:image/webp;base64,…", "style": "display:block;width:412px;height:915px" }, "c": [] } ] } ] } ] } } } ]
```

The next picture of the same screen is a Mutation that swaps the image:
`{ "type": 3, "timestamp": …, "data": { "r": [], "a": [], "t": [], "at": [ { "id": 5, "k": "src", "v": "data:…" } ] } }`.
A new screen, a new session or a rotated window starts with Meta and Snapshot again.

Touches: `{ "type": 5, "data": { "id": 5, "x": 206, "y": 640 } }` for a tap, and
`{ "type": 4, "data": { "p": [[x, y, ms after timestamp], …] } }` for a drag, sampled every 100 ms.

When to take a picture: 400 ms after a screen appears, 350 ms after a tap, once a second while a finger is down or content is
moving, and once more when it settles. Never more than two a second, and none when nothing changed. Stop recording a
session after 8 MB.

Before a picture leaves the device, cover with solid blocks: every text input that has content, password fields always,
views the developer marked as masked or blocked, and all text when `mask_all_text` is on. Do not capture windows the
system protects (`FLAG_SECURE`).

Which sessions to record: see [Sampling](#sampling).

## API

The same names on every platform, in the platform's own style: `start(projectId, apiHost, options)`, `screen(name, props)`,
`track(event, props)`, `identify(userId, traits)`, `captureError(error, props)`, `reset()` on sign-out, `setConsent(granted)`,
`flush()`, and a way to mark views as masked (drawn as a solid block, taps without label) or blocked (the same, and nothing
inside is ever read). Calls made before the SDK is ready are queued; after consent is refused they do nothing.

## Minimal integration

Any language that can send an HTTP request can report visits. One launch with one screen:

```bash
curl https://YOUR_INSIGHTFLOW_HOST/i -H 'Content-Type: text/plain' --data-binary @- <<'EOF'
{"k":"if_xxxxxxxxxxxxxxxxxxxxxxxx","v":"6f0c1c0e-6f0e-4b57-9a30-0f5b7c0f5a11","t":1765432109999,"a":{"pl":"windows","id":"com.example.tool","v":"1.0.0"},"e":[{"u":"a3c1e0f2-0001","n":"$pageview","t":1765432109000,"s":"mj10oyeg-1f2e3d4c5b6a","p":"view-0001","url":"app://com.example.tool/Main"}]}
EOF
```

Send `$engagement` with `engaged_ms` while the app is in use, and you have who came, from where, on what device and for how
long. The IP address, city and network come from the connection; there is nothing to send for them.
