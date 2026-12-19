import type { ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import type { Session } from "@/api/types";
import { CopyButton } from "@/components/common/CopyButton";
import { languageLabel, modelLabel, osLabel } from "@/lib/device";
import { fmtDateTime, fmtInt, fmtMs } from "@/lib/format";
import type { Terms } from "@/lib/terms";
import { browserLabel, connectionLabel, deviceLabel, frameworkLabel, gpuLabel, installerLabel, localTimeAt, mapUrl, placeLabel } from "./labels";

type Row = [string, ReactNode | null | undefined];

function Group({ title, rows }: { title: string; rows: Row[] }) {
  const shown = rows.filter(([, v]) => v !== null && v !== undefined && v !== "");
  if (!shown.length) return null;
  return (
    <section className="min-w-0">
      <h3 className="mb-2 text-[13px] font-semibold">{title}</h3>
      <dl className="divide-y rounded-lg border">
        {shown.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[140px_minmax(0,1fr)] gap-3 px-3 py-2 text-[13.5px]">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="min-w-0 break-words">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** "English (India), Hindi" for "en-IN,hi-IN". */
/** "C" and "POSIX" are a system's lack of a language setting, not a language. */
const languagesLabel = (codes: string | undefined) => {
  const real = (codes ?? "").split(",").map((c) => c.trim()).filter((c) => c && !/^(c|posix)([._@].*)?$/i.test(c));
  return real.length ? [...new Set(real.map(languageLabel))].join(", ") : null;
};

/** Everything known about one visit: what happened, where it came from, and the device it was on. */
export function VisitorDetails({ s, sessionId, t }: { s: Session; sessionId: string; t: Terms }) {
  const g = s.geo;
  const d = s.device;
  const app = s.app;
  const tz = g?.tz ?? d?.tz;
  const local = localTimeAt(s.start, tz);
  const legacy = !g && !d;

  return (
    <div className="space-y-5">
      {legacy && (
        <p className="text-[13px] text-muted-foreground">
          This visit was recorded before location and device details were collected, so only the basics are shown.
        </p>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        <Group
          title={app ? "Session" : "Visit"}
          rows={[
            [t.Visitor, s.is_new ? `New ${t.visitor}` : d?.vn ? `Returning, ${t.visit} #${fmtInt(d.vn)}` : `Returning ${t.visitor}`],
            [
              app ? "Opened on" : "Landed on",
              <span className="break-all">{app ? t.pageName(s.entry_path) : (s.entry_url ?? s.entry_path ?? "—")}</span>,
            ],
            ["Left from", <span className="break-all">{app ? t.pageName(s.exit_path) : (s.exit_url ?? s.exit_path ?? "—")}</span>],
            ["Time to start", s.start_ms === null ? null : fmtMs(s.start_ms)],
            ["Started", fmtDateTime(s.start)],
            ["Their local time", local ? `${local} (${tz})` : null],
            ["Ended", fmtDateTime(s.end)],
            [t.Clicks, fmtInt(s.clicks)],
            ["Signed-in user", s.user_id ?? "Not identified"],
            [`${t.Visitor} ID`, <span className="break-all font-mono text-[12px]">{s.visitor_id}</span>],
            ["Session ID", <span className="break-all font-mono text-[12px]">{sessionId}</span>],
          ]}
        />
        {app && (
          <Group
            title="App"
            rows={[
              ["Version", app.v ? `${app.v}${app.b ? ` (build ${app.b})` : ""}` : app.b ? `Build ${app.b}` : null],
              ["Installed from", installerLabel(app)],
              ["App ID", app.id ? <span className="break-all font-mono text-[12.5px]">{app.id}</span> : null],
              ["Built with", frameworkLabel(app)],
              ["Model", modelLabel(d) || null],
              ["Emulator", d?.emu ? "Yes, not a real device" : null],
              ["Crashes", s.crashes ? fmtInt(s.crashes) : null],
            ]}
          />
        )}
        <Group
          title="Location and network"
          rows={[
            [
              "Place",
              <>
                {placeLabel(s)}
                {g?.pc ? <span className="text-muted-foreground"> ({g.pc})</span> : null}
              </>,
            ],
            [
              "Map",
              g?.la !== undefined && g?.lo !== undefined ? (
                <a className="inline-flex items-center gap-1 text-primary hover:underline" href={mapUrl(g.la, g.lo)} target="_blank" rel="noreferrer">
                  {g.la}, {g.lo} <ExternalLink className="size-3.5" />
                  <span className="sr-only">(opens OpenStreetMap)</span>
                </a>
              ) : null,
            ],
            ["Timezone", tz ?? null],
            [
              "IP address",
              g?.ip ? (
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[12.5px]">{g.ip}</span>
                  <CopyButton text={g.ip} variant="ghost" size="sm" className="h-7 px-2" />
                </span>
              ) : null,
            ],
            ["Network", g?.isp ? `${g.isp}${g.asn ? ` (AS${g.asn})` : ""}` : null],
            ["Mobile carrier", d?.car ?? null],
            ["Network type", g?.dc ? "Hosting, cloud or VPN provider: may be a bot or someone on a VPN" : null],
          ]}
        />
        <Group
          title="Device"
          rows={[
            ["Device", deviceLabel(s.device_type, d)],
            ["Operating system", `${osLabel(s.os, d, !!app)}${d?.api ? ` (API level ${d.api})` : ""}`],
            // In an app the browser field holds the app's version; only web apps run in one.
            [app ? "Web view" : "Browser", app ? (d?.bv ?? null) : browserLabel(s.browser, d)],
            ["Screen", d?.sc ? `${d.sc.replace("x", " × ")}${d.dpr ? ` at ${d.dpr}x` : ""}` : null],
            [app ? "App window" : "Browser window", d?.vp && !(app && d.vp === d.sc) ? d.vp.replace("x", " × ") : null],
            ["Touch screen", d?.tp !== undefined ? (d.tp > 0 ? `Yes (${d.tp} touch points)` : "No") : null],
            ["Theme", d?.cs ? (d.cs === "dark" ? "Dark mode" : "Light mode") + (d.rm ? ", reduced motion" : "") : null],
            ["Text size", d?.fsz && d.fsz !== 1 ? `${Math.round(d.fsz * 100)}% of normal` : null],
            ["Languages", languagesLabel(d?.lns ?? d?.ln)],
          ]}
        />
        <Group
          title="Hardware and connection"
          rows={[
            ["Graphics", gpuLabel(d)],
            ["Graphics vendor", d?.gv ?? null],
            ["CPU cores", d?.cpu ? String(d.cpu) : null],
            ["Memory", d?.mem ? `${d.mem} GB${app && !d.bv ? "" : " or more"}` : null],
            ["Battery", d?.bt !== undefined ? `${d.bt}%${d.bc ? ", charging" : ""}` : null],
            ["Architecture", d?.arch ?? null],
            ["Colour depth", d?.cd ? `${d.cd}-bit` : null],
            ["Connection", connectionLabel(d)],
            ["Cookies", d?.ck === undefined ? null : d.ck ? "Enabled" : "Blocked"],
          ]}
        />
      </div>
      <p className="text-[12.5px] text-muted-foreground">
        Location comes from the IP address and is accurate to the city at best; the map point is the city’s, not the {t.visitor}’s.
      </p>
    </div>
  );
}
