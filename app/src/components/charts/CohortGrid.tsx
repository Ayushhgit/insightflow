import type { RetentionInterval, RetentionResponse } from "@/api/types";
import { fmtDate, fmtInt, fmtPct } from "@/lib/format";
import { cn } from "@/lib/utils";

const PERIOD_PREFIX: Record<RetentionInterval, string> = { day: "Day", week: "Week", month: "Month" };

export function CohortGrid({ data, mode = "pct" }: { data: RetentionResponse; mode?: "pct" | "count" }) {
  const cohorts = data.cohorts ?? [];
  const periods = Math.max(0, ...cohorts.map((c) => c.values?.length ?? 0));
  const prefix = PERIOD_PREFIX[data.interval] ?? "Period";
  // Size-weighted average per period over cohorts that have reached that period.
  const avg = Array.from({ length: periods }).map((_, k) => {
    let num = 0;
    let den = 0;
    for (const c of cohorts) {
      if (c.values && c.values.length > k && c.size > 0) {
        num += c.values[k];
        den += c.size;
      }
    }
    return den > 0 ? (num / den) * 100 : null;
  });

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-xs tabular">
        <thead>
          <tr className="text-[11px] uppercase tracking-wide text-muted-foreground">
            <th className="px-2 py-1.5 text-left font-medium">Cohort</th>
            <th className="px-2 py-1.5 text-right font-medium">Size</th>
            {Array.from({ length: periods }).map((_, k) => (
              <th key={k} className="min-w-14 px-2 py-1.5 text-center font-medium">
                {prefix} {k}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="border-y bg-muted/40 font-medium">
            <td className="px-2 py-1.5">Average</td>
            <td className="px-2 py-1.5 text-right">{fmtInt(cohorts.reduce((a, c) => a + (c.size || 0), 0))}</td>
            {avg.map((a, k) => (
              <td key={k} className="px-2 py-1.5 text-center">
                {a === null ? "—" : fmtPct(a)}
              </td>
            ))}
          </tr>
          {cohorts.map((c) => (
            <tr key={c.cohort}>
              <td className="whitespace-nowrap px-2 py-1">{fmtDate(c.cohort)}</td>
              <td className="px-2 py-1 text-right text-muted-foreground">{fmtInt(c.size)}</td>
              {Array.from({ length: periods }).map((_, k) => {
                const v = c.values?.[k];
                if (v === undefined || v === null) return <td key={k} className="border-l-2 border-background" />;
                const r = { value: v, pct: c.size > 0 ? (v / c.size) * 100 : 0 };
                const alpha = Math.min(1, r.pct / 100);
                return (
                  <td
                    key={k}
                    className={cn("border-l-2 border-t-2 border-background px-2 py-1 text-center", alpha > 0.55 ? "text-primary-foreground" : "")}
                    style={{ background: `color-mix(in oklch, var(--primary) ${Math.round(6 + alpha * 88)}%, transparent)` }}
                    title={`${fmtInt(r.value)} of ${fmtInt(c.size)} (${fmtPct(r.pct)})`}
                  >
                    {mode === "pct" ? fmtPct(r.pct, 0) : fmtInt(r.value)}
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
