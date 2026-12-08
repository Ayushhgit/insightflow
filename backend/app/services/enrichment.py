"""Server-side enrichment: user agent → device/browser/OS, referrer → channel, URL → path/UTM, geo → country."""
from __future__ import annotations

import functools
import re
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from ua_parser import parse as ua_parse

SEARCH_ENGINES = (
    "google.", "bing.com", "duckduckgo.com", "yahoo.", "baidu.com", "yandex.", "ecosia.org",
    "search.brave.com", "naver.com", "seznam.cz", "qwant.com", "startpage.com",
)
SOCIAL = (
    "facebook.com", "fb.com", "instagram.com", "t.co", "twitter.com", "x.com", "linkedin.com", "lnkd.in",
    "reddit.com", "youtube.com", "youtu.be", "pinterest.", "tiktok.com", "whatsapp.com", "telegram.org",
    "t.me", "threads.net", "bsky.app", "news.ycombinator.com", "quora.com", "discord.com",
)
PAID_MEDIUMS = {"cpc", "ppc", "paid", "paidsearch", "paid_search", "cpm", "display", "paid_social", "paidsocial", "cpv", "banner", "affiliate"}
PAID_CLICK_IDS = ("gclid", "fbclid", "msclkid", "ttclid", "li_fat_id", "dclid", "wbraid", "gbraid")
# Known crawlers/monitors are dropped at ingest. Headless browsers are NOT treated as bots because
# legitimate synthetic tests (and our Playwright suite) use them; filter them per project if needed.
BOT_RE = re.compile(r"bot\b|bot/|crawler|spider|crawling|lighthouse|pingdom|uptimerobot|facebookexternalhit|slurp", re.I)
TABLET_RE = re.compile(r"ipad|tablet|kindle|silk|playbook|(android(?!.*mobile))", re.I)
MOBILE_RE = re.compile(r"mobi|iphone|ipod|android.*mobile|windows phone|blackberry|opera mini", re.I)


@dataclass(slots=True)
class UAInfo:
    browser: str
    browser_version: str
    os: str
    os_version: str
    device_type: str
    is_bot: bool


@functools.lru_cache(maxsize=4096)
def parse_user_agent(ua: str) -> UAInfo:
    ua = ua or ""
    is_bot = bool(BOT_RE.search(ua))
    r = ua_parse(ua)
    browser = (r.user_agent.family if r.user_agent else "Other") or "Other"
    if browser == "Chrome Mobile":
        browser = "Chrome"
    if browser in ("Mobile Safari", "Mobile Safari UI/WKWebView"):
        browser = "Safari"
    bver = r.user_agent.major if r.user_agent and r.user_agent.major else ""
    os_name = (r.os.family if r.os else "Other") or "Other"
    over = r.os.major if r.os and r.os.major else ""
    if TABLET_RE.search(ua):
        device = "tablet"
    elif MOBILE_RE.search(ua):
        device = "mobile"
    else:
        device = "desktop"
    return UAInfo(browser, bver, os_name, over, device, is_bot)


def domain_of(url: str) -> str:
    try:
        host = urlparse(url).hostname or ""
    except ValueError:
        return ""
    return host[4:] if host.startswith("www.") else host


def normalize_path(path: str) -> str:
    if not path:
        return "/"
    if len(path) > 1 and path.endswith("/"):
        path = path.rstrip("/") or "/"
    return path[:1024]


@dataclass(slots=True)
class UrlInfo:
    path: str
    host: str
    utm_source: str
    utm_medium: str
    utm_campaign: str
    utm_term: str
    utm_content: str
    has_paid_click_id: bool


def parse_page_url(url: str) -> UrlInfo:
    try:
        u = urlparse(url)
    except ValueError:
        return UrlInfo("/", "", "", "", "", "", "", False)
    q = parse_qs(u.query)

    def g(k: str) -> str:
        return (q.get(k, [""])[0] or "")[:200]

    return UrlInfo(
        normalize_path(u.path or "/"),
        (u.hostname or "")[:253],
        g("utm_source"), g("utm_medium").lower(), g("utm_campaign"), g("utm_term"), g("utm_content"),
        any(k in q for k in PAID_CLICK_IDS),
    )


def classify_channel(referrer_domain: str, page_host: str, url: UrlInfo) -> str:
    medium = url.utm_medium
    if medium in PAID_MEDIUMS or url.has_paid_click_id:
        return "paid"
    if medium == "email" or url.utm_source.lower() in ("newsletter", "email"):
        return "email"
    if medium in ("social", "social-network", "sm"):
        return "social"
    if medium == "organic":
        return "organic_search"
    ref = referrer_domain
    page = page_host[4:] if page_host.startswith("www.") else page_host
    if not ref or ref == page or ref.endswith("." + page):
        return "referral" if url.utm_source else "direct"
    if any(ref.startswith(s) or ("." + s) in ("." + ref) for s in SEARCH_ENGINES):
        return "organic_search"
    if any(ref == s or ref.endswith("." + s) or ref.startswith(s) for s in SOCIAL):
        return "social"
    return "referral"


COUNTRY_HEADERS = ("cf-ipcountry", "x-vercel-ip-country", "cloudfront-viewer-country", "x-country-code", "x-appengine-country")


@functools.lru_cache(maxsize=1)
def _tz_country_map() -> dict[str, str]:
    """IANA zone → ISO country from tzdata's zone.tab. Used only as a fallback when no geo header exists."""
    try:
        import tzdata  # type: ignore[import-not-found]

        tab = Path(tzdata.__file__).parent / "zoneinfo" / "zone.tab"
        out: dict[str, str] = {}
        for line in tab.read_text(encoding="utf-8").splitlines():
            if line.startswith("#") or not line.strip():
                continue
            parts = line.split("\t")
            if len(parts) >= 3:
                out[parts[2]] = parts[0]
        out.setdefault("Asia/Calcutta", "IN")
        return out
    except Exception:  # noqa: BLE001
        return {}


def resolve_country(headers: dict[str, str], tz: str | None) -> str:
    for h in COUNTRY_HEADERS:
        v = headers.get(h)
        if v and len(v) == 2 and v.upper() not in ("XX", "T1"):
            return v.upper()
    if tz:
        return _tz_country_map().get(tz, "")
    return ""
