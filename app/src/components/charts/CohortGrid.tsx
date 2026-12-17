import type { RetentionInterval, RetentionResponse } from "@/api/types";
import { fmtDate, fmtInt, fmtPct } from "@/lib/format";
import { cn } from "@/lib/utils";

const PERIOD: Record<RetentionInterval, string> = { day: "Day", week: "Week", month: "Month" };

/** Cell fill: a calm ramp of the primary color; text flips to white past the midpoint. */
function shade(pct: number) {
  const a = Math.max(0, Math.min(1, pct / 100));
  return { background: `color-mix(in oklch, var(--primary) ${Math.round(5 + a * 80)}%, var(--card))`, dark: a > 0.5 };
}

export function CohortGrid({ data, mode = "pct" }: { data: RetentionResponse; mode?: "pct" | "count" }) {
  const cohorts = data.cohorts ?? [];
  const periods = Math.max(0, ...cohorts.map((c) => c.values?.length ?? 0));
  const prefix = PERIOD[data.interval] ?? "Period";
  // Size-weighted average per period over cohorts that have reached that period.
  const avg = Array.from({ length: periods }).map((_, k) => {
    let num = 0;
    let den = 0;
    for (const c of cohorts) {
      const v = c.values?.[k];
      if (v === undefined || v === null || !c.size) continue;
      num += v;
      den += c.size;
    }
    return den > 0 ? (num / den) * 100 : null;
  });

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-[3px] text-[13px] [&_td+td]:tabular-nums">
        <thead>
          <tr className="text-[12.5px] text-muted-foreground">
            <th className="px-2 pb-1.5 text-left font-medium">First seen</th>
            <th className="px-2 pb-1.5 text-right font-medium">People</th>
            {Array.from({ length: periods }).map((_, k) => (
              <th key={k} className="min-w-16 px-1 pb-1.5 text-center font-medium">
                {`${prefix} ${k}`}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="font-semibold">
            <td className="whitespace-nowrap px-2 py-2">All cohorts</td>
            <td className="px-2 py-2 text-right">{fmtInt(cohorts.reduce((a, c) => a + (c.size || 0), 0))}</td>
            {avg.map((a, k) => (
              <td
                key={k}
                className={cn("rounded-[4px] px-2 py-2 text-center", a !== null && "bg-secondary")}
                aria-label={a === null ? "Not reached yet" : undefined}
              >
                {a === null ? null : fmtPct(a, 0)}
              </td>
            ))}
          </tr>
          {cohorts.map((c) => (
            <tr key={c.cohort}>
              <td className="whitespace-nowrap px-2 py-2">{fmtDate(c.cohort)}</td>
              <td className="px-2 py-2 text-right text-muted-foreground">{fmtInt(c.size)}</td>
              {Array.from({ length: periods }).map((_, k) => {
                const v = c.values?.[k];
                if (v === undefined || v === null) return <td key={k} aria-label="Not reached yet" />;
                const pct = c.size > 0 ? (v / c.size) * 100 : 0;
                const s = shade(pct);
                return (
                  <td
                    key={k}
                    className={cn("rounded-[4px] px-2 py-2 text-center", s.dark ? "text-primary-foreground" : "text-foreground")}
                    style={{ background: s.background }}
                    title={`${fmtInt(v)} of ${fmtInt(c.size)} came back (${fmtPct(pct)})`}
                  >
                    {mode === "pct" ? fmtPct(pct, 0) : fmtInt(v)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
