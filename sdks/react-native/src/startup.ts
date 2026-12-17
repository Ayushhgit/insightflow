/** When the app was started, as far back as JavaScript can see. */

type StartupTiming = {
  startTime?: number | null;
  initializeRuntimeStart?: number | null;
  executeJavaScriptBundleEntryPointStart?: number | null;
};

/** Milliseconds from the start of the app to now, or undefined when this React Native does not say. */
export function sinceStart(): number | undefined {
  const g = globalThis as { performance?: { now?: () => number; rnStartupTiming?: StartupTiming }; __BUNDLE_START_TIME__?: number };
  const now = g.performance?.now?.();
  if (typeof now !== "number") return undefined;
  let t: StartupTiming | undefined;
  try {
    t = g.performance?.rnStartupTiming;
  } catch {
    /* not in this version */
  }
  const marks = [t?.startTime, t?.initializeRuntimeStart, t?.executeJavaScriptBundleEntryPointStart, g.__BUNDLE_START_TIME__];
  const from = marks.find((v): v is number => typeof v === "number" && v > 0 && v <= now);
  return from === undefined ? undefined : Math.round(now - from);
}
