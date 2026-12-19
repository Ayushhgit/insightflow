import type { ProjectKind } from "../../shared/model";
import { isNum } from "./utils";

/**
 * Contract ambiguity: fields named *_pct / *_rate / conversion* are treated as
 * percentages on a 0–100 scale (the contract uses "% or null" for retention
 * summaries and *_pct naming elsewhere). Change this single constant if the API
 * returns fractions (0–1).
 */
export const RATE_SCALE = 1;

const nf = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });

export const DASH = "—";

export function fmtInt(v: number | null | undefined): string {
  return isNum(v) ? nf.format(v) : DASH;
}

export function fmtNum(v: number | null | undefined, digits = 1): string {
  if (!isNum(v)) return DASH;
  return digits === 2 ? nf2.format(v) : digits === 0 ? nf.format(v) : nf1.format(v);
}

export function fmtCompact(v: number | null | undefined): string {
  if (!isNum(v)) return DASH;
  return Math.abs(v) < 10000 ? nf.format(v) : compact.format(v);
}

export function fmtPct(v: number | null | undefined, digits = 1): string {
  if (!isNum(v)) return DASH;
  const p = v * RATE_SCALE;
  return `${p.toFixed(Math.abs(p) >= 100 ? 0 : digits)}%`;
}

/** Percent value on the 0–100 scale, for bar widths etc. */
export function pctValue(v: number | null | undefined): number {
  return isNum(v) ? v * RATE_SCALE : 0;
}

export function fmtChange(v: number | null | undefined): string {
  if (!isNum(v)) return DASH;
  const p = v * RATE_SCALE;
  const sign = p > 0 ? "+" : "";
  return `${sign}${p.toFixed(Math.abs(p) >= 100 ? 0 : 1)}%`;
}

/** Seconds → "1h 2m", "3m 04s", "12.3s". */
export function fmtDuration(seconds: number | null | undefined): string {
  if (!isNum(seconds)) return DASH;
  const s = Math.max(0, seconds);
  if (s < 60) return s < 10 && s % 1 !== 0 ? `${s.toFixed(1)}s` : `${Math.round(s)}s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.round(s % 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${String(sec).padStart(2, "0")}s`;
}

/** Milliseconds → "mm:ss" clock for players. */
export function fmtClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(h > 0 ? 2 : 1, "0");
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

/** Milliseconds → "820 ms" / "2.41 s". */
export function fmtMs(v: number | null | undefined): string {
  if (!isNum(v)) return DASH;
  if (Math.abs(v) >= 1000) return `${(v / 1000).toFixed(2)} s`;
  return `${Math.round(v)} ms`;
}

/** Parse ISO string or epoch (s or ms) into epoch ms. */
export function toMs(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return v < 1e12 ? v * 1000 : v;
  const asNum = Number(v);
  if (!Number.isNaN(asNum) && /^\d+(\.\d+)?$/.test(v)) return asNum < 1e12 ? asNum * 1000 : asNum;
  // Naive ISO timestamps from the API are UTC.
  const iso = /[zZ]|[+-]\d\d:?\d\d$/.test(v) || v.length <= 10 ? v : `${v}Z`;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

const dtf = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const df = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });

export function fmtDateTime(v: string | number | null | undefined): string {
  const t = toMs(v);
  return t === null ? DASH : dtf.format(new Date(t));
}

export function fmtDate(v: string | number | null | undefined): string {
  const t = toMs(v);
  return t === null ? DASH : df.format(new Date(t));
}

export function fmtRelative(v: string | number | null | undefined): string {
  const t = toMs(v);
  if (t === null) return DASH;
  const diff = (Date.now() - t) / 1000;
  if (diff < 0) return fmtDateTime(v);
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)}d ago`;
  return fmtDate(v);
}

/** Axis label for a timeseries bucket ("date" may be a day or an hour). */
export function fmtBucket(v: string, interval: "hour" | "day" | string = "day"): string {
  const t = toMs(v);
  if (t === null) return String(v);
  const d = new Date(t);
  if (interval === "hour" || (typeof v === "string" && v.length > 10 && !v.endsWith("T00:00:00"))) {
    return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone: "UTC" }).format(d);
  }
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" }).format(d);
}

export function titleCase(s: string | null | undefined): string {
  if (!s) return DASH;
  return s.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

const CHANNEL_LABELS: Record<string, string> = {
  direct: "Direct",
  organic_search: "Organic search",
  social: "Social",
  referral: "Referral",
  paid: "Paid",
  email: "Email",
  app_store: "App store",
};

export function channelLabel(c: string | null | undefined): string {
  if (!c) return "Unknown";
  return CHANNEL_LABELS[c] ?? titleCase(c);
}

export function orUnknown(v: string | null | undefined): string {
  return v && v.trim() ? v : "Unknown";
}

/** Plain-language names for the tracker's built-in events; custom events keep their own name. */
const EVENT_LABELS: Record<string, string> = {
  $pageview: "Page view",
  $pageleave: "Left page",
  $click: "Click",
  $rageclick: "Rage click",
  $deadclick: "Dead click",
  $quickback: "Quick back",
  $mousemove: "Mouse movement",
  $engagement: "Engagement",
  $web_vitals: "Web vitals",
  $performance: "Page load timing",
  $resource_error: "Failed to load a file",
  $exception: "JavaScript error",
  $identify: "Identified visitor",
  $form_start: "Started a form",
  $form_submit: "Submitted a form",
  $form_abandon: "Abandoned a form",
  $app_open: "Opened the app",
  $app_background: "Left the app",
};

/** The same events in an app. */
const APP_EVENT_LABELS: Record<string, string> = {
  $pageview: "Screen view",
  $pageleave: "Left screen",
  $click: "Tap",
  $rageclick: "Rage tap",
  $deadclick: "Dead tap",
  $exception: "Error",
  $performance: "Load timing",
  $identify: "Identified user",
};

export function eventLabel(name: string | null | undefined, kind: ProjectKind = "web"): string {
  if (!name) return DASH;
  return (kind === "app" ? APP_EVENT_LABELS[name] : undefined) ?? EVENT_LABELS[name] ?? name;
}

export function isBuiltinEvent(name: string | null | undefined): boolean {
  return !!name && name.startsWith("$");
}

/** "1 session" / "3 sessions". */
export function plural(n: number | null | undefined, one: string, many = `${one}s`): string {
  return `${fmtInt(n)} ${n === 1 ? one : many}`;
}

/** An event as a title: built-in events get their plain-language label, "purchase_completed" becomes "Purchase completed". */
export function eventTitle(name: string, kind: ProjectKind = "web"): string {
  if (isBuiltinEvent(name)) return eventLabel(name, kind);
  const s = name.replace(/[_-]+/g, " ").trim();
  return s ? s[0].toUpperCase() + s.slice(1) : name;
}

/** Short, stable, readable name for an anonymous visitor id ("Visitor 438b2"). Identified users show their id. */
export function visitorLabel(visitorId: string | null | undefined, userId?: string | null, kind: ProjectKind = "web"): string {
  if (userId) return userId;
  const who = kind === "app" ? "User" : "Visitor";
  if (!visitorId) return `Unknown ${who.toLowerCase()}`;
  return `${who} ${visitorId.replace(/[^a-z0-9]/gi, "").slice(0, 5)}`;
}

const regionNames = typeof Intl !== "undefined" && "DisplayNames" in Intl ? new Intl.DisplayNames(undefined, { type: "region" }) : null;

export function countryName(code: string | null | undefined): string {
  if (!code) return "Unknown";
  try {
    return regionNames?.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}
