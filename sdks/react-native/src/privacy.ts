/** What may leave the device: labels, links and typed text are cleaned here, before anything is queued. */

const MAX_LABEL = 60;

/** Visible text as a tap label: white space collapsed, e-mail addresses and long numbers removed. */
export function cleanLabel(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[^\s@]+@[^\s@]+/g, "[email]")
    .replace(/\d{6,}/g, "[number]")
    .slice(0, MAX_LABEL);
}

/**
 * A link without its secrets: no fragment, only utm_* parameters, and no long path segment that could be a token
 * (sign-in and password-reset links carry them).
 */
export function cleanLink(url: string): string {
  const [head, query = ""] = url.split("#")[0].split("?");
  const m = /^([a-z][a-z0-9+.-]*:\/\/[^/]*)(.*)$/i.exec(head);
  const path = (m ? m[2] : head)
    .split("/")
    .map((s) => (s.length >= 20 && /\d/.test(s) ? "[redacted]" : s))
    .join("/");
  const utm = utmQuery(query);
  return (m ? m[1] : "") + path + (utm ? `?${utm}` : "");
}

/** The utm_* part of a query string. */
export function utmQuery(query: string): string {
  return query
    .split("&")
    .filter((p) => /^utm_[a-z]+=./i.test(p))
    .join("&")
    .slice(0, 500);
}

/** Typed text as it appears in pictures. */
export const maskText = (v: string): string => "•".repeat(Math.min(v.length, 32));

/** Static text with masking on: the shape of the words stays, the letters don't. */
export const maskWords = (v: string): string => v.replace(/\S/g, "*");
