/**
 * Device details sent with each upload: screen, hardware, locale and network hints the browser exposes without a
 * permission prompt. Collected once per page load; the high-entropy client hints (device model, OS version, full
 * browser version) arrive asynchronously in Chromium browsers and are merged in when ready.
 */

/** Wire format: short keys, every field optional. */
export interface DeviceInfo {
  /** Screen size in CSS px, "1920x1080". */
  sc?: string;
  /** Viewport at load, "1280x720". */
  vp?: string;
  dpr?: number;
  /** Colour depth in bits. */
  cd?: number;
  /** GPU renderer and vendor (WebGL). */
  gpu?: string;
  gv?: string;
  /** Logical CPU cores, device memory in GB (Chromium rounds it). */
  cpu?: number;
  mem?: number;
  /** Max touch points (0 = no touch). */
  tp?: number;
  /** Primary language, then all preferred languages. */
  ln?: string;
  lns?: string;
  /** IANA timezone. */
  tz?: string;
  /** "dark" or "light". */
  cs?: string;
  /** Prefers reduced motion. */
  rm?: 1;
  /** Network: effective type ("4g"), downlink Mbps, round-trip ms, data saver. */
  net?: string;
  dl?: number;
  rtt?: number;
  sd?: 1;
  /** Client hints: device model, OS version, CPU architecture, full browser version. */
  mdl?: string;
  osv?: string;
  arch?: string;
  bv?: string;
  /** Visitor's session number in this browser (1 = first visit). */
  vn?: number;
  /** Cookies enabled. */
  ck?: 0 | 1;
  /** In an app on a phone or tablet: which of the two. */
  ff?: "phone" | "tablet";
  /** Manufacturer, from an app's device plugin. */
  mf?: string;
}

interface UAData {
  brands?: { brand: string; version: string }[];
  getHighEntropyValues?: (hints: string[]) => Promise<Record<string, unknown>>;
}

function gpu(): { gpu?: string; gv?: string } {
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl") || canvas.getContext("experimental-webgl")) as WebGLRenderingContext | null;
    if (!gl) return {};
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
    const vendor = String(gl.getParameter(ext ? ext.UNMASKED_VENDOR_WEBGL : gl.VENDOR) ?? "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return { gpu: renderer.slice(0, 160) || undefined, gv: vendor.slice(0, 80) || undefined };
  } catch {
    return {};
  }
}

const media = (q: string) => {
  try {
    return window.matchMedia(q).matches;
  } catch {
    return false;
  }
};

/** Synchronous part. With `withGpu`, also probes WebGL (one context, released right away): run that when idle. */
export function collectDevice(withGpu: boolean): DeviceInfo {
  const n = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { effectiveType?: string; downlink?: number; rtt?: number; saveData?: boolean };
  };
  const s = window.screen;
  const d: DeviceInfo = {
    sc: s ? `${s.width}x${s.height}` : undefined,
    vp: `${window.innerWidth}x${window.innerHeight}`,
    dpr: Math.round((window.devicePixelRatio || 1) * 100) / 100,
    cd: s?.colorDepth || undefined,
    cpu: n.hardwareConcurrency || undefined,
    mem: n.deviceMemory || undefined,
    tp: typeof n.maxTouchPoints === "number" ? n.maxTouchPoints : undefined,
    ln: n.language || undefined,
    lns: n.languages?.length ? n.languages.slice(0, 6).join(",") : undefined,
    cs: media("(prefers-color-scheme: dark)") ? "dark" : "light",
    rm: media("(prefers-reduced-motion: reduce)") ? 1 : undefined,
    net: n.connection?.effectiveType,
    dl: n.connection?.downlink,
    rtt: n.connection?.rtt,
    sd: n.connection?.saveData ? 1 : undefined,
    ck: n.cookieEnabled ? 1 : 0,
    ...(withGpu ? gpu() : {}),
  };
  try {
    d.tz = Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    /* old browser */
  }
  return d;
}

interface DevicePlugins {
  /** @capacitor/device */
  Capacitor?: { Plugins?: { Device?: { getInfo?: () => Promise<Record<string, unknown>> } } };
  /** cordova-plugin-device */
  device?: Record<string, unknown>;
}

const text = (v: unknown, max: number) => (typeof v === "string" && v && v !== "unknown" ? v.slice(0, max) : undefined);

/**
 * In a Capacitor or Cordova app with the device plugin: the system's real version (web views stopped telling it with
 * iOS 26), the model and its maker. Not the device's name, which is often the owner's. Resolves {} without the plugin.
 */
export async function collectAppHints(): Promise<DeviceInfo> {
  const w = window as unknown as DevicePlugins;
  try {
    const getInfo = w.Capacitor?.Plugins?.Device?.getInfo;
    const info = getInfo ? await getInfo() : w.device;
    const out: DeviceInfo = {};
    if (!info || typeof info !== "object") return out;
    const [osv, mdl, mf] = [text(info.osVersion ?? info.version, 40), text(info.model, 80), text(info.manufacturer, 60)];
    if (osv) out.osv = osv;
    if (mdl) out.mdl = mdl;
    if (mf) out.mf = mf;
    return out;
  } catch {
    return {};
  }
}

/** Chromium client hints: phone model, OS version, architecture, full browser version. Resolves {} elsewhere. */
export async function collectHints(): Promise<DeviceInfo> {
  const ua = (navigator as Navigator & { userAgentData?: UAData }).userAgentData;
  if (!ua?.getHighEntropyValues) return {};
  try {
    const h = await ua.getHighEntropyValues(["model", "platformVersion", "architecture", "bitness", "fullVersionList"]);
    const list = (h.fullVersionList as { brand: string; version: string }[] | undefined) ?? [];
    const brand = list.find((b) => !/not.?a.?brand|chromium/i.test(b.brand)) ?? list.find((b) => /chromium/i.test(b.brand));
    const arch = [h.architecture, h.bitness ? `${h.bitness}-bit` : ""].filter(Boolean).join(" ");
    return {
      mdl: typeof h.model === "string" && h.model ? h.model.slice(0, 80) : undefined,
      osv: typeof h.platformVersion === "string" && h.platformVersion ? h.platformVersion.slice(0, 40) : undefined,
      arch: arch ? String(arch).slice(0, 40) : undefined,
      bv: brand ? `${brand.brand} ${brand.version}`.slice(0, 80) : undefined,
    };
  } catch {
    return {};
  }
}
