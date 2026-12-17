/** Session list, session detail and replay loading. */
import { decodeFrames } from "@insightflow/replay";
import { ApiError } from "@/api/client";
import type { ReplayResponse, Session, SessionDetailResponse, SessionsResponse } from "@/api/types";
import { DAY_MS, dayOf, type SessionRecord } from "../../shared/model";
import { dayFromSessionId, entryPath, exitPath, sessionMs, type Ctx, type Source } from "./ctx";
import { iso, parseBool, parseNum, round } from "./util";

export function sessionOut(r: SessionRecord): Session {
  return {
    session_id: r.id,
    visitor_id: r.vid,
    user_id: r.uid || null,
    start: iso(r.s)!,
    end: iso(r.e)!,
    duration_s: round(sessionMs(r) / 1000, 1),
    engaged_s: round(r.en / 1000, 1),
    pageviews: r.pv.length,
    events: r.n.ev,
    clicks: r.n.clk,
    rage_clicks: r.n.rage,
    dead_clicks: r.n.dead,
    errors: r.n.err,
    entry_url: r.eu || null,
    exit_url: r.xu || null,
    entry_path: entryPath(r),
    exit_path: exitPath(r),
    country: r.co || null,
    device_type: r.dv || null,
    browser: r.br || null,
    os: r.os || null,
    channel: r.ch || "direct",
    referrer_domain: r.rf || null,
    has_replay: r.rp > 0,
    is_new: r.nw === 1,
    city: r.gx?.ci ?? null,
    geo: r.gx ?? null,
    device: r.dx ?? null,
    app: r.ax ?? null,
    start_ms: r.st ?? null,
    crashes: r.cr ?? 0,
  };
}

const SORTS: Record<string, (r: SessionRecord) => number> = {
  start: (r) => r.s,
  duration: sessionMs,
  clicks: (r) => r.n.clk,
  errors: (r) => r.n.err,
  pageviews: (r) => r.pv.length,
};

export interface SessionQuery {
  page?: unknown;
  page_size?: unknown;
  sort?: unknown;
  order?: unknown;
  min_duration?: unknown;
  max_duration?: unknown;
  visited_path?: unknown;
  min_clicks?: unknown;
  has_rage?: unknown;
  has_dead?: unknown;
  has_errors?: unknown;
  has_crash?: unknown;
  event?: unknown;
  has_replay?: unknown;
  visitor_id?: unknown;
  device_type?: unknown;
}

export function findSessions(ss: SessionRecord[], q: SessionQuery): SessionRecord[] {
  const minD = parseNum(q.min_duration);
  const maxD = parseNum(q.max_duration);
  const minC = parseNum(q.min_clicks);
  const rage = parseBool(q.has_rage);
  const dead = parseBool(q.has_dead);
  const errs = parseBool(q.has_errors);
  const crash = parseBool(q.has_crash);
  const replay = parseBool(q.has_replay);
  const vpath = typeof q.visited_path === "string" && q.visited_path ? q.visited_path.toLowerCase() : null;
  const event = typeof q.event === "string" && q.event ? q.event : null;
  const vid = typeof q.visitor_id === "string" && q.visitor_id ? q.visitor_id : null;
  const device = typeof q.device_type === "string" && q.device_type ? q.device_type : null;
  const flag = (want: boolean | null, n: number) => want === null || (want ? n > 0 : n === 0);
  return ss.filter((r) => {
    const dur = sessionMs(r) / 1000;
    if (minD !== null && dur < minD) return false;
    if (maxD !== null && dur > maxD) return false;
    if (minC !== null && r.n.clk < minC) return false;
    if (!flag(rage, r.n.rage) || !flag(dead, r.n.dead) || !flag(errs, r.n.err) || !flag(crash, r.cr ?? 0) || !flag(replay, r.rp)) return false;
    if (vid && r.vid !== vid) return false;
    if (device && r.dv !== device) return false;
    if (vpath && !r.pv.some((p) => p.p.toLowerCase().includes(vpath))) return false;
    if (event && !r.ev.some((e) => e[1] === event) && !r.x.some((x) => x[1] === event)) return false;
    return true;
  });
}

export function sortSessions(ss: SessionRecord[], sort: unknown, order: unknown): SessionRecord[] {
  const key = SORTS[String(sort ?? "start")] ?? SORTS.start;
  const dir = String(order ?? "desc").toLowerCase() === "asc" ? 1 : -1;
  return [...ss].sort((a, b) => (key(a) - key(b)) * dir || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function listSessions(ctx: Ctx, q: SessionQuery): SessionsResponse {
  const page = Math.max(1, Math.floor(parseNum(q.page) ?? 1));
  const pageSize = Math.max(1, Math.min(100, Math.floor(parseNum(q.page_size) ?? 25)));
  const matched = sortSessions(findSessions(ctx.sessions, q), q.sort, q.order);
  return {
    items: matched.slice((page - 1) * pageSize, page * pageSize).map(sessionOut),
    total: matched.length,
    page,
    page_size: pageSize,
  };
}

/** Days to look in for a session's stored data: its start day, then the next (a session's first event can lag). */
function candidateDays(id: string): string[] {
  const d = dayFromSessionId(id);
  if (!d) throw new ApiError(404, "Session not found");
  return [d, dayOf(Date.parse(d + "T00:00:00Z") + DAY_MS)];
}

export async function sessionDetail(src: Source, id: string): Promise<SessionDetailResponse> {
  for (const day of candidateDays(id)) {
    const found = await src.session(id, day);
    if (!found) continue;
    return {
      session: sessionOut({ ...found.record, ch: found.record.ch || "direct" }),
      events: [...found.log]
        .sort((a, b) => a.timestamp - b.timestamp)
        .map((e) => ({ uuid: e.uuid, timestamp: iso(e.timestamp)!, event: e.event, path: e.path, url: e.url, props: e.props ?? {} })),
    };
  }
  throw new ApiError(404, "Session not found");
}

export async function replay(src: Source, id: string): Promise<ReplayResponse> {
  for (const day of candidateDays(id)) {
    const data = await src.replay(id, day);
    if (!data) continue;
    const seen = new Set<number>();
    // A frame uploaded twice (a retried request) is stored once per copy; keep the first.
    const frames = (await decodeFrames(data)).filter((f) => !seen.has(f.index) && seen.add(f.index));
    const events = frames.flatMap((f) => f.events).sort((a, b) => a.timestamp - b.timestamp);
    return {
      session_id: id,
      events,
      chunks: frames.length,
      start: events.length ? iso(events[0].timestamp) : null,
      end: events.length ? iso(events[events.length - 1].timestamp) : null,
    };
  }
  throw new ApiError(404, "No replay recorded for this session");
}
