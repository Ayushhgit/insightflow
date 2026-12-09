// Applies D1 migrations to the local dev database through the dev server's local explorer API.
// (`cf d1 migrations apply --local` needs a database ID, which a not-yet-deployed binding does not have.)
// Usage: start `npm run dev`, then `npm run db:migrate:local [-- http://localhost:5173]`.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const base = (process.argv[2] || process.env.APP_URL || "http://localhost:5173").replace(/\/+$/, "");
const explorer = `${base}/cdn-cgi/local/explorer/api/d1/database`;

async function call(url, init) {
  const r = await fetch(url, init);
  const body = await r.json().catch(() => null);
  if (!r.ok || !body?.success) throw new Error(`${init?.method ?? "GET"} ${url} → ${r.status} ${JSON.stringify(body?.errors ?? body)}`);
  return body.result;
}

const dbs = await call(explorer);
const db = dbs.find((d) => d.name === "DB") ?? dbs[0];
if (!db) throw new Error("No local D1 database found; is the dev server running?");
const sql = (statement) =>
  call(`${explorer}/${encodeURIComponent(db.uuid)}/raw`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sql: statement }) });

await sql("CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)");
const done = new Set((await sql("SELECT name FROM d1_migrations"))[0].results.rows.map((r) => r[0]));
const dir = fileURLToPath(new URL("../migrations/", import.meta.url));
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
let applied = 0;
for (const f of files) {
  if (done.has(f)) continue;
  await sql(readFileSync(dir + f, "utf8"));
  await sql(`INSERT INTO d1_migrations (name) VALUES ('${f.replace(/'/g, "''")}')`);
  console.log(`applied ${f}`);
  applied++;
}
console.log(applied ? `${applied} migration(s) applied to local D1 (${db.uuid})` : "local D1 is up to date");
