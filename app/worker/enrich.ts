/**
 * Server-side enrichment: user agent → browser / OS / device, referrer + URL → channel, referrer domain, UTM.
 * A small hand-written UA parser: it only needs the families the dashboard groups by.
 */
import type { DeviceType } from "../shared/model";
import { normalizePath, parseAppUrl } from "../shared/model";

// Known crawlers and uptime monitors are dropped. Headless browsers are not: synthetic tests use them.
export const BOT_RE = /bot\b|bot\/|crawler|spider|crawling|lighthouse|pingdom|uptimerobot|facebookexternalhit|slurp|headlesschrome\/[\d.]+ \(bot\)/i;
const TABLET_RE = /ipad|tablet|kindle|silk|playbook|android(?!.*mobile)/i;
const MOBILE_RE = /mobi|iphone|ipod|android.*mobile|windows phone|blackberry|opera mini/i;

export interface UAInfo {
  browser: string;
  os: string;
  device: DeviceType;
  bot: boolean;
  /** Browser version ("131", "18.1") and OS version ("14", "18.1", "10.0" for Windows NT 10) from the user agent. */
  browserVersion: string;
  osVersion: string;
  /** Device model, where the user agent still names it: web views, in-app browsers, iPhones and iPads. */
  model: string;
}

const BROWSER_VERSION: Record<string, RegExp> = {
  Edge: /edg(?:e|a|ios)?\/(\d+)/i,
  Opera: /(?:opr|opera)[\/ ](\d+)/i,
  "Samsung Internet": /samsungbrowser\/(\d+(?:\.\d+)?)/i,
  "UC Browser": /ucbrowser\/(\d+(?:\.\d+)?)/i,
  "Yandex Browser": /yabrowser\/(\d+)/i,
  Vivaldi: /vivaldi\/(\d+(?:\.\d+)?)/i,
  Firefox: /(?:firefox|fxios)\/(\d+)/i,
  Chrome: /(?:chrome|crios|chromium)\/(\d+)/i,
  Safari: /version\/(\d+(?:\.\d+)?)/i,
  "Internet Explorer": /(?:msie |rv:)(\d+)/i,
};

const OS_VERSION: Record<string, RegExp> = {
  Windows: /windows nt (\d+\.\d+)/i,
  iOS: /(?:iphone|cpu) os (\d+(?:_\d+)?)/i,
  Android: /android (\d+(?:\.\d+)?)/i,
  "Mac OS X": /mac os x (\d+[._]\d+)/i,
};

const BROWSERS: [RegExp, string][] = [
  [/edg(e|a|ios)?\//i, "Edge"],
  [/opr\/|opera/i, "Opera"],
  [/samsungbrowser\//i, "Samsung Internet"],
  [/ucbrowser\//i, "UC Browser"],
  [/yabrowser\//i, "Yandex Browser"],
  [/vivaldi\//i, "Vivaldi"],
  [/firefox\/|fxios\//i, "Firefox"],
  [/crios\//i, "Chrome"],
  [/chrome\/|chromium\//i, "Chrome"],
  [/version\/[\d.]+.*safari\//i, "Safari"],
  [/(iphone|ipad|ipod).*applewebkit/i, "Safari"],
  [/msie |trident\//i, "Internet Explorer"],
];

const OSES: [RegExp, string][] = [
  [/windows phone/i, "Windows Phone"],
  [/windows nt|windows/i, "Windows"],
  [/ipad|iphone|ipod/i, "iOS"],
  [/android/i, "Android"],
  [/cros/i, "Chrome OS"],
  [/mac os x|macintosh/i, "Mac OS X"],
  [/linux/i, "Linux"],
];

/** "Android 14; Pixel 8 Build/UD1A; wv)". Chrome says "K" for every phone. */
const ANDROID_MODEL = /android [\d.]+; ?(?:[a-z]{2}[-_][a-z]{2}; ?)?([^;()]+?)(?: build\/[^;)]*)?(?:; ?wv)?\)/i;

function modelOf(ua: string, os: string): string {
  if (os === "iOS") return /ipad|iphone|ipod touch/i.exec(ua)?.[0] ?? "";
  const model = os === "Android" ? (ANDROID_MODEL.exec(ua)?.[1] ?? "").replace(/^samsung /i, "") : "";
  return /^(k|mobile|tablet)$/i.test(model) ? "" : model;
}

const uaCache = new Map<string, UAInfo>();

export function parseUA(ua: string): UAInfo {
  const hit = uaCache.get(ua);
  if (hit) return hit;
  const browser = BROWSERS.find(([re]) => re.test(ua))?.[1] ?? "Other";
  const os = OSES.find(([re]) => re.test(ua))?.[1] ?? "Other";
  const device: DeviceType = TABLET_RE.test(ua) ? "tablet" : MOBILE_RE.test(ua) ? "mobile" : "desktop";
  const browserVersion = BROWSER_VERSION[browser]?.exec(ua)?.[1] ?? "";
  let osVersion = (OS_VERSION[os]?.exec(ua)?.[1] ?? "").replace(/_/g, ".");
  // Since iOS 26, WebKit reports a frozen system version (18.6, 18.7). Safari's own version still follows the system's.
  const safari = os === "iOS" ? /version\/(\d+(?:\.\d+)?)/i.exec(ua)?.[1] : undefined;
  if (safari && parseInt(safari) > parseInt(osVersion || "0")) osVersion = safari;
  const info = { browser, os, device, bot: BOT_RE.test(ua), browserVersion, osVersion, model: modelOf(ua, os) };
  if (uaCache.size > 2000) uaCache.clear();
  uaCache.set(ua, info);
  return info;
}

const SEARCH_ENGINES = ["google.", "bing.com", "duckduckgo.com", "yahoo.", "baidu.com", "yandex.", "ecosia.org", "search.brave.com", "naver.com", "seznam.cz", "qwant.com", "startpage.com"];
const SOCIAL = ["facebook.com", "fb.com", "instagram.com", "t.co", "twitter.com", "x.com", "linkedin.com", "lnkd.in", "reddit.com", "youtube.com", "youtu.be", "pinterest.", "tiktok.com", "whatsapp.com", "telegram.org", "t.me", "threads.net", "bsky.app", "news.ycombinator.com", "quora.com", "discord.com"];
const WEBMAIL = ["mail.google.com", "gmail.com", "outlook.com", "outlook.live.com", "outlook.office.com", "outlook.office365.com", "mail.yahoo.com", "mail.proton.me"];
const APP_STORES = ["play.google.com", "apps.apple.com", "itunes.apple.com"];
/** Android package names seen in an app's referrer ("android-app://com.whatsapp"), as the site people know them by. */
const REFERRER_APPS: Record<string, string> = {
  "com.whatsapp": "whatsapp.com",
  "com.whatsapp.w4b": "whatsapp.com",
  "com.instagram.android": "instagram.com",
  "com.facebook.katana": "facebook.com",
  "com.facebook.lite": "facebook.com",
  "com.facebook.orca": "facebook.com",
  "com.twitter.android": "x.com",
  "com.linkedin.android": "linkedin.com",
  "com.reddit.frontpage": "reddit.com",
  "org.telegram.messenger": "telegram.org",
  "com.zhiliaoapp.musically": "tiktok.com",
  "com.google.android.youtube": "youtube.com",
  "com.discord": "discord.com",
  "com.pinterest": "pinterest.com",
  "com.google.android.googlequicksearchbox": "google.com",
  "com.google.android.gm": "gmail.com",
  "com.microsoft.office.outlook": "outlook.com",
  "com.yahoo.mobile.client.android.mail": "mail.yahoo.com",
  "com.android.vending": "play.google.com",
};
/** Home screens and system UI: opening an app from them is a direct visit. */
const LAUNCHER_RE = /launcher|systemui|\.home$|^android$/i;
const PAID_MEDIUMS = new Set(["cpc", "ppc", "paid", "paidsearch", "paid_search", "cpm", "display", "paid_social", "paidsocial", "cpv", "banner", "affiliate"]);
const PAID_CLICK_IDS = ["gclid", "fbclid", "msclkid", "ttclid", "li_fat_id", "dclid", "wbraid", "gbraid"];

export function domainOf(url: string | null | undefined): string {
  if (!url) return "";
  const pkg = /^(?:android|ios)-app:\/\/([\w.-]+)/i.exec(url)?.[1].toLowerCase();
  if (pkg) return LAUNCHER_RE.test(pkg) ? "" : (REFERRER_APPS[pkg] ?? pkg);
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h.startsWith("www.") ? h.slice(4) : h;
  } catch {
    return "";
  }
}

export interface UrlInfo {
  path: string;
  host: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  paidClickId: boolean;
}

export function parsePageUrl(url: string): UrlInfo {
  try {
    const app = parseAppUrl(url);
    const u = app ? null : new URL(url);
    const q = u ? u.searchParams : new URLSearchParams(url.split("#")[0].split("?")[1] ?? "");
    const g = (k: string) => (q.get(k) ?? "").slice(0, 200);
    return {
      path: app ? app.path : normalizePath(u!.pathname || "/"),
      host: (app ? app.id : u!.hostname.toLowerCase()).slice(0, 253),
      utmSource: g("utm_source"),
      utmMedium: g("utm_medium").toLowerCase(),
      utmCampaign: g("utm_campaign"),
      paidClickId: PAID_CLICK_IDS.some((k) => q.has(k)),
    };
  } catch {
    return { path: "/", host: "", utmSource: "", utmMedium: "", utmCampaign: "", paidClickId: false };
  }
}

export function classifyChannel(referrerDomain: string, u: UrlInfo): string {
  const m = u.utmMedium;
  if (PAID_MEDIUMS.has(m) || u.paidClickId) return "paid";
  if (m === "email" || ["newsletter", "email"].includes(u.utmSource.toLowerCase())) return "email";
  if (["social", "social-network", "sm"].includes(m)) return "social";
  if (m === "organic") return "organic_search";
  const ref = referrerDomain;
  const page = u.host.startsWith("www.") ? u.host.slice(4) : u.host;
  if (!ref || ref === page || ref.endsWith("." + page)) return u.utmSource ? "referral" : "direct";
  if (APP_STORES.includes(ref)) return "app_store";
  if (WEBMAIL.includes(ref)) return "email";
  if (SEARCH_ENGINES.some((s) => ref.startsWith(s) || ("." + ref).includes("." + s))) return "organic_search";
  if (SOCIAL.some((s) => ref === s || ref.endsWith("." + s) || ref.startsWith(s))) return "social";
  return "referral";
}

/** Traffic source of a landing pageview: channel, referrer domain (empty when internal), UTM tags. */
export function trafficSource(url: string, referrer: string | null | undefined) {
  const u = parsePageUrl(url);
  let rf = domainOf(referrer);
  const page = u.host.startsWith("www.") ? u.host.slice(4) : u.host;
  const ch = classifyChannel(rf, u);
  if (rf && (rf === page || rf.endsWith("." + page))) rf = "";
  return { ch, rf, us: u.utmSource, um: u.utmMedium, uc: u.utmCampaign };
}

export function hostAllowed(host: string, allowed: string[]): boolean {
  const list = allowed.map((d) => d.toLowerCase().replace(/^\./, "")).filter(Boolean);
  if (!list.length) return true;
  const h = host.toLowerCase();
  if (h === "localhost" || h === "127.0.0.1") return list.includes("localhost");
  return list.some((d) => h === d || h.endsWith("." + d));
}

// Networks of hosting, cloud and VPN providers. Visits from them are often bots, scrapers or people on a VPN.
const HOSTING_RE =
  /amazon|aws|google cloud|microsoft azure|azure|digitalocean|linode|akamai|ovh|hetzner|vultr|choopa|contabo|oracle cloud|alibaba|tencent cloud|m247|datacamp|leaseweb|hostinger|scaleway|packethub|nordvpn|expressvpn|proton|mullvad|surfshark|cdn77|zenlayer|hostroyale|colocrossing|psychz|quadranet|g-core|gcore|stark industries|cloudflare warp/i;

export function isHostingNetwork(org: string): boolean {
  return HOSTING_RE.test(org);
}
