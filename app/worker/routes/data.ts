/**
 * Raw data for the dashboard engine. Every route checks project membership in D1 first, then reads only that
 * project's Durable Objects. Responses are built by joining stored JSON strings, without parsing them here.
 */
import { DAY_MS, type DataIndex, type HeatIndex } from "../../shared/model";
import { currentUser, requireProject } from "../auth";
import { HttpError, json } from "../http";
import { projectStub, storeStub } from "../projects-cache";
import type { Ctx, Router } from "../router";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 14;
const LATE_MS = 3 * DAY_MS + 3_600_000;

async function project(c: Ctx) {
  const user = await currentUser(c.req, c.env);
  return requireProject(c.env, user.id, c.url.searchParams.get("project_id") ?? "");
}

function daysParam(url: URL): string[] {
  const days = [...new Set((url.searchParams.get("days") ?? "").split(",").filter((d) => DAY_RE.test(d)))];
  if (!days.length) throw new HttpError(422, "days: one or more YYYY-MM-DD dates required");
  if (days.length > MAX_DAYS) throw new HttpError(422, `days: at most ${MAX_DAYS} per request`);
  return days;
}

function mergeHx(a: HeatIndex, b: HeatIndex): HeatIndex {
  const out: HeatIndex = structuredClone(a);
  for (const [path, devs] of Object.entries(b)) {
    const cur = (out[path] ??= {});
    for (const [dev, v] of Object.entries(devs) as [keyof typeof devs, [number, number, 0 | 1]][]) {
      const c = cur[dev];
      cur[dev] = c ? [c[0] + v[0], c[1] + v[1], (c[2] || v[2]) as 0 | 1] : v;
    }
  }
  return out;
}

const binary = (data: Uint8Array) =>
  new Response(data, { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "private, no-store" } });

/** The day must be in the project's index; this also avoids creating empty storage objects for random dates. */
function checkDay(idx: DataIndex, day: string | null): string | null {
  return day && DAY_RE.test(day) && idx.days.includes(day) ? day : null;
}

export function dataRoutes(r: Router) {
  r.get("/api/data/index", async (c) => {
    const p = await project(c);
    return json(await projectStub(c.env, p.id).index());
  });

  /** A JSON array of DayFile objects. Days without data come back empty. */
  r.get("/api/data/days", async (c) => {
    const p = await project(c);
    const want = daysParam(c.url);
    const live = projectStub(c.env, p.id);
    const idx = await live.index();
    const have = new Set(idx.days);
    const open = new Set(idx.open);
    const now = Date.now();
    const parts = await Promise.all(
      want.map(async (day) => {
        if (!have.has(day)) {
          const final = Date.parse(day + "T00:00:00Z") + DAY_MS <= now - LATE_MS;
          return `{"day":"${day}","final":${final},"hx":{},"sessions":[]}`;
        }
        const isOpen = open.has(day);
        const [core, pending] = await Promise.all([storeStub(c.env, p.id, day).core(), isOpen ? live.openDay(day) : null]);
        const storedHx = core.hx as HeatIndex;
        const hx = pending ? mergeHx(storedHx, pending.hx as HeatIndex) : storedHx;
        const sessions = [core.sessions, pending?.sessions ?? ""].filter(Boolean).join(",");
        return `{"day":"${day}","final":${!isOpen},"hx":${JSON.stringify(hx)},"sessions":[${sessions}]}`;
      }),
    );
    return new Response(`{"epoch":${idx.epoch},"days":[${parts.join(",")}]}`, {
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store" },
    });
  });

  /** Heatmap parts for one page across days (stored + not yet saved). The dashboard merges them. */
  r.get("/api/data/heat", async (c) => {
    const p = await project(c);
    const path = c.url.searchParams.get("path") ?? "";
    if (!path || path.length > 1024) throw new HttpError(422, "path: required");
    const want = daysParam(c.url);
    const live = projectStub(c.env, p.id);
    const idx = await live.index();
    const days = want.filter((d) => idx.days.includes(d));
    const openDays = days.filter((d) => idx.open.includes(d));
    const [stored, pending] = await Promise.all([
      Promise.all(days.map((d) => storeStub(c.env, p.id, d).heatPart(path))),
      openDays.length ? live.pendingHeat(openDays, path) : [],
    ]);
    return json({ path, parts: [...stored.filter(Boolean), ...pending] });
  });

  /** One session's record and full event log. `day` is the session's start day (UTC). */
  r.get("/api/data/session", async (c) => {
    const p = await project(c);
    const id = c.url.searchParams.get("id") ?? "";
    if (!id || id.length > 64) throw new HttpError(422, "id: required");
    const live = projectStub(c.env, p.id);
    const open = await live.openSession(id);
    const day = open ? null : checkDay(await live.index(), c.url.searchParams.get("day"));
    const found = open ?? (day ? await storeStub(c.env, p.id, day).session(id) : null);
    if (!found) throw new HttpError(404, "Session not found");
    return new Response(`{"live":${!!open},"record":${found.record},"log":${found.log}}`, {
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store" },
    });
  });

  /** Replay frames for a session, as stored: [u32 index][u32 length][gzip bytes]... */
  r.get("/api/data/replay", async (c) => {
    const p = await project(c);
    const id = c.url.searchParams.get("id") ?? "";
    if (!id || id.length > 64) throw new HttpError(422, "id: required");
    const live = projectStub(c.env, p.id);
    const day = checkDay(await live.index(), c.url.searchParams.get("day"));
    const [stored, pending] = (await Promise.all([day ? storeStub(c.env, p.id, day).replay(id) : null, live.pendingReplay(id)])) as (Uint8Array | null)[];
    const chunks = [stored, pending].filter((x): x is Uint8Array => !!x && x.byteLength > 0);
    if (!chunks.length) throw new HttpError(404, "No replay recorded for this session");
    if (chunks.length === 1) return binary(chunks[0]);
    const out = new Uint8Array(chunks[0].byteLength + chunks[1].byteLength);
    out.set(chunks[0]);
    out.set(chunks[1], chunks[0].byteLength);
    return binary(out);
  });
}
