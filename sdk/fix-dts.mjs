// tsc writes extensionless relative imports in .d.ts files; Node16/NodeNext consumers need explicit ".js".
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const root = "dist/types";
const walk = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
for (const file of walk(root).filter((f) => f.endsWith(".d.ts"))) {
  const src = readFileSync(file, "utf8");
  const out = src.replace(/((?:from|import)\s*\(?\s*["'])(\.{1,2}\/[^"']+?)(["'])/g, (m, a, spec, b) => {
    if (/\.(js|mjs|cjs|json)$/.test(spec)) return m;
    const base = join(dirname(file), spec);
    if (existsSync(base + ".d.ts")) return a + spec + ".js" + b;
    if (existsSync(join(base, "index.d.ts"))) return a + spec + "/index.js" + b;
    return m;
  });
  if (out !== src) writeFileSync(file, out);
}
