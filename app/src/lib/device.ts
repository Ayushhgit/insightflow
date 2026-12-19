/** Device facts in words, for the visit page, the breakdowns and their filters. */
import type { SessionRecord, VisitorDevice } from "../../shared/model";
import { appleModelName } from "./appleModels";

const major = (v: string | undefined) => Number((v ?? "").split(".")[0]) || 0;

/**
 * "Windows 11", "Android 14", "iOS 18.1", "macOS 15.1". What the device says about itself wins over the user agent, which
 * browsers froze at old versions.
 */
export function osLabel(os: string | null, d: VisitorDevice | null | undefined, native = false): string {
  if (!os) return "Unknown";
  const own = d?.osv;
  const ua = d?.uosv;
  switch (os) {
    case "Windows":
      // Browsers report Windows 11 as platform version 13 and up; native apps report the real build ("10.0.22631").
      if (own && native) return Number(own.split(".")[2]) >= 22000 || major(own) >= 11 ? "Windows 11" : "Windows 10";
      if (own) return major(own) >= 13 ? "Windows 11" : "Windows 10";
      return ua === "10.0" ? "Windows 10 or 11" : ua ? `Windows NT ${ua}` : "Windows";
    case "Mac OS X":
      // The user agent always says 10.15.7; only the device itself knows better.
      return own ? `macOS ${own.replace(/\.0$/, "")}` : "macOS";
    case "Android":
      return `Android ${own ? own.replace(/\.0(\.0)?$/, "") : (ua ?? "")}`.trim();
    case "iOS":
      if (own) return `iOS ${own}`;
      // Since iOS 26, WebKit says 18.6 or 18.7 whatever the real version (Safari's own version is read on the server).
      return ua ? `iOS ${ua}${/^18\.[67](\.|$)/.test(ua) ? " or later" : ""}` : "iOS";
    default:
      return own ? `${os} ${own}` : os;
  }
}

/** "Samsung SM-S918B", "Google Pixel 8", "iPhone 15 Pro". Empty when the browser does not tell. */
export function modelLabel(d: VisitorDevice | null | undefined): string {
  const model = appleModelName(d?.mdl ?? "") ?? d?.mdl ?? "";
  const maker = d?.mf ?? "";
  if (!model) return "";
  if (!maker || maker === "Apple" || model.toLowerCase().startsWith(maker.toLowerCase())) return model;
  return `${maker[0].toUpperCase()}${maker.slice(1)} ${model}`;
}

const languages = typeof Intl !== "undefined" && "DisplayNames" in Intl ? new Intl.DisplayNames(undefined, { type: "language" }) : null;

/** "English (India)" for "en-IN". */
export function languageLabel(code: string | null | undefined): string {
  if (!code) return "Unknown";
  try {
    return languages?.of(code.replace(/_/g, "-").split("@")[0]) ?? code;
  } catch {
    return code;
  }
}

export const osVersionOf = (r: SessionRecord): string => (r.os ? osLabel(r.os, r.dx, !!r.ax) : "");
