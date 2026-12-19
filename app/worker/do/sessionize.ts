/**
 * Turns a stream of tracker events into a SessionRecord (plus its detail log and heatmap deltas).
 * Pure functions over plain objects so the ProjectDO can snapshot the state as JSON.
 */
import type { HeatAcc } from "../../shared/heat";
import {
  CUSTOM_EVENT_CAP,
  SESSION_MAX_MS,
  LIST_CAP,
  TIMELINE_CAP,
  type LogEvent,
  type Props,
  type SessionRecord,
  type VitalKey,
} from "../../shared/model";
import type { CleanEvent, IngestBatch, OpenSessionState } from "./types";

const LOG_CAP = 1000;
const SEEN_CAP = 2000;
const PROPS_LOG_BYTES = 1024;
const NOT_IN_LOG = new Set(["$mousemove", "$engagement"]);
const NOT_IN_TIMELINE = new Set(["$mousemove", "$engagement", "$web_vitals", "$performance", "$pageleave"]);
const VITALS: Record<string, VitalKey> = { LCP: "lcp", INP: "inp", CLS: "cls", FCP: "fcp", TTFB: "ttfb" };

const num = (v: unknown, lo = 0, hi = 1e9): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : 0;
};
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");

/**
 * Adds details the session doesn't have yet (the tracker probes the GPU and client hints after the first upload).
 * First values win. Returns true when something was added.
 */
export function fillDetails(rec: SessionRecord, batch: IngestBatch): boolean {
  let changed = false;
  if (batch.device) {
    const dx = (rec.dx ??= {}) as Record<string, unknown>;
    for (const [k, v] of Object.entries(batch.device)) {
      if (v !== undefined && dx[k] === undefined) {
        dx[k] = v;
        changed = true;
      }
    }
  }
  if (!rec.gx && batch.geo && Object.keys(batch.geo).length) {
    rec.gx = { ...batch.geo };
    changed = true;
  }
  return changed;
}

export function newSession(ev: CleanEvent, batch: IngestBatch): OpenSessionState {
  const start = ev.ss !== null && ev.ss <= ev.ts && ev.ts - ev.ss < SESSION_MAX_MS ? ev.ss : ev.ts;
  const rec: SessionRecord = {
    id: ev.sid,
    vid: ev.vid,
    uid: ev.uid,
    s: start,
    e: ev.ts,
    en: 0,
    nw: ev.nv ? 1 : 0,
    fs: batch.firstSeen && batch.firstSeen <= start ? batch.firstSeen : start,
    co: batch.country,
    dv: batch.ua.device,
    br: batch.ua.browser,
    os: batch.ua.os,
    ch: "",
    rf: "",
    us: "",
    um: "",
    uc: "",
    eu: "",
    xu: "",
    rp: 0,
    pv: [],
    ev: [],
    x: [],
    er: [],
    rs: [],
    el: [],
    fm: [],
    gx: batch.geo && Object.keys(batch.geo).length ? { ...batch.geo } : undefined,
    dx: batch.device ? { ...batch.device } : undefined,
    ax: batch.app ? { ...batch.app } : undefined,
    n: { ev: 0, clk: 0, rage: 0, dead: 0, err: 0, qb: 0 },
  };
  return { rec, last: Date.now(), log: [], pvIds: {}, seen: [], rpBytes: 0, forms: {} };
}

function pvIndex(st: OpenSessionState, ev: CleanEvent): number {
  if (ev.pvid && st.pvIds[ev.pvid] !== undefined) return st.pvIds[ev.pvid];
  return st.rec.pv.length - 1;
}

/**
 * Properties as the session log keeps them. Too big, they lose their stack first (an error keeps its message and place),
 * then long texts are shortened; only what still does not fit is replaced by a marker.
 */
export function smallProps(p: Props | null): Props | null {
  if (!p) return null;
  const fits = (x: Props) => JSON.stringify(x).length <= PROPS_LOG_BYTES;
  if (fits(p)) return p;
  const { stack: _stack, ...rest } = p as Props & { stack?: unknown };
  if (fits(rest)) return { ...rest, _truncated: true };
  const short = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, typeof v === "string" && v.length > 200 ? `${v.slice(0, 200)}…` : v]));
  return fits(short) ? { ...short, _truncated: true } : { _truncated: true };
}

/** Applies one event. Returns false for duplicates. */
export function applyEvent(st: OpenSessionState, ev: CleanEvent, heat: HeatAcc, replayOn: boolean): boolean {
  if (st.seen.includes(ev.uuid)) return false;
  st.seen.push(ev.uuid);
  if (st.seen.length > SEEN_CAP) st.seen.splice(0, st.seen.length - SEEN_CAP);

  const r = st.rec;
  const p = ev.props ?? {};
  st.last = Date.now();
  if (ev.ts > r.e) r.e = ev.ts;
  if (ev.uid) r.uid = ev.uid;
  r.n.ev += 1;
  const t = Math.max(0, ev.ts - r.s);

  let idx = pvIndex(st, ev);
  switch (ev.name) {
    case "$pageview": {
      const prev = r.pv[r.pv.length - 1];
      if (prev && !prev.d) prev.d = Math.max(0, t - prev.t);
      r.pv.push({ p: ev.path, t, d: 0, en: 0, sc: 0, vh: ev.vh || undefined, dh: ev.dh || undefined });
      idx = r.pv.length - 1;
      if (ev.pvid) st.pvIds[ev.pvid] = idx;
      st.forms = {};
      if (!r.eu) r.eu = ev.url;
      r.xu = ev.url;
      if (ev.src && !r.ch) Object.assign(r, ev.src);
      if (replayOn && r.rp > 0) heat.dev(ev.path, r.dv).addSnap(r.id, ev.ts);
      break;
    }
    case "$pageleave":
    case "$engagement": {
      const pv = r.pv[idx];
      const engaged = num(p.engaged_ms, 0, 3_600_000);
      const sc = num(p.scroll_pct, 0, 100);
      if (pv) {
        pv.en += engaged;
        pv.sc = Math.max(pv.sc, sc);
        if (ev.name === "$pageleave") {
          pv.d = num(p.duration_ms, 0, 86_400_000) || pv.d;
          heat.dev(pv.p, r.dv).scroll(pv.sc, ev.vh || pv.vh || 0, ev.dh || pv.dh || 0);
        }
      }
      r.en += engaged;
      break;
    }
    case "$click":
    case "$rageclick":
    case "$deadclick": {
      const sel = text(p.selector, 300);
      const label = text(p.text, 200);
      const kind = ev.name === "$click" ? "c" : ev.name === "$rageclick" ? "r" : "d";
      if (kind === "c") r.n.clk += 1;
      else {
        if (kind === "r") r.n.rage += 1;
        else r.n.dead += 1;
        if (r.el.length < LIST_CAP) r.el.push([sel, label, idx, kind]);
      }
      if (sel) heat.dev(ev.path, r.dv).click(sel, num(p.ex, 0, 1), num(p.ey, 0, 1), num(p.x, 0, 1e6), num(p.y, 0, 1e7), ev.dw, ev.dh, label, kind);
      break;
    }
    case "$mousemove": {
      const pts = Array.isArray(p.points) ? (p.points as unknown[]).slice(0, 400) : [];
      const acc = heat.dev(ev.path, r.dv);
      for (const pt of pts) if (Array.isArray(pt)) acc.move(num(pt[0], 0, 1e6), num(pt[1], 0, 1e7), ev.dw);
      break;
    }
    case "$form_start": {
      const form = text(p.form, 200);
      if (form && r.fm.length < LIST_CAP) {
        st.forms[form] = r.fm.length;
        r.fm.push([form, idx, 0]);
      }
      break;
    }
    case "$form_submit": {
      const form = text(p.form, 200);
      const fi = st.forms[form];
      if (fi !== undefined && r.fm[fi]) r.fm[fi][2] = 1;
      else if (form && r.fm.length < LIST_CAP) r.fm.push([form, idx, 1]);
      break;
    }
    case "$exception": {
      const what: [string, string] = [text(p.message, 500) || "Error", text(p.source, 500)];
      const fatal = p.fatal === true;
      r.n.err += 1;
      if (fatal) r.cr = (r.cr ?? 0) + 1;
      if (r.er.length < LIST_CAP) r.er.push(fatal ? [...what, 1] : what);
      break;
    }
    case "$resource_error":
      if (r.rs.length < LIST_CAP) r.rs.push([text(p.url, 1000), text(p.resource_type, 40)]);
      break;
    case "$web_vitals": {
      const key = VITALS[text(p.name, 10).toUpperCase()];
      const pv = r.pv[idx];
      if (key && pv) (pv.v ??= {})[key] = num(p.value, 0, 1e7);
      break;
    }
    case "$performance": {
      const pv = r.pv[idx];
      if (pv) pv.ld = [num(p.load_ms, 0, 1e7), num(p.dom_ready_ms, 0, 1e7), num(p.ttfb_ms, 0, 1e7)];
      break;
    }
    case "$app_open": {
      const ms = num(p.start_ms, 0, 600_000);
      if (ms && r.st === undefined) r.st = Math.round(ms);
      break;
    }
    case "$quickback":
      r.n.qb += 1;
      break;
    case "$identify":
      if (!r.uid && typeof p.user_id === "string") r.uid = p.user_id.slice(0, 200);
      break;
    default:
      if (!ev.name.startsWith("$") && r.x.length < CUSTOM_EVENT_CAP) r.x.push([t, ev.name, smallProps(ev.props)]);
  }

  if (!NOT_IN_TIMELINE.has(ev.name) && r.ev.length < TIMELINE_CAP) r.ev.push([t, ev.name, idx]);
  if (!NOT_IN_LOG.has(ev.name) && st.log.length < LOG_CAP) {
    const le: LogEvent = { uuid: ev.uuid, timestamp: ev.ts, event: ev.name, path: ev.path, url: ev.url, props: smallProps(ev.props) };
    st.log.push(le);
  }
  return true;
}

/** Called when replay frames first arrive for a session: offer its pages as heatmap backgrounds. */
export function markReplay(st: OpenSessionState, frames: number, heat: HeatAcc) {
  const first = st.rec.rp === 0;
  st.rec.rp += frames;
  if (first) for (const pv of st.rec.pv) heat.dev(pv.p, st.rec.dv).addSnap(st.rec.id, st.rec.s + pv.t);
}

/** Final touches when a session closes. */
export function finishSession(st: OpenSessionState) {
  const r = st.rec;
  const last = r.pv[r.pv.length - 1];
  if (last && !last.d) last.d = Math.max(0, r.e - r.s - last.t);
  r.ev.sort((a, b) => a[0] - b[0]);
  if (!r.ch) r.ch = "direct";
}
