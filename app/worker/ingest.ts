/**
 * POST /i: the tracker upload endpoint.
 *
 * Body (text/plain, so browsers send it without a CORS preflight):
 *   line 1:  JSON  { k, v, fs?, t, tz?, rs?, e: [event, ...] }
 *   then:    replay frames for session `rs`, each [u32 index][u32 length][gzip bytes] (big-endian)
 *
 * The Worker validates and enriches; the project's Durable Object does the rest. The response carries the project's
 * tracker settings, so the tracker needs no separate config request.
 */
import { DAY_MS, trackerConfig, type Props } from "../shared/model";
import { hostAllowed, parsePageUrl, parseUA, trafficSource } from "./enrich";
import type { CleanEvent, IngestBatch } from "./do/types";
import { projectByKey, projectStub } from "./projects-cache";
import { TZ_COUNTRY } from "./tz-country";

const MAX_BODY = 1024 * 1024;
const MAX_EVENTS = 300;
const MAX_FRAMES = 300;
const MAX_FUTURE_MS = 10 * 60_000;
const MAX_PAST_MS = 3 * DAY_MS;
const MAX_PROPS_BYTES = 16 * 1024;
/** Client clocks more than this far off are corrected using the upload's send time. */
const SKEW_MS = 2 * 60_000;
const ID_RE = /^[A-Za-z0-9_.:-]{8,64}$/;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

const clampInt = (v: unknown, hi = 1_000_000): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(hi, Math.round(n))) : 0;
};

/** Session ids start with the session's start time in base 36, then "-" and random characters. */
export function sessionStart(sid: string): number | null {
  const dash = sid.indexOf("-");
  if (dash < 6 || dash > 11) return null;
  const ms = parseInt(sid.slice(0, dash), 36);
  return Number.isFinite(ms) && ms > 1.5e12 && ms < 4e12 ? ms : null;
}

/** Counts replay frames; returns -1 if the framing is broken. */
export function countFrames(data: Uint8Array): number {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let o = 0;
  let n = 0;
  while (o < data.byteLength) {
    if (o + 8 > data.byteLength) return -1;
    const len = view.getUint32(o + 4);
    o += 8 + len;
    if (o > data.byteLength || ++n > MAX_FRAMES) return -1;
  }
  return n;
}

function country(req: Request, tz: unknown): string {
  const cf = (req as Request & { cf?: { country?: string } }).cf;
  const c = (cf?.country ?? req.headers.get("cf-ipcountry") ?? "").toUpperCase();
  if (c.length === 2 && c !== "XX" && c !== "T1") return c;
  return typeof tz === "string" ? (TZ_COUNTRY[tz] ?? "") : "";
}

export async function handleIngest(req: Request, env: Env): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return reply({ detail: "Method not allowed" }, 405);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return reply({ detail: "Payload too large" }, 413);

  const body = new Uint8Array(await req.arrayBuffer());
  if (body.byteLength > MAX_BODY) return reply({ detail: "Payload too large" }, 413);
  const nl = body.indexOf(10);
  let head: Record<string, unknown>;
  try {
    head = JSON.parse(new TextDecoder().decode(nl < 0 ? body : body.subarray(0, nl)));
  } catch {
    return reply({ detail: "Invalid payload" }, 400);
  }
  if (!head || typeof head !== "object") return reply({ detail: "Invalid payload" }, 400);

  const key = typeof head.k === "string" ? head.k : "";
  const project = key ? await projectByKey(env, key) : null;
  if (!project) return reply({ detail: "Unknown project key" }, 404);
  const settings = project.settings;
  const config = trackerConfig(settings);

  const ua = parseUA(req.headers.get("user-agent") ?? "");
  const optedOut = settings.respect_dnt && (req.headers.get("dnt") === "1" || req.headers.get("sec-gpc") === "1");
  const vid = typeof head.v === "string" && ID_RE.test(head.v) ? head.v : null;
  if (ua.bot || optedOut || !vid) return reply({ ok: 1, accepted: 0, config });

  const now = Date.now();
  const sent = typeof head.t === "number" ? head.t : now;
  const offset = Math.abs(now - sent) > SKEW_MS ? now - sent : 0;
  const rawEvents = Array.isArray(head.e) ? head.e.slice(0, MAX_EVENTS) : [];

  const events: CleanEvent[] = [];
  for (const raw of rawEvents) {
    if (!raw || typeof raw !== "object") continue;
    const e = raw as Record<string, unknown>;
    const uuid = typeof e.u === "string" && ID_RE.test(e.u) ? e.u : null;
    const sid = typeof e.s === "string" && ID_RE.test(e.s) ? e.s : null;
    const name = typeof e.n === "string" ? e.n.trim() : "";
    const url = typeof e.url === "string" ? e.url.slice(0, 4096) : "";
    if (!uuid || !sid || !name || name.length > 200 || !/^https?:\/\//i.test(url)) continue;
    const u = parsePageUrl(url);
    if (!hostAllowed(u.host, settings.allowed_domains)) continue;

    let ts = (typeof e.t === "number" && Number.isFinite(e.t) ? e.t : now) + offset;
    if (ts > now + MAX_FUTURE_MS || ts < now - MAX_PAST_MS) ts = now;
    const ss0 = sessionStart(sid);

    let props: Props | null = null;
    if (e.pr && typeof e.pr === "object" && !Array.isArray(e.pr)) {
      props = JSON.stringify(e.pr).length <= MAX_PROPS_BYTES ? (e.pr as Props) : { _truncated: true };
    }
    const ev: CleanEvent = {
      uuid,
      name,
      ts,
      vid,
      sid,
      pvid: typeof e.p === "string" && e.p.length <= 64 ? e.p : null,
      uid: typeof e.i === "string" && e.i ? e.i.slice(0, 200) : null,
      url,
      path: u.path,
      vh: clampInt(e.vh),
      dh: clampInt(e.dh, 10_000_000),
      dw: clampInt(e.dw),
      nv: e.nv === true || e.nv === 1,
      ss: ss0 === null ? null : ss0 + offset,
      props,
    };
    if (name === "$pageview") ev.src = trafficSource(url, typeof e.r === "string" ? e.r.slice(0, 4096) : "");
    events.push(ev);
  }

  let replay: IngestBatch["replay"] = null;
  const rs = typeof head.rs === "string" && ID_RE.test(head.rs) ? head.rs : null;
  if (rs && nl >= 0 && nl + 1 < body.byteLength && settings.replay_enabled) {
    const data = body.slice(nl + 1);
    const frames = countFrames(data);
    if (frames > 0) {
      const ss0 = sessionStart(rs);
      replay = { sid: rs, ss: ss0 === null ? null : ss0 + offset, data, frames };
    }
  }

  if (!events.length && !replay) return reply({ ok: 1, accepted: 0, config });

  const fs = typeof head.fs === "number" && Number.isFinite(head.fs) ? head.fs + offset : null;
  const batch: IngestBatch = {
    cfg: { projectId: project.id, settings, quota: project.quota },
    events,
    ua: { browser: ua.browser, os: ua.os, device: ua.device },
    country: country(req, head.tz),
    firstSeen: fs !== null && fs > 1.5e12 && fs <= now + MAX_FUTURE_MS ? fs : null,
    replay,
  };
  const res = await projectStub(env, project.id).ingest(batch);
  return reply({ ok: 1, accepted: res.accepted, config: trackerConfig(res.settings), ...(res.quotaExceeded ? { quota: 1 } : {}) });
}
