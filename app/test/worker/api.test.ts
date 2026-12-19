/**
 * End-to-end tests of the Worker inside the Workers runtime: real D1, real Durable Objects, real crypto.
 * Nothing is mocked; each test drives the public HTTP API the dashboard and tracker use.
 */
import { evictAllDurableObjects, runDurableObjectAlarm } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { stretchPassword } from "../../shared/kdf";
import { dayOf, type SessionRecord } from "../../shared/model";
import { parseUA } from "../../worker/enrich";
import { smallProps } from "../../worker/do/sessionize";
import { projectStub } from "../../worker/projects-cache";

const ORIGIN = "http://insightflow.test";
const SITE = "https://shop.example.com";
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

function api(path: string, init: RequestInit & { token?: string } = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.token) headers.set("Authorization", `Bearer ${init.token}`);
  if (init.body && typeof init.body === "string" && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  return exports.default.fetch(new Request(ORIGIN + path, { ...init, headers }));
}

async function body<T = any>(res: Response, status = 200): Promise<T> {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return (text ? JSON.parse(text) : null) as T;
}

let counter = 0;
async function account(name = "Tester") {
  const email = `user${++counter}-${crypto.randomUUID().slice(0, 8)}@example.com`;
  const password = await stretchPassword(email, "correct horse battery staple");
  const tokens = await body(await api("/api/auth/register", { method: "POST", body: JSON.stringify({ email, password, name }) }), 201);
  const me = await body(await api("/api/auth/me", { token: tokens.access_token }));
  return { email, password, token: tokens.access_token as string, refresh: tokens.refresh_token as string, orgId: me.organizations[0].id as string, userId: me.user.id as string };
}

async function project(token: string, orgId: string) {
  return body(await api("/api/projects", { method: "POST", token, body: JSON.stringify({ organization_id: orgId, name: "Shop", domain: "https://shop.example.com/" }) }), 201);
}

const sidAt = (ms: number) => `${ms.toString(36)}-${crypto.randomUUID().slice(0, 12)}`;

function ev(name: string, sid: string, ts: number, extra: Record<string, unknown> = {}) {
  return { u: crypto.randomUUID(), n: name, t: ts, s: sid, p: "pv-1", url: `${SITE}/pricing?utm_campaign=winter`, vh: 800, dh: 2400, dw: 1280, ...extra };
}

async function gzip(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function gunzip(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function frame(index: number, payload: unknown): Promise<Uint8Array> {
  const z = await gzip(new TextEncoder().encode(JSON.stringify(payload)));
  const out = new Uint8Array(8 + z.byteLength);
  const v = new DataView(out.buffer);
  v.setUint32(0, index);
  v.setUint32(4, z.byteLength);
  out.set(z, 8);
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.byteLength;
  }
  return out;
}

async function ingest(
  key: string,
  vid: string,
  events: unknown[],
  opts: { rs?: string; frames?: Uint8Array[]; ua?: string; headers?: Record<string, string>; a?: unknown; d?: unknown; cf?: Record<string, unknown> } = {},
) {
  const head = JSON.stringify({ k: key, v: vid, t: Date.now(), tz: "Asia/Kolkata", a: opts.a, d: opts.d, rs: opts.rs, e: events });
  const payload = concat([new TextEncoder().encode(head + "\n"), ...(opts.frames ?? [])]);
  const headers = new Headers({ "Content-Type": "text/plain", "User-Agent": opts.ua ?? CHROME, ...opts.headers });
  return exports.default.fetch(new Request(ORIGIN + "/i", { method: "POST", body: payload, headers, cf: opts.cf } as RequestInit));
}

async function dayFile(token: string, projectId: string, day: string) {
  const res = await body(await api(`/api/data/days?project_id=${projectId}&days=${day}`, { token }));
  return res.days[0] as { day: string; final: boolean; sessions: SessionRecord[]; hx: Record<string, unknown> };
}

// ------------------------------------------------------------------ auth

describe("auth", () => {
  it("registers, logs in, rotates refresh tokens and detects reuse", async () => {
    const a = await account("Asha");
    const me = await body(await api("/api/auth/me", { token: a.token }));
    expect(me.user.email).toBe(a.email);
    expect(me.organizations).toHaveLength(1);
    expect(me.organizations[0]).toMatchObject({ name: "Asha's Org", role: "owner" });

    await body(await api("/api/auth/register", { method: "POST", body: JSON.stringify({ email: a.email, password: a.password, name: "x" }) }), 409);
    // The server only accepts client-stretched keys, never a raw password.
    await body(await api("/api/auth/register", { method: "POST", body: JSON.stringify({ email: "raw@example.com", password: "hunter2", name: "x" }) }), 422);

    const wrong = await stretchPassword(a.email, "wrong password");
    await body(await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: a.email, password: wrong }) }), 401);
    const login = await body(await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: a.email.toUpperCase(), password: a.password }) }));
    expect(login.user.id).toBe(a.userId);

    const r1 = await body(await api("/api/auth/refresh", { method: "POST", body: JSON.stringify({ refresh_token: login.refresh_token }) }));
    expect(r1.refresh_token).not.toBe(login.refresh_token);
    // Reusing the rotated token revokes every refresh token of the user, including the new one.
    await body(await api("/api/auth/refresh", { method: "POST", body: JSON.stringify({ refresh_token: login.refresh_token }) }), 401);
    await body(await api("/api/auth/refresh", { method: "POST", body: JSON.stringify({ refresh_token: r1.refresh_token }) }), 401);

    await body(await api("/api/auth/me", { token: "not-a-token" }), 401);
    await body(await api("/api/auth/me", { token: a.token.slice(0, -2) + "xx" }), 401);
  });

  it("issues and revokes personal API keys", async () => {
    const a = await account();
    const key = await body(await api("/api/auth/api-keys", { method: "POST", token: a.token, body: JSON.stringify({ label: "ci" }) }), 201);
    expect(key.key).toMatch(/^ifk_/);
    expect((await body(await api("/api/auth/me", { token: key.key }))).user.id).toBe(a.userId);
    await body(await api(`/api/auth/api-keys/${key.id}`, { method: "DELETE", token: a.token }), 204);
    await body(await api("/api/auth/me", { token: key.key }), 401);
  });

  it("changes the password only with the current one", async () => {
    const a = await account();
    const next = await stretchPassword(a.email, "a new long password");
    await body(await api("/api/auth/me", { method: "PATCH", token: a.token, body: JSON.stringify({ password: next, current_password: next }) }), 400);
    await body(await api("/api/auth/me", { method: "PATCH", token: a.token, body: JSON.stringify({ password: next, current_password: a.password }) }));
    await body(await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: a.email, password: a.password }) }), 401);
    await body(await api("/api/auth/login", { method: "POST", body: JSON.stringify({ email: a.email, password: next }) }));
    await body(await api("/api/auth/refresh", { method: "POST", body: JSON.stringify({ refresh_token: a.refresh }) }), 401);
  });
});

// ------------------------------------------------------------------ tenancy and settings

describe("organizations and projects", () => {
  it("isolates tenants and enforces roles", async () => {
    const a = await account("Owner");
    const b = await account("Other");
    const p = await project(a.token, a.orgId);
    expect(p.domain).toBe("shop.example.com");
    expect(p.public_key).toMatch(/^if_[A-Za-z0-9]{24}$/);
    expect(p.snippet).toContain(`data-project-id="${p.public_key}"`);

    await body(await api(`/api/projects/${p.id}`, { token: b.token }), 404);
    await body(await api(`/api/data/index?project_id=${p.id}`, { token: b.token }), 404);
    await body(await api(`/api/organizations/${a.orgId}`, { token: b.token }), 404);

    const added = await body(await api(`/api/organizations/${a.orgId}/members`, { method: "POST", token: a.token, body: JSON.stringify({ email: b.email, role: "viewer" }) }), 201);
    expect(added.status).toBe("added");
    await body(await api(`/api/projects/${p.id}`, { token: b.token }));
    await body(await api(`/api/projects/${p.id}`, { method: "PATCH", token: b.token, body: JSON.stringify({ name: "x" }) }), 403);
    await body(await api(`/api/organizations/${a.orgId}/members/${a.userId}`, { method: "DELETE", token: a.token }), 400);

    const invited = await body(await api(`/api/organizations/${a.orgId}/members`, { method: "POST", token: a.token, body: JSON.stringify({ email: "later@example.com", role: "member" }) }), 201);
    expect(invited.status).toBe("invited");
    const org = await body(await api(`/api/organizations/${a.orgId}`, { token: a.token }));
    expect(org.members).toHaveLength(2);
    expect(org.invitations[0].email).toBe("later@example.com");
    expect(org.subscription).toMatchObject({ plan: "free", monthly_event_quota: 1_000_000, events_this_month: 0 });
  });

  it("validates settings, funnels and dashboards", async () => {
    const a = await account();
    const p = await project(a.token, a.orgId);
    const patch = (settings: unknown) => api(`/api/projects/${p.id}`, { method: "PATCH", token: a.token, body: JSON.stringify({ settings }) });
    await body(await patch({ replay_sample_rate: 2 }), 422);
    await body(await patch({ retention_days: 0 }), 422);
    const ok = await body(await patch({ replay_sample_rate: 0.5, mask_selectors: ["  .secret ", ""], retention_days: 30 }));
    expect(ok.settings).toMatchObject({ replay_sample_rate: 0.5, mask_selectors: [".secret"], retention_days: 30, replay_enabled: true });

    await body(await api(`/api/projects/${p.id}/funnels`, { method: "POST", token: a.token, body: JSON.stringify({ name: "f", steps: [{ event: "$pageview" }] }) }), 422);
    const f = await body(
      await api(`/api/projects/${p.id}/funnels`, { method: "POST", token: a.token, body: JSON.stringify({ name: "Checkout", steps: [{ event: "$pageview", path: "/pricing" }, { event: "signup" }] }) }),
      201,
    );
    expect(f.window_days).toBe(7);
    expect((await body(await api(`/api/projects/${p.id}/funnels`, { token: a.token })))[0].steps[1].event).toBe("signup");

    await body(await api(`/api/projects/${p.id}/dashboards`, { method: "POST", token: a.token, body: JSON.stringify({ name: "d", widgets: [{ type: "pie" }] }) }), 422);
    const d = await body(
      await api(`/api/projects/${p.id}/dashboards`, { method: "POST", token: a.token, body: JSON.stringify({ name: "Main", widgets: [{ type: "metric", title: "Visitors", config: { metric: "visitors" } }] }) }),
      201,
    );
    expect(d.widgets[0].id).toBeTruthy();
  });
});

// ------------------------------------------------------------------ ingest and data

describe("ingest", () => {
  it("builds a session record from tracker events, before and after it is saved", async () => {
    const a = await account();
    const p = await project(a.token, a.orgId);
    const vid = crypto.randomUUID();
    const t0 = Date.now() - 60_000;
    const sid = sidAt(t0);
    const events = [
      ev("$pageview", sid, t0, { r: "https://www.google.com/search?q=shoes", nv: 1 }),
      ev("$click", sid, t0 + 2000, { pr: { selector: "button#buy", text: "Buy now", ex: 0.5, ey: 0.5, x: 640, y: 900 } }),
      ev("signup", sid, t0 + 3000, { pr: { plan: "pro" } }),
      ev("$web_vitals", sid, t0 + 3500, { pr: { name: "LCP", value: 1800 } }),
      ev("$pageleave", sid, t0 + 9000, { pr: { engaged_ms: 7000, scroll_pct: 75, duration_ms: 9000 } }),
    ];
    const res = await body(await ingest(p.public_key, vid, events));
    expect(res.accepted).toBe(5);
    expect(res.config.replay_enabled).toBe(true);
    expect(res.config).not.toHaveProperty("allowed_domains");
    expect(res.config).not.toHaveProperty("retention_days");

    // The same upload again (a retry) is de-duplicated.
    expect((await body(await ingest(p.public_key, vid, events))).accepted).toBe(0);

    const status = await body(await api(`/api/projects/${p.id}/install-status`, { token: a.token }));
    expect(status).toMatchObject({ installed: true, events_received: 5 });
    expect(status.last_url).toContain("/pricing");

    const day = dayOf(t0);
    const idx = await body(await api(`/api/data/index?project_id=${p.id}`, { token: a.token }));
    expect(idx.days).toContain(day);
    expect(idx.open).toContain(day);

    const check = (s: SessionRecord) => {
      expect(s).toMatchObject({ id: sid, vid, s: t0, nw: 1, dv: "desktop", br: "Chrome", os: "Windows", ch: "organic_search", rf: "google.com", uc: "winter", en: 7000 });
      expect(s.pv).toHaveLength(1);
      expect(s.pv[0]).toMatchObject({ p: "/pricing", sc: 75, d: 9000, v: { lcp: 1800 } });
      expect(s.x).toEqual([[3000, "signup", { plan: "pro" }]]);
      expect(s.n).toMatchObject({ clk: 1, ev: 5 });
      expect(s.co).toMatch(/^([A-Z]{2})?$/);
    };
    const live = await dayFile(a.token, p.id, day);
    expect(live.final).toBe(false);
    expect(live.sessions).toHaveLength(1);
    check(live.sessions[0]);
    expect(Object.keys(live.hx)).toContain("/pricing");

    await projectStub(env, p.id).flushAll();
    const saved = await dayFile(a.token, p.id, day);
    expect(saved.sessions).toHaveLength(1);
    check(saved.sessions[0]);

    const detail = await body(await api(`/api/data/session?project_id=${p.id}&id=${sid}&day=${day}`, { token: a.token }));
    expect(detail.live).toBe(false);
    expect(detail.log.map((e: { event: string }) => e.event)).toEqual(["$pageview", "$click", "signup", "$web_vitals", "$pageleave"]);

    const heat = await body(await api(`/api/data/heat?project_id=${p.id}&path=/pricing&days=${day}`, { token: a.token }));
    expect(heat.parts).toHaveLength(1);
    const desk = heat.parts[0].d.desktop;
    expect(desk.clicks).toBe(1);
    expect(desk.c[0][0]).toBe("button#buy");
    expect(desk.t["button#buy"]).toBe("Buy now");
    expect(desk.s[15]).toBe(1); // reached 75%
    expect(desk.s[16]).toBe(0);

    const org = await body(await api(`/api/organizations/${a.orgId}`, { token: a.token }));
    expect(org.subscription.events_this_month).toBe(5);
  });

  it("rejects unknown keys, drops bots, opt-outs and foreign hosts", async () => {
    const a = await account();
    const p = await project(a.token, a.orgId);
    const sid = sidAt(Date.now());
    await body(await ingest("if_doesnotexist000000000000", crypto.randomUUID(), [ev("$pageview", sid, Date.now())]), 404);
    const bot = await body(await ingest(p.public_key, crypto.randomUUID(), [ev("$pageview", sid, Date.now())], { ua: "Googlebot/2.1 (+http://www.google.com/bot.html)" }));
    expect(bot.accepted).toBe(0);

    await body(await api(`/api/projects/${p.id}`, { method: "PATCH", token: a.token, body: JSON.stringify({ settings: { allowed_domains: ["example.com"], respect_dnt: true } }) }));
    const foreign = await body(await ingest(p.public_key, crypto.randomUUID(), [ev("$pageview", sid, Date.now(), { url: "https://evil.test/x" })]));
    expect(foreign.accepted).toBe(0);
    const dnt = await body(await ingest(p.public_key, crypto.randomUUID(), [ev("$pageview", sid, Date.now())], { headers: { DNT: "1" } }));
    expect(dnt.accepted).toBe(0);
    const mobile = await body(await ingest(p.public_key, crypto.randomUUID(), [ev("$pageview", sid, Date.now())], { ua: IPHONE }));
    expect(mobile.accepted).toBe(1);
    const s = (await dayFile(a.token, p.id, dayOf(Date.now()))).sessions[0];
    expect(s).toMatchObject({ dv: "mobile", os: "iOS", br: "Safari", ch: "direct" });
  });

  it("stores replay frames and serves them back byte for byte", async () => {
    const a = await account();
    const p = await project(a.token, a.orgId);
    const vid = crypto.randomUUID();
    const t0 = Date.now() - 5000;
    const sid = sidAt(t0);
    const f0 = await frame(0, [{ type: 4, data: { href: `${SITE}/pricing`, width: 1280, height: 800 }, timestamp: t0 }]);
    const f1 = await frame(1, [{ type: 3, data: { source: 2, type: 2, id: 7 }, timestamp: t0 + 900 }]);
    await body(await ingest(p.public_key, vid, [ev("$pageview", sid, t0)], { rs: sid, frames: [f0] }));
    const second = await body(await ingest(p.public_key, vid, [ev("$click", sid, t0 + 900, { pr: { selector: "a", ex: 0.1, ey: 0.1 } })], { rs: sid, frames: [f1] }));
    expect(second.accepted).toBe(1);

    const day = dayOf(t0);
    // Not yet saved: served from the live buffer.
    const before = new Uint8Array(await (await api(`/api/data/replay?project_id=${p.id}&id=${sid}&day=${day}`, { token: a.token })).arrayBuffer());
    expect(before).toEqual(concat([f0, f1]));

    await projectStub(env, p.id).flushAll();
    const res = await api(`/api/data/replay?project_id=${p.id}&id=${sid}&day=${day}`, { token: a.token });
    expect(res.headers.get("content-type")).toBe("application/octet-stream");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(bytes).toEqual(concat([f0, f1]));
    const len = new DataView(bytes.buffer).getUint32(4);
    const first = JSON.parse(new TextDecoder().decode(await gunzip(bytes.subarray(8, 8 + len))));
    expect(first[0].type).toBe(4);

    const s = (await dayFile(a.token, p.id, day)).sessions[0];
    expect(s.rp).toBe(2);
    const heat = await body(await api(`/api/data/heat?project_id=${p.id}&path=/pricing&days=${day}`, { token: a.token }));
    expect(heat.parts[0].d.desktop.snap[0][0]).toBe(sid);

    // Broken framing is ignored rather than stored.
    const broken = await body(await ingest(p.public_key, vid, [], { rs: sid, frames: [new Uint8Array([0, 0, 0, 2, 0, 0, 9, 9, 1])] }));
    expect(broken.accepted).toBe(0);
    await body(await api(`/api/data/replay?project_id=${p.id}&id=nosuchsession&day=${day}`, { token: a.token }), 404);
  });

  it("keeps open sessions across an alarm and a restart", async () => {
    const a = await account();
    const p = await project(a.token, a.orgId);
    const t0 = Date.now() - 1000;
    const sid = sidAt(t0);
    await body(await ingest(p.public_key, crypto.randomUUID(), [ev("$pageview", sid, t0)]));
    const stub = projectStub(env, p.id);
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    await evictAllDurableObjects();
    const after = await dayFile(a.token, p.id, dayOf(t0));
    expect(after.sessions.map((s) => s.id)).toEqual([sid]);
    // The quiet-period alarm saved heatmap and replay state; the session itself stays open.
    const detail = await body(await api(`/api/data/session?project_id=${p.id}&id=${sid}`, { token: a.token }));
    expect(detail.live).toBe(true);
  });

  it("loses no replay, heatmap or session data when evicted before any flush", async () => {
    const a = await account();
    const p = await project(a.token, a.orgId);
    const vid = crypto.randomUUID();
    const t0 = Date.now() - 3000;
    const sid = sidAt(t0);
    const day = dayOf(t0);
    const f0 = await frame(0, [{ type: 4, data: { href: `${SITE}/pricing`, width: 1280, height: 800 }, timestamp: t0 }]);
    const f1 = await frame(1, [{ type: 3, data: { source: 2, type: 2, id: 7 }, timestamp: t0 + 900 }]);
    await body(await ingest(p.public_key, vid, [ev("$pageview", sid, t0)], { rs: sid, frames: [f0] }));
    await body(
      await ingest(p.public_key, vid, [ev("$click", sid, t0 + 900, { pr: { selector: "button#buy", text: "Buy now", ex: 0.5, ey: 0.5, x: 640, y: 400 } })], { rs: sid, frames: [f1] }),
    );

    const replayBytes = async () => new Uint8Array(await (await api(`/api/data/replay?project_id=${p.id}&id=${sid}&day=${day}`, { token: a.token })).arrayBuffer());
    const clicks = async () => {
      const heat = await body(await api(`/api/data/heat?project_id=${p.id}&path=/pricing&days=${day}`, { token: a.token }));
      return heat.parts.reduce((n: number, part: { d: { desktop?: { clicks: number } } }) => n + (part.d.desktop?.clicks ?? 0), 0);
    };

    // Evicted while everything is still only buffered (no alarm has run).
    await evictAllDurableObjects();
    expect(await replayBytes()).toEqual(concat([f0, f1]));
    expect(await clicks()).toBe(1);
    const detail = await body(await api(`/api/data/session?project_id=${p.id}&id=${sid}`, { token: a.token }));
    expect(detail.log.map((e: { event: string }) => e.event)).toEqual(["$pageview", "$click"]);
    const status = await body(await api(`/api/projects/${p.id}/install-status`, { token: a.token }));
    expect(status.installed).toBe(true); // counters are saved at most once a minute, so only "installed" is exact here

    // After the write-out the pending copies are gone and nothing is counted twice, even across another restart.
    await projectStub(env, p.id).flushAll();
    await evictAllDurableObjects();
    expect(await replayBytes()).toEqual(concat([f0, f1]));
    expect(await clicks()).toBe(1);
  });

  it("reads the phone's model from user agents that still have it", () => {
    const android = (inside: string) => `Mozilla/5.0 (${inside}) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36`;
    const model = (ua: string) => parseUA(ua).model;
    expect(model(android("Linux; Android 14; Pixel 8 Build/UD1A.230803.041; wv"))).toBe("Pixel 8"); // a web view
    expect(model(android("Linux; Android 13; SAMSUNG SM-S918B"))).toBe("SM-S918B");
    expect(model(android("Linux; U; Android 12; en-in; CPH2205 Build/SP1A.210812.016"))).toBe("CPH2205");
    expect(model("Dalvik/2.1.0 (Linux; U; Android 14; moto g54 5G Build/U1TDS34.94-12-9)")).toBe("moto g54 5G");
    expect(model(IPHONE)).toBe("iPhone");
    for (const ua of [android("Linux; Android 10; K"), "Mozilla/5.0 (Android 14; Mobile; rv:131.0) Gecko/131.0 Firefox/131.0", CHROME]) expect(model(ua)).toBe("");
  });

  it("keeps an error's message in the session log when its stack is too long", () => {
    const stack = "at f (cart.tsx:88:12)\n".repeat(200);
    expect(smallProps({ message: "TypeError: Cart total is not a number", source: "cart.tsx:88", stack, fatal: true })).toEqual({
      message: "TypeError: Cart total is not a number",
      source: "cart.tsx:88",
      fatal: true,
      _truncated: true,
    });
    expect(smallProps({ note: "x".repeat(5000) })).toEqual({ note: `${"x".repeat(200)}…`, _truncated: true });
    expect(smallProps({ a: 1 })).toEqual({ a: 1 });
  });

  it("reads the iOS version from Safari's own version once WebKit froze the system's", () => {
    const iphone = (os: string, rest: string) => `Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${rest}`;
    expect(parseUA(iphone("18_6", "Version/26.1 Mobile/15E148 Safari/604.1")).osVersion).toBe("26.1");
    expect(parseUA(iphone("18_1", "Version/18.1 Mobile/15E148 Safari/604.1")).osVersion).toBe("18.1");
    // Chrome on an iPhone and web views have no version of their own: the frozen one is all there is.
    expect(parseUA(iphone("18_6", "CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1")).osVersion).toBe("18.6");
    expect(parseUA(iphone("18_7", "Mobile/15E148")).osVersion).toBe("18.7");
  });

  it("records location, network and device details, and drops the IP when the site asks", async () => {
    const a = await account();
    const p = await project(a.token, a.orgId);
    const vid = crypto.randomUUID();
    const t0 = Date.now() - 4000;
    const sid = sidAt(t0);
    const cf = { country: "IN", city: "Bengaluru", region: "Karnataka", postalCode: "560001", latitude: "12.97194", longitude: "77.59369", timezone: "Asia/Kolkata", asn: 24560, asOrganization: "Bharti Airtel", continent: "AS" };
    const d = { sc: "1920x1080", vp: "1280x720", dpr: 1.5, cd: 24, cpu: 8, mem: 8, tp: 0, ln: "en-IN", lns: "en-IN,en,hi", tz: "Asia/Kolkata", cs: "dark", net: "4g", dl: 10, rtt: 50, vn: 3, ck: 1, bogus: "x", sc2: 1 };
    await body(await ingest(p.public_key, vid, [ev("$pageview", sid, t0)], { d, cf, headers: { "CF-Connecting-IP": "203.0.113.7" } }));
    // The GPU and client hints arrive with a later upload; bad values are dropped, first values win.
    const later = { gpu: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x2504) Direct3D11 vs_5_0 ps_5_0, D3D11)", mdl: "x".repeat(500), osv: "15.0.0", sc: "999x999", cpu: "lots", dpr: 99 };
    await body(await ingest(p.public_key, vid, [ev("$click", sid, t0 + 500, { pr: { selector: "a" } })], { d: later, cf, headers: { "CF-Connecting-IP": "203.0.113.7" } }));

    const rec = (await dayFile(a.token, p.id, dayOf(t0))).sessions.find((s) => s.id === sid)!;
    expect(rec.gx).toEqual({ ip: "203.0.113.7", ci: "Bengaluru", rg: "Karnataka", pc: "560001", la: 12.972, lo: 77.594, tz: "Asia/Kolkata", isp: "Bharti Airtel", asn: 24560, ct: "AS" });
    expect(rec.dx).toMatchObject({ sc: "1920x1080", vp: "1280x720", dpr: 1.5, cpu: 8, mem: 8, cs: "dark", vn: 3, osv: "15.0.0", ubv: "131", uosv: "10.0" });
    expect(rec.dx!.gpu).toContain("RTX 3060");
    expect(rec.dx!.mdl).toHaveLength(80);
    expect(rec.dx).not.toHaveProperty("bogus");

    // Saved records keep the details.
    await projectStub(env, p.id).flushAll();
    expect((await dayFile(a.token, p.id, dayOf(t0))).sessions.find((s) => s.id === sid)!.gx!.ci).toBe("Bengaluru");

    // Hosting networks are flagged; with "Store IP addresses" off the IP is not kept.
    await body(await api(`/api/projects/${p.id}`, { method: "PATCH", token: a.token, body: JSON.stringify({ settings: { store_ip: false } }) }));
    const sid2 = sidAt(Date.now());
    await body(await ingest(p.public_key, crypto.randomUUID(), [ev("$pageview", sid2, Date.now())], { cf: { ...cf, asOrganization: "DigitalOcean, LLC" }, headers: { "CF-Connecting-IP": "198.51.100.9" } }));
    const rec2 = (await dayFile(a.token, p.id, dayOf(Date.now()))).sessions.find((s) => s.id === sid2)!;
    expect(rec2.gx).toMatchObject({ ci: "Bengaluru", dc: 1 });
    expect(rec2.gx).not.toHaveProperty("ip");
    const settings = (await body(await api(`/api/projects/${p.id}`, { token: a.token }))).settings;
    expect(settings.store_ip).toBe(false);
  });

  it("records app sessions: screens, app version, platform, start time and where the app was opened from", async () => {
    const a = await account();
    const make = (body_: Record<string, unknown>) => api("/api/projects", { method: "POST", token: a.token, body: JSON.stringify({ organization_id: a.orgId, name: "Shop app", ...body_ }) });
    const p = await body(await make({ kind: "app", domain: " com.Example.Shop " }), 201);
    expect(p).toMatchObject({ kind: "app", domain: "com.example.shop" });
    expect((await body(await make({}), 201)).kind).toBe("web");
    await body(await make({ kind: "app", domain: "https://example.com/" }), 422);
    await body(await make({ kind: "desktop" }), 422);

    const vid = crypto.randomUUID();
    const t0 = Date.now() - 9000;
    const sid = sidAt(t0);
    const day = dayOf(t0);
    const screen = (name: string) => `app://com.example.shop/${encodeURIComponent(name)}`;
    const app = { pl: "Android", id: "com.example.shop", v: "2.4.1", b: "241", fw: "flutter", sdk: "0.1.0", in: "com.android.vending", junk: "x" };
    const d = { mf: "Google", mdl: "Pixel 8", osv: "15", api: 35, ff: "phone", sc: "412x915", vp: "412x868", fsz: 1.15, car: "Jio", bt: 64, bc: 1, emu: 1, mem: 8, vn: 3 };
    const appEv = (name: string, at: number, url: string, extra: Record<string, unknown> = {}) => ev(name, sid, at, { url, vh: 868, dh: 868, dw: 412, ...extra });
    const events = [
      appEv("$app_open", t0, screen("Home"), { pr: { cold: true, start_ms: 812.4 } }),
      appEv("$pageview", t0 + 10, screen("Home") + "?utm_source=diwali&utm_medium=social", { p: "view-1", r: "android-app://com.whatsapp" }),
      appEv("$click", t0 + 2000, screen("Home"), { p: "view-1", pr: { selector: "#buy", text: "Buy now", x: 200, y: 700, ex: 0.5, ey: 0.5 } }),
      appEv("$pageleave", t0 + 2100, screen("Home"), { p: "view-1", pr: { engaged_ms: 2100, total_engaged_ms: 2100, duration_ms: 2100 } }),
      appEv("$pageview", t0 + 2110, screen("Product details"), { p: "view-2" }),
      appEv("$exception", t0 + 3000, screen("Product details"), { p: "view-2", pr: { message: "Bad state: no element", source: "cart.dart:41" } }),
      appEv("$engagement", t0 + 8000, screen("Product details"), { p: "view-2", pr: { engaged_ms: 5800 } }),
      appEv("$app_background", t0 + 8000, screen("Product details"), { p: "view-2" }),
    ];
    const sent = await body(await ingest(p.public_key, vid, events, { a: app, d, ua: "ShopBot/1.0 Dart/3.9 (dart:io)" }));
    expect(sent.accepted).toBe(8);
    expect(sent.config).not.toHaveProperty("store_ip");

    const rec = (await dayFile(a.token, p.id, day)).sessions.find((s) => s.id === sid)!;
    expect(rec).toMatchObject({ os: "Android", br: "2.4.1", dv: "mobile", en: 7900, st: 812, ch: "social", rf: "whatsapp.com", us: "diwali", um: "social" });
    expect(rec.ax).toEqual({ pl: "android", id: "com.example.shop", v: "2.4.1", b: "241", fw: "flutter", sdk: "0.1.0", in: "com.android.vending" });
    expect(rec.dx).toEqual({ mf: "Google", mdl: "Pixel 8", osv: "15", api: 35, ff: "phone", sc: "412x915", vp: "412x868", fsz: 1.15, car: "Jio", bt: 64, bc: 1, emu: 1, mem: 8, vn: 3 });
    expect(rec.pv.map((v) => v.p)).toEqual(["/Home", "/Product details"]);
    expect(rec.pv[1]).toMatchObject({ en: 5800 });
    expect(rec.ev.map((e) => e[1])).toEqual(["$app_open", "$pageview", "$click", "$pageview", "$exception", "$app_background"]);
    expect(rec.er).toEqual([["Bad state: no element", "cart.dart:41"]]);

    // Taps land on the screen's heatmap under its readable name.
    const heat = await body(await api(`/api/data/heat?project_id=${p.id}&path=${encodeURIComponent("/Home")}&days=${day}`, { token: a.token }));
    expect(heat.parts[0].d.mobile.clicks).toBe(1);

    // App screens are only accepted from an app upload; a website's bot filter does not apply to apps.
    expect((await body(await ingest(p.public_key, vid, [appEv("$pageview", Date.now(), screen("Home"))]))).accepted).toBe(0);
    expect((await body(await ingest(p.public_key, vid, [ev("$pageview", sid, Date.now())], { ua: "ShopBot/1.0" }))).accepted).toBe(0);

    // "Allowed domains" holds app ids for an app.
    await body(await api(`/api/projects/${p.id}`, { method: "PATCH", token: a.token, body: JSON.stringify({ settings: { allowed_domains: ["com.example.shop"] } }) }));
    const other = [ev("$pageview", sid, Date.now(), { url: "app://com.copycat.shop/Home" })];
    expect((await body(await ingest(p.public_key, vid, other, { a: { ...app, id: "com.copycat.shop" } }))).accepted).toBe(0);
    expect((await body(await ingest(p.public_key, vid, [appEv("$pageview", Date.now(), screen("Home"))], { a: app }))).accepted).toBe(1);

    // Desktop and tablet apps, and opening from a launcher or the app's store page.
    const one = async (aInfo: Record<string, unknown>, dInfo: Record<string, unknown>, r?: string) => {
      const id = sidAt(Date.now());
      await body(await ingest(p.public_key, crypto.randomUUID(), [ev("$pageview", id, Date.now(), { url: screen("Home"), r })], { a: { ...app, ...aInfo }, d: dInfo }));
      return (await dayFile(a.token, p.id, dayOf(Date.now()))).sessions.find((s) => s.id === id)!;
    };
    expect(await one({ pl: "windows", fw: "electron" }, {})).toMatchObject({ os: "Windows", dv: "desktop", ch: "direct" });
    expect(await one({ pl: "ios" }, { mdl: "iPad Pro 11-inch" }, "android-app://com.google.android.apps.nexuslauncher")).toMatchObject({ os: "iOS", dv: "tablet", ch: "direct", rf: "" });
    expect(await one({}, { ff: "phone" }, "android-app://com.android.vending")).toMatchObject({ ch: "app_store", rf: "play.google.com" });
    expect(await one({}, { ff: "phone" }, "android-app://com.google.android.gm")).toMatchObject({ ch: "email", rf: "gmail.com" });

    // An error that ended the app is a crash; one it survived is not.
    const crashed = sidAt(Date.now());
    const boom = (message: string, fatal: boolean) => ev("$exception", crashed, Date.now(), { url: screen("Home"), pr: { message, source: "home.dart:7", fatal } });
    await body(await ingest(p.public_key, crypto.randomUUID(), [boom("Timeout", false), boom("Null check", true)], { a: app, d }));
    const last = (await dayFile(a.token, p.id, dayOf(Date.now()))).sessions.find((s) => s.id === crashed)!;
    expect(last).toMatchObject({ er: [["Timeout", "home.dart:7"], ["Null check", "home.dart:7", 1]], cr: 1 });

    // Somebody writing their own client may send the JSON over several lines.
    const id = sidAt(Date.now());
    const head = { k: p.public_key, v: crypto.randomUUID(), t: Date.now(), a: app, e: [ev("$pageview", id, Date.now(), { url: screen("Home") })] };
    const pretty = await body(await exports.default.fetch(new Request(ORIGIN + "/i", { method: "POST", body: JSON.stringify(head, null, 2) })));
    expect(pretty.accepted).toBe(1);
    await body(await exports.default.fetch(new Request(ORIGIN + "/i", { method: "POST", body: "{\n" })), 400);
  });

  it("reopens a saved session when a late event arrives", async () => {
    const a = await account();
    const p = await project(a.token, a.orgId);
    const vid = crypto.randomUUID();
    const t0 = Date.now() - 40 * 60_000;
    const sid = sidAt(t0);
    await body(await ingest(p.public_key, vid, [ev("$pageview", sid, t0)]));
    await projectStub(env, p.id).flushAll();
    await evictAllDurableObjects();
    const late = await body(await ingest(p.public_key, vid, [ev("$pageview", sid, Date.now(), { p: "pv-2", url: `${SITE}/checkout` })]));
    expect(late.accepted).toBe(1);
    await projectStub(env, p.id).flushAll();
    const sessions = (await dayFile(a.token, p.id, dayOf(t0))).sessions;
    expect(sessions).toHaveLength(1);
    expect(sessions[0].pv.map((v) => v.p)).toEqual(["/pricing", "/checkout"]);
  });

  it("deletes one visitor's data and bumps the cache epoch", async () => {
    const a = await account();
    const p = await project(a.token, a.orgId);
    const t0 = Date.now() - 2000;
    const gone = crypto.randomUUID();
    const kept = crypto.randomUUID();
    await body(await ingest(p.public_key, gone, [ev("$pageview", sidAt(t0), t0)]));
    await body(await ingest(p.public_key, kept, [ev("$pageview", sidAt(t0 + 1), t0 + 1)]));
    await projectStub(env, p.id).flushAll();
    const epoch = (await body(await api(`/api/data/index?project_id=${p.id}`, { token: a.token }))).epoch;

    const del = await body(await api(`/api/projects/${p.id}/data/delete`, { method: "POST", token: a.token, body: JSON.stringify({ visitor_id: gone }) }));
    expect(del).toMatchObject({ status: "completed", sessions_deleted: 1 });
    const left = (await dayFile(a.token, p.id, dayOf(t0))).sessions;
    expect(left.map((s) => s.vid)).toEqual([kept]);
    expect((await body(await api(`/api/data/index?project_id=${p.id}`, { token: a.token }))).epoch).toBeGreaterThan(epoch);
    const row = await env.DB.prepare("SELECT status FROM deletion_requests WHERE id = ?").bind(del.id).first<{ status: string }>();
    expect(row?.status).toBe("completed");
  });

  it("stops accepting events past the monthly quota", async () => {
    const a = await account();
    const p = await project(a.token, a.orgId);
    await env.DB.prepare("UPDATE subscriptions SET monthly_event_quota = 2 WHERE organization_id = ?").bind(a.orgId).run();
    const vid = crypto.randomUUID();
    const sid = sidAt(Date.now());
    const first = await body(await ingest(p.public_key, vid, [ev("$pageview", sid, Date.now()), ev("a", sid, Date.now()), ev("b", sid, Date.now())]));
    expect(first.accepted).toBe(3);
    const second = await body(await ingest(p.public_key, vid, [ev("c", sid, Date.now())]));
    expect(second).toMatchObject({ accepted: 0, quota: 1 });
  });
});

describe("misc", () => {
  it("reports AI availability and handles unknown routes", async () => {
    const a = await account();
    expect(await body(await api("/api/ai/status", { token: a.token }))).toEqual({ llm: false, model: null });
    await body(await api("/api/nope", { token: a.token }), 404);
    await body(await api("/api/auth/me", { method: "PUT", token: a.token }), 405);
    await body(await api("/api/health"));
  });
});
