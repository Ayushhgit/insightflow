/**
 * Words for what a project tracks. The reports are the same for websites and apps; only what people call things differs:
 * a website has pages, visitors and clicks, an app has screens, users and taps.
 */
import type { ProjectKind } from "../../shared/model";

export interface Terms {
  kind: ProjectKind;
  /** "site" / "app" */
  site: string;
  Site: string;
  page: string;
  pages: string;
  Page: string;
  Pages: string;
  /** One page or screen being shown. */
  view: string;
  views: string;
  Views: string;
  visitor: string;
  visitors: string;
  Visitor: string;
  Visitors: string;
  /** One use of the site or app. */
  visit: string;
  visits: string;
  Visits: string;
  click: string;
  clicks: string;
  Click: string;
  Clicks: string;
  clicked: string;
  /** The first page or screen, in a sentence. */
  home: string;
  /** Name of a page as shown in lists. */
  pageName: (path: string | null | undefined) => string;
  /** The stored path for what someone typed or picked: a path on a website, a screen's name in an app. */
  pagePath: (typed: string, known?: string[]) => string;
  /** A page in a sentence: "the home page", "/pricing", "the Cart screen". */
  pagePhrase: (path: string) => string;
}

const WEB: Terms = {
  kind: "web",
  site: "site",
  Site: "Site",
  page: "page",
  pages: "pages",
  Page: "Page",
  Pages: "Pages",
  view: "page view",
  views: "page views",
  Views: "Pageviews",
  visitor: "visitor",
  visitors: "visitors",
  Visitor: "Visitor",
  Visitors: "Visitors",
  visit: "visit",
  visits: "visits",
  Visits: "Visits",
  click: "click",
  clicks: "clicks",
  Click: "Click",
  Clicks: "Clicks",
  clicked: "clicked",
  home: "the home page",
  pageName: (p) => p ?? "Unknown page",
  pagePath: (typed) => typed,
  pagePhrase: (p) => (p === "/" ? "the home page" : p),
};

/** App screens are stored as "/" + name. Only the start screen of an Expo Router app has no name of its own. */
const screenName = (p: string) => (p === "/" ? "Home" : p.replace(/^\//, ""));

const APP: Terms = {
  kind: "app",
  site: "app",
  Site: "App",
  page: "screen",
  pages: "screens",
  Page: "Screen",
  Pages: "Screens",
  view: "screen view",
  views: "screen views",
  Views: "Screen views",
  visitor: "user",
  visitors: "users",
  Visitor: "User",
  Visitors: "Users",
  visit: "session",
  visits: "sessions",
  Visits: "Sessions",
  click: "tap",
  clicks: "taps",
  Click: "Tap",
  Clicks: "Taps",
  clicked: "tapped",
  home: "the home screen",
  pageName: (p) => (p ? screenName(p) : "Unknown screen"),
  pagePath: (typed, known = []) => {
    const name = typed.replace(/^\//, "");
    return known.find((p) => screenName(p) === name) ?? (name && `/${name}`);
  },
  pagePhrase: (p) => `the ${screenName(p)} screen`,
};

export const termsFor = (kind: ProjectKind | null | undefined): Terms => (kind === "app" ? APP : WEB);
