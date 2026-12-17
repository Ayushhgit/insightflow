/**
 * The built package (npm run build), loaded the way Metro's runtime loads it. Metro reports a module that fails to load as
 * a fatal error, which closes the app, unless another module is being loaded at that moment.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as fflate from "fflate";
import * as react from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as reactNative from "./react-native";

const DIST = fileURLToPath(new URL("../dist/", import.meta.url));

/** Like metroRequire() and guardedLoadModule() in metro-runtime/src/polyfills/require.js. */
function metro(installed: Record<string, () => unknown>) {
  const modules: Record<string, () => unknown> = { react: () => react, "react-native": () => reactNative, fflate: () => fflate, ...installed };
  const loaded = new Map<string, unknown>();
  const fatal: string[] = [];
  let loading = false;
  const load = (id: string): unknown => {
    if (modules[id]) return modules[id]();
    if (!path.isAbsolute(id)) throw new Error(`Requiring unknown module "${id}"`);
    const m = { exports: {} };
    loaded.set(id, m.exports);
    new Function("require", "module", "exports", readFileSync(id, "utf8"))((name: string) => require(path.dirname(id), name), m, m.exports);
    return m.exports;
  };
  const require = (from: string, name: string): unknown => {
    const id = name.startsWith(".") ? `${path.resolve(from, name)}.js` : name;
    if (loaded.has(id)) return loaded.get(id);
    if (loading) return load(id);
    loading = true;
    try {
      return load(id);
    } catch (e) {
      fatal.push(String(e));
    } finally {
      loading = false;
    }
  };
  return { fatal, require: (name: string) => require(DIST, name) as never };
}

let heads: { a?: Record<string, unknown>; d?: Record<string, unknown>; e: { n: string }[] }[] = [];

beforeEach(() => {
  reactNative.device.reset();
  heads = [];
  vi.stubGlobal("requestAnimationFrame", (f: () => void) => setTimeout(f, 1));
  vi.stubGlobal("fetch", async (_url: string, init: { body: string | Uint8Array }) => {
    const text = typeof init.body === "string" ? init.body : new TextDecoder().decode(init.body);
    heads.push(JSON.parse(text.split("\n")[0]));
    return new Response(JSON.stringify({ ok: 1, config: {} }));
  });
});
afterEach(() => vi.unstubAllGlobals());

async function launch(installed: Record<string, () => unknown>) {
  const app = metro(installed);
  const { InsightFlow } = app.require("./index") as { InsightFlow: import("../src/api").InsightFlowApi };
  InsightFlow.start({ projectId: "if_key", apiHost: "https://if.test", captureReplay: false } as never);
  await vi.waitFor(() => expect(heads.some((h) => h.e.some((e) => e.n === "$app_open"))).toBe(true), { timeout: 6000 });
  return { ...app, head: heads.find((h) => h.e.length)! };
}

it("has been built", () => expect(existsSync(`${DIST}index.js`), "run npm run build first").toBe(true));

it("starts in an app that has none of the optional modules", async () => {
  const { fatal, head } = await launch({});
  expect(fatal).toEqual([]);
  expect(head.a).toMatchObject({ pl: "android", fw: "react-native" });
}, 10_000);

it("starts when an optional module is installed but not built into the app", async () => {
  const broken = (name: string) => () => {
    throw new Error(`Cannot find native module '${name}'`);
  };
  const { fatal, head } = await launch({
    "@react-native-async-storage/async-storage": broken("AsyncStorage"),
    "react-native-mmkv": broken("MMKV"),
    "expo-battery": broken("ExpoBattery"),
    "expo-device": () => ({ modelName: "Pixel 8 Pro", manufacturer: "Google" }),
    "expo-application": () => ({ applicationId: "com.example.shop", nativeApplicationVersion: "2.4.1", nativeBuildVersion: "241" }),
  });
  expect(fatal).toEqual([]);
  expect(head.a).toMatchObject({ id: "com.example.shop", v: "2.4.1", b: "241" });
  expect(head.d).toMatchObject({ mdl: "Pixel 8 Pro" });
}, 10_000);
