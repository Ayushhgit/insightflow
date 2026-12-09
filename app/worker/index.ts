/**
 * InsightFlow Worker. Static assets (dashboard, tracker.js, recorder.js) are served by Cloudflare before this code
 * runs; only /api/* and /i reach it. See docs/architecture.md.
 */
import { errorResponse, json } from "./http";
import { handleIngest } from "./ingest";
import { Router } from "./router";
import { aiRoutes } from "./routes/ai";
import { authRoutes } from "./routes/auth";
import { dataRoutes } from "./routes/data";
import { orgRoutes } from "./routes/orgs";
import { projectRoutes } from "./routes/projects";

export { ProjectDO } from "./do/project";
export { StoreDO } from "./do/store";

const router = new Router();
authRoutes(router);
orgRoutes(router);
projectRoutes(router);
dataRoutes(router);
aiRoutes(router);
router.get("/api/health", () => json({ status: "ok" }));

export default {
  async fetch(req, env, exec): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/i") {
      try {
        return await handleIngest(req, env);
      } catch (e) {
        const res = errorResponse(e);
        res.headers.set("Access-Control-Allow-Origin", "*");
        return res;
      }
    }
    if (!url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    const m = router.match(req.method, url.pathname);
    if (m === null) return json({ detail: "Not found" }, 404);
    if (m === "method") return json({ detail: "Method not allowed" }, 405);
    try {
      return await m.handler({ req, env, exec, url, params: m.params });
    } catch (e) {
      return errorResponse(e);
    }
  },

  /** Daily housekeeping of the account database. Analytics data expires inside its own storage objects. */
  async scheduled(_event, env): Promise<void> {
    const cutoff = new Date(Date.now() - 7 * 86_400_000).toISOString();
    await env.DB.batch([
      env.DB.prepare("DELETE FROM refresh_tokens WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)").bind(new Date().toISOString(), cutoff),
      env.DB.prepare("DELETE FROM invitations WHERE created_at < ?").bind(new Date(Date.now() - 90 * 86_400_000).toISOString()),
      env.DB.prepare("UPDATE users SET locked_until = NULL WHERE locked_until IS NOT NULL AND locked_until < ?").bind(new Date().toISOString()),
    ]);
  },
} satisfies ExportedHandler<Env>;
