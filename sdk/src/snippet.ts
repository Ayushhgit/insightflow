/**
 * Script-tag entry (dist/tracker.js):
 *   <script async src="https://api.example.com/tracker.js" data-project-id="PROJECT_KEY"></script>
 * Optional attributes: data-api-host, data-replay="false", data-require-consent="true", data-debug="true", and inside an
 * app (Electron, Tauri, Capacitor, Cordova) data-app-id and data-app-version.
 * Calls made before load can be queued: window.insightflowq = [["track", "signup", {...}]].
 */
import InsightFlow from "./index";

type QueuedCall = [string, ...unknown[]];

declare global {
  interface Window {
    InsightFlow?: typeof InsightFlow;
    insightflowq?: QueuedCall[] | { push: (c: QueuedCall) => void };
  }
}

(function boot() {
  if (window.InsightFlow) return;
  const script =
    (document.currentScript as HTMLScriptElement | null) ||
    (document.querySelector("script[data-project-id][src*='tracker']") as HTMLScriptElement | null);
  const attr = (n: string) => script?.getAttribute(`data-${n}`) ?? undefined;
  const projectId = attr("project-id");
  window.InsightFlow = InsightFlow;
  const run = (call: QueuedCall) => {
    const [method, ...args] = call;
    const fn = (InsightFlow as unknown as Record<string, (...a: unknown[]) => unknown>)[method];
    if (typeof fn === "function") fn(...args);
  };
  const queued = Array.isArray(window.insightflowq) ? window.insightflowq : [];
  window.insightflowq = { push: run };
  if (projectId) {
    let apiHost = attr("api-host");
    if (!apiHost && script?.src) apiHost = new URL(script.src, location.href).origin;
    InsightFlow.init({
      projectId,
      apiHost,
      captureSessions: attr("replay") !== "false",
      requireConsent: attr("require-consent") === "true",
      respectDoNotTrack: attr("respect-dnt") === "true",
      debug: attr("debug") === "true",
      app: attr("app-id") ? { id: attr("app-id"), version: attr("app-version"), build: attr("app-build") } : undefined,
    });
  }
  queued.forEach(run);
})();
