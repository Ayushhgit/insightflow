/** Stand-in for the parts of React Native the SDK uses, driven by the tests. The real thing is covered by e2e/apps. */
type Listener = (v: never) => void;

const listeners: Record<string, Set<Listener>> = {};
const on = (name: string, f: Listener) => {
  (listeners[name] ??= new Set()).add(f);
  return { remove: () => listeners[name].delete(f) };
};
const fire = (name: string, v: unknown) => listeners[name]?.forEach((f) => f(v as never));

export const device = {
  state: "active" as string,
  initialUrl: null as string | null,
  window: { width: 412, height: 915, scale: 2.625, fontScale: 1 },
  reset() {
    for (const k of Object.keys(listeners)) delete listeners[k];
    device.state = "active";
    device.initialUrl = null;
  },
  background() {
    device.state = "background";
    fire("app:change", "background");
  },
  foreground() {
    device.state = "active";
    fire("app:change", "active");
  },
  openUrl(url: string) {
    fire("link:url", { url });
  },
};

export const AppState = {
  get currentState() {
    return device.state;
  },
  addEventListener: (type: string, f: Listener) => on(`app:${type}`, f),
};
export const Platform = {
  OS: "android",
  Version: 35,
  constants: { Release: "15", Model: "Pixel 8", Manufacturer: "Google", Fingerprint: "google/shiba/shiba:15/AP4A/1:user/release-keys" },
};
export const Dimensions = { get: () => device.window, addEventListener: (type: string, f: Listener) => on(`size:${type}`, f) };
export const PixelRatio = { get: () => device.window.scale, getFontScale: () => device.window.fontScale };
export const Appearance = { getColorScheme: () => "light" };
export const AccessibilityInfo = { isReduceMotionEnabled: async () => false };
export const Linking = { getInitialURL: async () => device.initialUrl, addEventListener: (type: string, f: Listener) => on(`link:${type}`, f) };
export const NativeModules = {};
/** Where each native view is, by its id. Like the old architecture, native answers a moment later, and without values for a view it left out. */
export const positions = new Map<number, [x: number, y: number, w: number, h: number]>();
export const UIManager = {
  measure(tag: number, f: (x?: number, y?: number, w?: number, h?: number, px?: number, py?: number) => void) {
    const p = positions.get(tag);
    setTimeout(() => (p ? f(0, 0, p[2], p[3], p[0], p[1]) : f()), 5);
  },
};
export const View = "RCTView";

type Style = Record<string, unknown>;
export const StyleSheet = {
  flatten(style: unknown): Style | undefined {
    if (Array.isArray(style)) return Object.assign({}, ...style.map((s) => StyleSheet.flatten(s)).filter(Boolean));
    return (style as Style) || undefined;
  },
};
