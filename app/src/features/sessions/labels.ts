/** Human-readable labels for a session's location, network and device details. */
import type { Session } from "@/api/types";
import type { VisitorDevice } from "../../../shared/model";
import { countryName } from "@/lib/format";

const major = (v: string | undefined) => Number((v ?? "").split(".")[0]) || 0;

/** "Windows 11", "Android 14", "iOS 18.1", "macOS 15.1". Client hints win over the (frozen) user agent. */
export function osLabel(os: string | null, d: VisitorDevice | null): string {
  if (!os) return "Unknown";
  const ch = d?.osv;
  const ua = d?.uosv;
  switch (os) {
    case "Windows":
      if (ch) return major(ch) >= 13 ? "Windows 11" : "Windows 10";
      return ua === "10.0" ? "Windows 10 or 11" : ua ? `Windows NT ${ua}` : "Windows";
    case "Mac OS X":
      // The user agent always says 10.15.7; only client hints carry the real version.
      return ch ? `macOS ${ch.replace(/\.0$/, "")}` : "macOS";
    case "Android":
      return `Android ${ch ? ch.replace(/\.0(\.0)?$/, "") : (ua ?? "")}`.trim();
    case "iOS":
      return `iOS ${ua ?? ""}`.trim();
    default:
      return ch ? `${os} ${ch}` : os;
  }
}

/** "Google Chrome 131.0.6778.86" from client hints, else "Chrome 131" from the user agent. */
export function browserLabel(browser: string | null, d: VisitorDevice | null): string {
  if (d?.bv) return d.bv;
  if (!browser) return "Unknown";
  return d?.ubv ? `${browser} ${d.ubv}` : browser;
}

/** "Mobile, SM-S918B" / "Desktop". */
export function deviceLabel(type: string | null, d: VisitorDevice | null): string {
  const t = type ? type[0].toUpperCase() + type.slice(1) : "Unknown";
  return d?.mdl ? `${t}, ${d.mdl}` : t;
}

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

/** "4G, ~10 Mbps, 50 ms" */
export function connectionLabel(d: VisitorDevice | null): string | null {
  if (!d?.net && d?.dl === undefined) return null;
  const parts = [d.net ? d.net.toUpperCase() : null, d.dl !== undefined ? `~${d.dl} Mbps` : null, d.rtt !== undefined ? `${d.rtt} ms round trip` : null];
  return parts.filter(Boolean).join(", ") + (d.sd ? " (data saver on)" : "");
}

/** GPU renderer without the ANGLE wrapper: "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x2504) Direct3D11 vs_5_0 ps_5_0, D3D11)" → "NVIDIA GeForce RTX 3060". */
export function gpuLabel(d: VisitorDevice | null): string | null {
  const g = d?.gpu;
  if (!g) return null;
  const m = /^ANGLE \((?:[^,]+), (.+?)(?: \(0x[0-9a-f]+\))?(?: Direct3D.*?)?(?:, [^,]+)?\)$/i.exec(g);
  return (m ? m[1] : g).replace(/\s+/g, " ").trim();
}
