/**
 * POST /i: the upload endpoint of the web tracker and the app SDKs.
 *
 * Body (text/plain, so browsers send it without a CORS preflight):
 *   line 1:  JSON  { k, v, fs?, t, tz?, a?, d?, rs?, e: [event, ...] }
 *   then:    replay frames for session `rs`, each [u32 index][u32 length][gzip bytes] (big-endian)
 *
 * `a` (app info) marks an upload from an app; see docs/app-protocol.md.
 *
 * The Worker validates and enriches; the project's Durable Object does the rest. The response carries the project's
 * tracker settings, so the tracker needs no separate config request.
 */
import { DAY_MS, isAppUrl, trackerConfig, type AppInfo, type DeviceType, type Props, type VisitorDevice, type VisitorGeo } from "../shared/model";
import { hostAllowed, isHostingNetwork, parsePageUrl, parseUA, trafficSource, type UAInfo } from "./enrich";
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

type CfProps = {
  city?: string;
  region?: string;
  postalCode?: string;
  latitude?: string;
  longitude?: string;
  timezone?: string;
  asn?: number;
  asOrganization?: string;
  continent?: string;
};

const str = (v: unknown, max: number): string | undefined => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
const numIn = (v: unknown, lo: number, hi: number): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= lo && n <= hi ? n : undefined;
};
const drop = <T extends object>(o: T): T => {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
  return o;
};

/** IP address, city-level location and network, from Cloudflare's lookup of the connecting IP. */
export function visitorGeo(req: Request, storeIp: boolean): VisitorGeo {
  const cf = ((req as Request & { cf?: CfProps }).cf ?? {}) as CfProps;
  const isp = str(cf.asOrganization, 120);
  const la = numIn(cf.latitude, -90, 90);
  const lo = numIn(cf.longitude, -180, 180);
  return drop<VisitorGeo>({
    ip: storeIp ? str(req.headers.get("cf-connecting-ip"), 45) : undefined,
    ci: str(cf.city, 100),
    rg: str(cf.region, 100),
    pc: str(cf.postalCode, 20),
    la: la === undefined ? undefined : Math.round(la * 1000) / 1000,
    lo: lo === undefined ? undefined : Math.round(lo * 1000) / 1000,
    tz: str(cf.timezone, 64),
    isp,
    asn: numIn(cf.asn, 1, 4_294_967_295),
    ct: str(cf.continent, 4),
    dc: isp && isHostingNetwork(isp) ? 1 : undefined,
  });
}

/** App info of an upload from an app SDK; null for the web tracker. */
export function appInfo(raw: unknown): AppInfo | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const a = raw as Record<string, unknown>;
  const pl = str(a.pl, 20)?.toLowerCase();
  if (!pl || !/^[a-z0-9_-]+$/.test(pl)) return null;
  return drop<AppInfo>({
    pl,
    id: str(a.id, 253)?.toLowerCase(),
    v: str(a.v, 60),
    b: str(a.b, 60),
    fw: str(a.fw, 40)?.toLowerCase(),
    sdk: str(a.sdk, 40),
    in: str(a.in, 120),
  });
}

/** OS names as the dashboard groups them. */
const PLATFORM_OS: Record<string, string> = {
  android: "Android",
  ios: "iOS",
  macos: "Mac OS X",
  windows: "Windows",
  linux: "Linux",
  tvos: "tvOS",
};

/** An app reports its platform itself: the user agent of its HTTP client says nothing useful. */
export function appAgent(app: AppInfo, device: VisitorDevice | null, ua: UAInfo): IngestBatch["ua"] {
  const ff = device?.ff;
  let type: DeviceType;
  if (ff === "phone") type = "mobile";
  else if (ff === "tablet") type = "tablet";
  else if (ff === "desktop" || ff === "tv") type = "desktop";
  else if (app.pl === "android" || app.pl === "ios") type = /ipad|tablet/i.test(device?.mdl ?? "") ? "tablet" : "mobile";
  else type = app.pl === "web" ? ua.device : "desktop";
  return { browser: app.v ?? "", os: PLATFORM_OS[app.pl] ?? (app.pl === "web" ? ua.os : app.pl), device: type };
}

/** Device details from the tracker (untrusted: every field checked and capped), plus versions from the user agent. */
export function visitorDevice(raw: unknown, ua: UAInfo): VisitorDevice | null {
  const d = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const size = (v: unknown) => (typeof v === "string" && /^\d{1,5}x\d{1,5}$/.test(v) ? v : undefined);
  const out = drop<VisitorDevice>({
    sc: size(d.sc),
    vp: size(d.vp),
    dpr: numIn(d.dpr, 0.1, 10),
    cd: numIn(d.cd, 1, 64),
    gpu: str(d.gpu, 160),
    gv: str(d.gv, 80),
    cpu: numIn(d.cpu, 1, 1024),
    mem: numIn(d.mem, 0.1, 4096),
    tp: numIn(d.tp, 0, 64),
    ln: str(d.ln, 35),
    lns: str(d.lns, 200),
    tz: str(d.tz, 64),
    cs: d.cs === "dark" || d.cs === "light" ? d.cs : undefined,
    rm: d.rm === 1 ? 1 : undefined,
    net: str(d.net, 10),
    dl: numIn(d.dl, 0, 100_000),
    rtt: numIn(d.rtt, 0, 100_000),
    sd: d.sd === 1 ? 1 : undefined,
    mdl: str(d.mdl, 80) ?? str(ua.model, 80),
    osv: str(d.osv, 40),
    arch: str(d.arch, 40),
    bv: str(d.bv, 80),
    vn: numIn(d.vn, 1, 1_000_000),
    ck: d.ck === 0 || d.ck === 1 ? d.ck : undefined,
    ubv: ua.browserVersion || undefined,
    uosv: ua.osVersion || undefined,
    mf: str(d.mf, 60),
    api: numIn(d.api, 1, 1000),
    ff: typeof d.ff === "string" && /^(phone|tablet|desktop|tv)$/.test(d.ff) ? d.ff : undefined,
    fsz: numIn(d.fsz, 0.1, 10),
    car: str(d.car, 60),
    bt: numIn(d.bt, 0, 100),
    bc: d.bc === 1 ? 1 : undefined,
    emu: d.emu === 1 ? 1 : undefined,
  });
  return Object.keys(out).length ? out : null;
}

export async function handleIngest(req: Request, env: Env): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return reply({ detail: "Method not allowed" }, 405);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return reply({ detail: "Payload too large" }, 413);

  const body = new Uint8Array(await req.arrayBuffer());
  if (body.byteLength > MAX_BODY) return reply({ detail: "Payload too large" }, 413);
  const text = new TextDecoder();
  let nl = body.indexOf(10);
  let head: Record<string, unknown>;
  try {
    head = JSON.parse(text.decode(nl < 0 ? body : body.subarray(0, nl)));
  } catch {
    // Written by hand, the JSON may take several lines. Then no frames follow it.
    try {
      head = JSON.parse(text.decode(body));
      nl = -1;
    } catch {
      return reply({ detail: "Invalid payload" }, 400);
    }
  }
  if (!head || typeof head !== "object") return reply({ detail: "Invalid payload" }, 400);

  const key = typeof head.k === "string" ? head.k : "";
  const project = key ? await projectByKey(env, key) : null;
  if (!project) return reply({ detail: "Unknown project key" }, 404);
  const settings = project.settings;
  const config = trackerConfig(settings);

  const ua = parseUA(req.headers.get("user-agent") ?? "");
  const app = appInfo(head.a);
  // Crawlers and Do Not Track are browser matters; an app's HTTP client may well be called "SomethingBot/1.0".
  const skip = !app && (ua.bot || (settings.respect_dnt && (req.headers.get("dnt") === "1" || req.headers.get("sec-gpc") === "1")));
  const vid = typeof head.v === "string" && ID_RE.test(head.v) ? head.v : null;
  if (skip || !vid) return reply({ ok: 1, accepted: 0, config });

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
    if (!uuid || !sid || !name || name.length > 200 || !(/^https?:\/\//i.test(url) || (app && isAppUrl(url)))) continue;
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
  const device = visitorDevice(head.d, ua);
  // An app built with web technology has a browser's user agent, but people don't think of it as a browser.
  if (app && app.pl !== "web" && device) delete device.ubv;
  const batch: IngestBatch = {
    cfg: { projectId: project.id, settings, quota: project.quota },
    events,
    ua: app ? appAgent(app, device, ua) : { browser: ua.browser, os: ua.os, device: ua.device },
    country: country(req, head.tz),
    geo: visitorGeo(req, settings.store_ip !== false),
    device,
    app,
    firstSeen: fs !== null && fs > 1.5e12 && fs <= now + MAX_FUTURE_MS ? fs : null,
    replay,
  };
  const res = await projectStub(env, project.id).ingest(batch);
  return reply({ ok: 1, accepted: res.accepted, config: trackerConfig(res.settings), ...(res.quotaExceeded ? { quota: 1 } : {}) });
}
