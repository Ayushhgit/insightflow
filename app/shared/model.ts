/**
 * Data model shared by the Worker (which builds these records) and the dashboard engine (which reads them).
 * See docs/architecture.md. Keys are short because a busy day holds thousands of session records.
 */

export type DeviceType = "desktop" | "tablet" | "mobile";
export type Props = Record<string, unknown>;
/** What a project tracks: a website (web tracker) or an app (app SDKs, docs/app-protocol.md). */
export type ProjectKind = "web" | "app";

/** One pageview (in an app: one screen view) inside a session. */
export interface PageView {
  /** Path, normalised (no trailing slash, max 1024 chars). App screens are "/" + the screen name. */
  p: string;
  /** Milliseconds from session start to this pageview. */
  t: number;
  /** Time on page in ms (pageleave duration, or until the next pageview). */
  d: number;
  /** Engaged ms on this page (visible tab + recent input). */
  en: number;
  /** Max scroll depth, percent 0..100. */
  sc: number;
  /** Viewport height (the fold) and document height, px. */
  vh?: number;
  dh?: number;
  /** Web Vitals: lcp/inp/fcp/ttfb in ms, cls unitless. */
  v?: Partial<Record<VitalKey, number>>;
  /** Navigation timing: [load_ms, dom_ready_ms, ttfb_ms]. */
  ld?: [number, number, number];
}

export type VitalKey = "lcp" | "inp" | "cls" | "fcp" | "ttfb";

/** [offset ms from session start, event name, pageview index (-1 if none)] */
export type TimelineEntry = [number, string, number];
/** [offset ms, custom event name, props or null] */
export type CustomEvent = [number, string, Props | null];
/** [selector, label text, pageview index, kind: "r" rage | "d" dead] */
export type ElementHit = [string, string, number, "r" | "d"];
/** [form id, pageview index, submitted 0|1] */
export type FormUse = [string, number, 0 | 1];

export interface SessionCounters {
  /** All events received for the session (after dedupe). */
  ev: number;
  clk: number;
  rage: number;
  dead: number;
  err: number;
  qb: number;
}

export interface SessionRecord {
  id: string;
  /** Visitor id (first-party, random). */
  vid: string;
  /** Identified user id, if the site called identify(). */
  uid: string | null;
  /** Start / end, epoch ms. */
  s: number;
  e: number;
  /** Engaged ms, summed over pageviews. */
  en: number;
  /** 1 when this was the visitor's first session. */
  nw: 0 | 1;
  /** Visitor's first-seen time (epoch ms), reported by the tracker; used for retention cohorts. */
  fs: number;
  /**
   * Country (ISO-2), device, browser (in an app: the app version), OS, channel, referrer domain, UTM
   * source/medium/campaign. "" when unknown.
   */
  co: string;
  dv: DeviceType;
  br: string;
  os: string;
  ch: string;
  rf: string;
  us: string;
  um: string;
  uc: string;
  /** Entry and exit URL (sensitive params already removed by the tracker). */
  eu: string;
  xu: string;
  /** Number of stored replay frames (0 = no replay). */
  rp: number;
  pv: PageView[];
  /** Ordered timeline of meaningful events (no mouse moves / heartbeats). Capped at TIMELINE_CAP. */
  ev: TimelineEntry[];
  x: CustomEvent[];
  /** Errors: [message, source, 1 when it ended the app]. */
  er: ([string, string] | [string, string, 1])[];
  /** Failed resources: [url, type]. */
  rs: [string, string][];
  el: ElementHit[];
  fm: FormUse[];
  n: SessionCounters;
  /** Where the visit came from (Cloudflare's IP lookup). Missing on sessions recorded before Dec 2026. */
  gx?: VisitorGeo;
  /** Device details reported by the tracker, plus versions parsed from the user agent. */
  dx?: VisitorDevice;
  /** Set on app sessions only. */
  ax?: AppInfo;
  /** App sessions: ms from process start to the first drawn screen (first cold start in the session). */
  st?: number;
  /** App sessions: how often the app crashed. */
  cr?: number;
}

/** The app a session was recorded in. Keys match the upload's `a` object (docs/app-protocol.md). */
export interface AppInfo {
  /** Platform: android, ios, macos, windows, linux, tvos, web. */
  pl: string;
  /** Bundle id or package name. */
  id?: string;
  /** App version and build number. */
  v?: string;
  b?: string;
  /** Framework (react-native, flutter, android, ios, electron...) and SDK version. */
  fw?: string;
  sdk?: string;
  /** Installer package or store (com.android.vending, testflight...). */
  in?: string;
}

/** IP-based location and network. City-level at best; coordinates are the city's, not the visitor's. */
export interface VisitorGeo {
  /** IP address; omitted when the site turns "Store IP addresses" off. */
  ip?: string;
  ci?: string;
  rg?: string;
  pc?: string;
  la?: number;
  lo?: number;
  tz?: string;
  /** ISP / network owner and its AS number. */
  isp?: string;
  asn?: number;
  /** Continent code. */
  ct?: string;
  /** 1 when the network looks like a hosting provider, cloud or VPN. */
  dc?: 1;
}

/**
 * Device details. Keys match the tracker's DeviceInfo (sdk/src/device.ts) and the app SDKs' `d` object
 * (docs/app-protocol.md); `ubv` / `uosv` come from the user agent.
 */
export interface VisitorDevice {
  sc?: string;
  vp?: string;
  dpr?: number;
  cd?: number;
  gpu?: string;
  gv?: string;
  cpu?: number;
  mem?: number;
  tp?: number;
  ln?: string;
  lns?: string;
  tz?: string;
  cs?: string;
  rm?: 1;
  net?: string;
  dl?: number;
  rtt?: number;
  sd?: 1;
  mdl?: string;
  osv?: string;
  arch?: string;
  bv?: string;
  vn?: number;
  ck?: 0 | 1;
  ubv?: string;
  uosv?: string;
  /** App SDKs only: manufacturer, Android API level, form factor, font scale, carrier, battery %, charging, emulator. */
  mf?: string;
  api?: number;
  ff?: string;
  fsz?: number;
  car?: string;
  bt?: number;
  bc?: 1;
  emu?: 1;
}

export const TIMELINE_CAP = 500;
export const CUSTOM_EVENT_CAP = 200;
export const LIST_CAP = 50;
export const SESSION_IDLE_MS = 30 * 60 * 1000;
export const SESSION_MAX_MS = 24 * 60 * 60 * 1000;

/** Event kept in a session's detail log (session page timeline). */
export interface LogEvent {
  uuid: string;
  timestamp: number;
  event: string;
  path: string | null;
  url: string | null;
  props: Props | null;
}

// ------------------------------------------------------------------ heatmaps

/** Click cell: [selector, ex, ey (quantised 0..1), xSum, ySum, docWSum, docHSum, clicks, rage, dead]. */
export type ClickCell = [string, number, number, number, number, number, number, number, number, number];
/** Movement cell: [x, y (16px grid, page coords), docW (100px buckets), count]. */
export type MoveCell = [number, number, number, number];

export interface HeatDevice {
  /** Pageviews that reported scroll depth (denominator for scroll reach). */
  pv: number;
  clicks: number;
  c: ClickCell[];
  m: MoveCell[];
  /** s[i] = pageviews whose max scroll reached at least i*5 percent (i = 0..20). */
  s: number[];
  /** [sum of fold px, sum of document height px, samples]. */
  f: [number, number, number];
  /** Element labels by selector. */
  t: Record<string, string>;
  /** Sessions with replay that viewed the page: [session id, pageview timestamp]. Up to 5. */
  snap: [string, number][];
}

export interface HeatPart {
  path: string;
  d: Partial<Record<DeviceType, HeatDevice>>;
}

/** Per-day heatmap index: path → device → [clicks, pageviews, has snapshot 0|1]. */
export type HeatIndex = Record<string, Partial<Record<DeviceType, [number, number, 0 | 1]>>>;

/** A day of data as served by GET /api/data/days. */
export interface DayFile {
  day: string;
  final: boolean;
  sessions: SessionRecord[];
  hx: HeatIndex;
}

export interface DataIndex {
  /** Bumped when stored data is rewritten (visitor deletion); cached days from an older epoch are discarded. */
  epoch: number;
  /** Days (YYYY-MM-DD, UTC) that have data, ascending. */
  days: string[];
  /** Subset of `days` that can still change. */
  open: string[];
  today: string;
}

// ------------------------------------------------------------------ project settings

export interface ProjectSettings {
  replay_enabled: boolean;
  replay_sample_rate: number;
  sample_rate: number;
  capture_clicks: boolean;
  capture_scroll: boolean;
  capture_mousemove: boolean;
  capture_errors: boolean;
  capture_performance: boolean;
  mask_all_inputs: boolean;
  mask_all_text: boolean;
  mask_selectors: string[];
  block_selectors: string[];
  allowed_domains: string[];
  conversion_events: string[];
  retention_days: number;
  respect_dnt: boolean;
  require_consent: boolean;
  /** Keep visitors' IP addresses with their sessions. Location (city, network) is recorded either way. */
  store_ip: boolean;
}

export const DEFAULT_SETTINGS: ProjectSettings = {
  replay_enabled: true,
  replay_sample_rate: 1,
  sample_rate: 1,
  capture_clicks: true,
  capture_scroll: true,
  capture_mousemove: true,
  capture_errors: true,
  capture_performance: true,
  mask_all_inputs: true,
  mask_all_text: false,
  mask_selectors: [],
  block_selectors: [],
  allowed_domains: [],
  conversion_events: [],
  retention_days: 90,
  respect_dnt: false,
  require_consent: false,
  store_ip: true,
};

/** Settings the tracker receives in every ingest response. */
export type TrackerConfig = Omit<ProjectSettings, "allowed_domains" | "conversion_events" | "retention_days" | "store_ip">;

export function trackerConfig(s: ProjectSettings): TrackerConfig {
  const { allowed_domains: _a, conversion_events: _c, retention_days: _r, store_ip: _i, ...rest } = s;
  return rest;
}

// ------------------------------------------------------------------ helpers shared by Worker and engine

export const DAY_MS = 86_400_000;

/** UTC day key for an epoch-ms timestamp. */
export function dayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Inclusive list of UTC day keys between two YYYY-MM-DD dates. */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let t = Date.parse(from + "T00:00:00Z");
  const end = Date.parse(to + "T00:00:00Z");
  if (!Number.isFinite(t) || !Number.isFinite(end)) return out;
  for (; t <= end && out.length < 3660; t += DAY_MS) out.push(dayOf(t));
  return out;
}

export function normalizePath(path: string): string {
  if (!path) return "/";
  let p = path;
  if (p.length > 1 && p.endsWith("/")) p = p.replace(/\/+$/, "") || "/";
  return p.slice(0, 1024);
}

const APP_URL_RE = /^app:\/\/([^/?#]*)([^?#]*)/i;

/** True for app-screen URLs ("app://com.example.shop/Cart"). */
export function isAppUrl(url: string | null | undefined): boolean {
  return !!url && APP_URL_RE.test(url);
}

/** Bundle id and readable screen path of an app URL: "app://com.example/Order%20details" → ["com.example", "/Order details"]. */
export function parseAppUrl(url: string): { id: string; path: string } | null {
  const m = APP_URL_RE.exec(url);
  if (!m) return null;
  let path = m[2] || "/";
  try {
    path = decodeURIComponent(path);
  } catch {
    /* keep it encoded */
  }
  return { id: m[1].toLowerCase(), path: normalizePath(path) };
}

export function pathOf(url: string | null | undefined): string {
  if (!url) return "/";
  // Parsed by hand: browsers disagree about the path of non-http URLs.
  const app = parseAppUrl(url);
  if (app) return app.path;
  try {
    return normalizePath(new URL(url).pathname);
  } catch {
    return "/";
  }
}
