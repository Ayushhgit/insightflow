// Creates an account and an app project on a running InsightFlow server, for the app SDK tests.
// Usage: node e2e/apps/setup.mjs [--id com.example.app] [--device-host http://10.0.2.2:5190]
// Writes e2e/apps/.state.json and, on GitHub Actions, IF_KEY / IF_HOST / IF_PROJECT to the job's environment.
import { execFileSync } from "node:child_process";
import { pbkdf2Sync, randomUUID } from "node:crypto";
import { appendFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const APP = (process.env.APP_URL || "http://localhost:5190").replace(/\/+$/, "");
const deviceHost = arg("device-host", APP);
const appId = arg("id", "dev.insightflow.cornershop");

async function call(path, init = {}) {
  const r = await fetch(`${APP}/api${path}`, init);
  const text = await r.text();
  if (!r.ok) throw new Error(`${init.method ?? "GET"} ${path} → ${r.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const health = await call("/health");
if (health.status !== "ok") throw new Error(`server not healthy: ${JSON.stringify(health)}`);
if (/^http:\/\/(localhost|127\.0\.0\.1)/.test(APP)) {
  execFileSync(process.execPath, [fileURLToPath(new URL("../../app/scripts/migrate-local.mjs", import.meta.url)), APP], { stdio: "inherit" });
}

const email = `apps-${Date.now()}@example.com`;
const password = `apps-${randomUUID()}`; // random per run: the account may live on a reachable server
// Same derivation as app/shared/kdf.ts: the password itself is never sent.
const stretched = "pbkdf2-sha256:" + pbkdf2Sync(password, `insightflow:v1:${email}`, 600_000, 32, "sha256").toString("base64");
const json = { "Content-Type": "application/json" };
const reg = await call("/auth/register", { method: "POST", headers: json, body: JSON.stringify({ email, password: stretched, name: "App tests" }) });
const headers = { ...json, Authorization: `Bearer ${reg.access_token}` };
const me = await call("/auth/me", { headers });
const project = await call("/projects", {
  method: "POST",
  headers,
  body: JSON.stringify({ organization_id: me.organizations[0].id, name: "Corner Shop", kind: "app", domain: appId }),
});
await call(`/projects/${project.id}`, { method: "PATCH", headers, body: JSON.stringify({ settings: { conversion_events: ["checkout_started"] } }) });

const state = { email, password, token: reg.access_token, projectId: project.id, publicKey: project.public_key, startedAt: Date.now() };
writeFileSync(fileURLToPath(new URL("./.state.json", import.meta.url)), JSON.stringify(state, null, 2));
if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, `IF_KEY=${project.public_key}\nIF_HOST=${deviceHost}\nIF_PROJECT=${project.id}\n`);
console.log(`IF_KEY=${project.public_key}\nIF_HOST=${deviceHost}\nIF_PROJECT=${project.id}`);
