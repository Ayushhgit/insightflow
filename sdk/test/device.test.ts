import { afterEach, describe, expect, it, vi } from "vitest";
import { collectAppHints } from "../src/device";

afterEach(() => vi.unstubAllGlobals());

describe("device plugins of apps", () => {
  it("take the real system version, model and maker from Capacitor, never the device's name", async () => {
    const info = { name: "Jane's iPhone", model: "iPhone16,1", operatingSystem: "ios", osVersion: "26.1", manufacturer: "Apple", webViewVersion: "26.1" };
    vi.stubGlobal("Capacitor", { Plugins: { Device: { getInfo: async () => info } } });
    expect(await collectAppHints()).toEqual({ osv: "26.1", mdl: "iPhone16,1", mf: "Apple" });
  });

  it("take them from Cordova's device plugin", async () => {
    vi.stubGlobal("device", { platform: "Android", version: "15", model: "Pixel 8", manufacturer: "Google", uuid: "x" });
    expect(await collectAppHints()).toEqual({ osv: "15", mdl: "Pixel 8", mf: "Google" });
  });

  it("leave out what the plugin does not know, and do without one", async () => {
    vi.stubGlobal("device", { version: "14", model: "unknown" });
    expect(await collectAppHints()).toEqual({ osv: "14" });
    vi.unstubAllGlobals();
    expect(await collectAppHints()).toEqual({});
    vi.stubGlobal("Capacitor", { Plugins: { Device: { getInfo: () => Promise.reject(new Error("not implemented on web")) } } });
    expect(await collectAppHints()).toEqual({});
  });
});
