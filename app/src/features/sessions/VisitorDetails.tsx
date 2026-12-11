import type { ReactNode } from "react";
import { ExternalLink } from "lucide-react";
import type { Session } from "@/api/types";
import { CopyButton } from "@/components/common/CopyButton";
import { fmtDateTime, fmtInt } from "@/lib/format";
import {
  browserLabel,
  connectionLabel,
  deviceLabel,
  gpuLabel,
  localTimeAt,
  mapUrl,
  osLabel,
  placeLabel,
} from "./labels";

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

/** Everything known about one visit: what happened, where it came from, and the device it was on. */
export function VisitorDetails({ s, sessionId }: { s: Session; sessionId: string }) {
  const g = s.geo;
  const d = s.device;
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
          title="Visit"
          rows={[
            ["Visitor", s.is_new ? "New visitor" : d?.vn ? `Returning, visit #${fmtInt(d.vn)}` : "Returning visitor"],
            ["Landed on", <span className="break-all">{s.entry_url ?? s.entry_path ?? "—"}</span>],
            ["Left from", <span className="break-all">{s.exit_url ?? s.exit_path ?? "—"}</span>],
            ["Started", fmtDateTime(s.start)],
            ["Their local time", local ? `${local} (${tz})` : null],
            ["Ended", fmtDateTime(s.end)],
            ["Clicks", fmtInt(s.clicks)],
            ["Signed-in user", s.user_id ?? "Not identified"],
            ["Visitor ID", <span className="break-all font-mono text-[12px]">{s.visitor_id}</span>],
            ["Session ID", <span className="break-all font-mono text-[12px]">{sessionId}</span>],
          ]}
        />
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
            ["Network type", g?.dc ? "Hosting, cloud or VPN provider: may be a bot or someone on a VPN" : null],
          ]}
        />
        <Group
          title="Device"
          rows={[
            ["Device", deviceLabel(s.device_type, d)],
            ["Operating system", osLabel(s.os, d)],
            ["Browser", browserLabel(s.browser, d)],
            ["Screen", d?.sc ? `${d.sc.replace("x", " × ")}${d.dpr ? ` at ${d.dpr}x` : ""}` : null],
            ["Browser window", d?.vp ? d.vp.replace("x", " × ") : null],
            ["Touch screen", d?.tp !== undefined ? (d.tp > 0 ? `Yes (${d.tp} touch points)` : "No") : null],
            ["Theme", d?.cs ? (d.cs === "dark" ? "Dark mode" : "Light mode") + (d.rm ? ", reduced motion" : "") : null],
            ["Languages", d?.lns ?? d?.ln ?? null],
          ]}
        />
        <Group
          title="Hardware and connection"
          rows={[
            ["Graphics", gpuLabel(d)],
            ["Graphics vendor", d?.gv ?? null],
            ["CPU cores", d?.cpu ? String(d.cpu) : null],
            ["Memory", d?.mem ? `${d.mem} GB or more` : null],
            ["Architecture", d?.arch ?? null],
            ["Colour depth", d?.cd ? `${d.cd}-bit` : null],
            ["Connection", connectionLabel(d)],
            ["Cookies", d?.ck === undefined ? null : d.ck ? "Enabled" : "Blocked"],
          ]}
        />
      </div>
      <p className="text-[12.5px] text-muted-foreground">
        Location comes from the IP address and is accurate to the city at best; the map point is the city’s, not the visitor’s.
      </p>
    </div>
  );
}
