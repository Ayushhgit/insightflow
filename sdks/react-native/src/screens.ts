/** Turns the navigation state into screen names. */
import type { NavigationLike, NavState } from "./fiber";

export interface Route {
  name: string;
  /** Default screen name: the route name, or the file path pattern in Expo Router ("/product/[id]"). */
  path: string;
  params?: Record<string, unknown>;
  /** Changes whenever a different screen, or the same screen with other parameters, is shown. */
  key: string;
}

/** Expo Router always registers these two, whatever the app's own files are called. */
const isExpoRouter = (s: NavState): boolean => !!s.routeNames?.some((n) => n === "__root" || n === "_sitemap") || s.routes.some((r) => r.name === "__root");

/** "/product/[id]" from nested route names: groups "(tabs)", the internal root and "index" are not part of the path. */
function expoPath(names: string[]): string {
  const parts = names
    .flatMap((n) => n.split("/"))
    .filter((p) => p && p !== "__root" && p !== "index" && !/^\(.*\)$/.test(p));
  return "/" + parts.join("/");
}

export function currentScreen(nav: NavigationLike): Route | null {
  const state = nav.getRootState();
  const route = nav.getCurrentRoute();
  if (!state || !route) return null;
  let path = route.name;
  if (isExpoRouter(state)) {
    const names: string[] = [];
    let s: NavState | undefined = state;
    while (s?.routes?.length) {
      const r: NavState["routes"][number] = s.routes[s.index ?? s.routes.length - 1] ?? s.routes[0];
      names.push(r.name);
      s = r.state;
    }
    // A navigator that has not rendered yet has no state; what it will open is in the parameters.
    const last = route.params as { screen?: unknown } | undefined;
    if (typeof last?.screen === "string" && names[names.length - 1] === route.name) names.push(last.screen);
    path = expoPath(names);
  }
  return { name: route.name, path, params: route.params, key: `${route.key ?? route.name}|${paramKey(route.params)}` };
}

/** Parameters only tell screens apart here; they are never sent, because apps put people's data in them. */
function paramKey(params: Record<string, unknown> | undefined): string {
  if (!params) return "";
  return Object.keys(params)
    .sort()
    .filter((k) => ["string", "number", "boolean"].includes(typeof params[k]))
    .map((k) => `${k}=${String(params[k]).slice(0, 100)}`)
    .join("&");
}

/** "app://com.example.shop/Product%20details" */
export function screenUrl(appId: string, name: string): string {
  const path = name
    .split("/")
    .filter(Boolean)
    .map((p) => encodeURIComponent(p))
    .join("/");
  return `app://${appId}/${path}`;
}
