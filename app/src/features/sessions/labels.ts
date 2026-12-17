/** Human-readable labels for a session's location, network and device details. */
import type { Session } from "@/api/types";
import type { AppInfo, VisitorDevice } from "../../../shared/model";
import { modelLabel } from "@/lib/device";
import { countryName, titleCase } from "@/lib/format";

/** "Google Chrome 131.0.6778.86" from client hints, else "Chrome 131" from the user agent. */
export function browserLabel(browser: string | null, d: VisitorDevice | null): string {
  if (d?.bv) return d.bv;
  if (!browser) return "Unknown";
  return d?.ubv ? `${browser} ${d.ubv}` : browser;
}

/** "Mobile, Samsung SM-S918B" / "Desktop". */
export function deviceLabel(type: string | null, d: VisitorDevice | null): string {
  const t = type ? type[0].toUpperCase() + type.slice(1) : "Unknown";
  const model = modelLabel(d);
  return model ? `${t}, ${model}` : t;
}

const FRAMEWORKS: Record<string, string> = {
  "react-native": "React Native",
  flutter: "Flutter",
  android: "Native Android",
  ios: "Native iOS",
  electron: "Electron",
  tauri: "Tauri",
  capacitor: "Capacitor",
  cordova: "Cordova",
};
/** "React Native, InsightFlow SDK 0.1.0" */
export function frameworkLabel(a: AppInfo): string | null {
  const name = a.fw ? (FRAMEWORKS[a.fw] ?? titleCase(a.fw)) : null;
  return [name, a.sdk ? `InsightFlow SDK ${a.sdk}` : null].filter(Boolean).join(", ") || null;
}

const INSTALLERS: Record<string, string> = {
  "com.android.vending": "Google Play",
  "com.google.android.feedback": "Google Play",
  "com.sec.android.app.samsungapps": "Galaxy Store",
  "com.amazon.venezia": "Amazon Appstore",
  "com.huawei.appmarket": "Huawei AppGallery",
  "com.xiaomi.mipicks": "Xiaomi GetApps",
  "com.heytap.market": "Oppo App Market",
  "com.vivo.appstore": "vivo App Store",
  "org.fdroid.fdroid": "F-Droid",
  "com.android.packageinstaller": "An APK file",
  "com.google.android.packageinstaller": "An APK file",
  "com.android.shell": "A computer (adb)",
  app_store: "App Store",
  appstore: "App Store",
  "com.apple": "App Store",
  testflight: "TestFlight",
  "com.apple.testflight": "TestFlight",
  "com.apple.simulator": "Xcode (simulator)",
  development: "A development build",
  "expo-go": "Expo Go",
  other: "Outside a store",
};
/** Where the app was installed from: "Google Play", or the installer's own name. */
export const installerLabel = (a: AppInfo): string | null => (a.in ? (INSTALLERS[a.in.toLowerCase()] ?? a.in) : null);

/** "Bengaluru, Karnataka, India". */
export function placeLabel(s: Session): string {
  const g = s.geo;
  const parts = [g?.ci, g?.rg && g.rg !== g.ci ? g.rg : null, s.country ? countryName(s.country) : null].filter(Boolean);
  return parts.length ? parts.join(", ") : "Unknown";
}

/** Short place for lists: "Bengaluru, India". */
export function shortPlace(s: Session): string {
  const country = s.country ? countryName(s.country) : "";
  return s.city ? (country ? `${s.city}, ${country}` : s.city) : country || "Unknown";
}

/** The visitor's wall-clock time when the visit started, e.g. "Thu 9:41 pm". */
export function localTimeAt(at: string | number, tz: string | undefined): string | null {
  if (!tz) return null;
  try {
    return new Intl.DateTimeFormat(undefined, { timeZone: tz, weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(at));
  } catch {
    return null;
  }
}

export function mapUrl(lat: number, lon: number): string {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=11/${lat}/${lon}`;
}

const NETWORKS: Record<string, string> = { wifi: "Wi-Fi", cellular: "Mobile data", ethernet: "Cable", vpn: "VPN", none: "Offline" };

/** "4G, ~10 Mbps, 50 ms" */
export function connectionLabel(d: VisitorDevice | null): string | null {
  if (!d?.net && d?.dl === undefined) return null;
  const parts = [
    d.net ? (NETWORKS[d.net] ?? d.net.toUpperCase()) : null,
    d.dl !== undefined ? `~${d.dl} Mbps` : null,
    d.rtt !== undefined ? `${d.rtt} ms round trip` : null,
  ];
  return parts.filter(Boolean).join(", ") + (d.sd ? " (data saver on)" : "");
}

/** GPU renderer without the ANGLE wrapper: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x2504) Direct3D11 vs_5_0 ps_5_0, D3D11)" → "NVIDIA GeForce RTX 3060". */
export function gpuLabel(d: VisitorDevice | null): string | null {
  const g = d?.gpu;
  if (!g) return null;
  const m = /^ANGLE \((?:[^,]+), (.+?)(?: \(0x[0-9a-f]+\))?(?: Direct3D.*?)?(?:, [^,]+)?\)$/i.exec(g);
  return (m ? m[1] : g).replace(/\s+/g, " ").trim();
}
