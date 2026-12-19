# InsightFlow replay format (v1)

Source of truth: `sdk/src/replay/types.ts`. Recorder: `sdk/src/replay/record.ts`. Player: `sdk/src/replay/player.ts`
(the dashboard imports it via the `@insightflow/replay` alias). App SDKs write the same format, with pictures or simple
elements instead of a web page: see [Pictures and replay](app-protocol.md#pictures-and-replay).

A recording is a list of events `{ "type": int, "timestamp": epoch_ms, "data": {...} }`. The recorder cuts it into
numbered frames (`sdk/src/replay/frames.ts`), each a gzip-compressed JSON array of events, and the tracker appends
them to its normal upload (`POST /i`, framing in [api-reference.md](api-reference.md#ingestion-post-i)). The server
stores frames without opening them; `GET /api/data/replay` returns them in the same framing, and the dashboard
decompresses them, drops duplicate frame numbers and sorts the events by time.

| type | name | data |
|---|---|---|
| 1 | Meta | `{v: 1, href: origin+pathname, width, height}` — always directly before a Snapshot |
| 2 | Snapshot | `{node: SDocument, scroll: [x, y]}` — full serialisation; node ids restart |
| 3 | Mutation | `{r: [{p, id}], a: [{p, n, node}], t: [{id, x}], at: [{id, k, v}]}` |
| 4 | Pointer | `{p: [[x, y, dt_ms], …]}` — viewport coordinates, `dt` relative to the event timestamp |
| 5 | Click | `{id, x, y}` |
| 6 | Scroll | `{id, x, y}` — `id` of the document node means window scroll |
| 7 | Input | `{id, v?, k?}` — value (masked as configured) or checked state |
| 8 | Viewport | `{width, height}` |
| 9 | Style | `{id, css}` — full stylesheet text after a CSSOM `insertRule` / `deleteRule` |

## Serialised nodes

```
SDocument { id, t: 9,  c: SNode[] }
SDoctype  { id, t: 10, n, p?, s? }
SElement  { id, t: 1,  g: tag, ns?: 1 (SVG), a: {attr: value}, c: SNode[], v?: value, k?: checked, css?: text, sc?: [left, top] }
SText     { id, t: 3,  x: text }
```

## Mutation semantics

Applied in this order: removals (`r`), additions (`a`), text (`t`), attributes (`at`; `v: null` removes).
Additions are emitted in **reverse document order** with `n` = id of the nearest recorded next sibling (null =
append), so every referenced sibling already exists when an addition is applied. A moved node is a removal plus an
addition with fresh ids.

## Privacy (enforced by the recorder, before upload)

- `<script>`, `<noscript>`, `<template>`, preload links, comments and every `on*` attribute are never recorded;
  `javascript:` URLs are dropped.
- Form values: masked (`*` × length, max 32) when `maskAllInputs` (default) — and always for password, email, tel,
  `autocomplete="cc-*" | password | one-time-code`, and names/ids containing pass/card/cvv/cvc/iban/ssn.
- Text inside `maskTextSelector` (`[data-if-mask]`, `.if-mask`, custom; `*` = all) is replaced by `*` keeping spaces.
- Elements matching `blockSelector` (`[data-if-block]`, `.if-block`, custom) become an empty placeholder of the same
  size; their content and later changes are never read.

## Fidelity notes

Relative URLs (`src`, `href`, `srcset`, `poster`, `url()` in styles) are made absolute. Same-origin stylesheets are
inlined from the CSSOM (so CSS-in-JS works); cross-origin ones stay as links. Not reproduced: shadow DOM, canvas /
WebGL pixels, cross-origin iframe content, `:hover` state, value changes made without an input/change event.
