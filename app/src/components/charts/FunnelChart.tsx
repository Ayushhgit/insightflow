import type { FunnelResult } from "@/api/types";
import { fmtDuration, fmtInt, fmtPct } from "@/lib/format";
import { cn } from "@/lib/utils";

type Step = FunnelResult["steps"][number];

/**
 * Funnel as a vertical list of steps: each step's bar is measured against everyone who entered,
 * and the gap between two steps says in words how many people left there.
 * `height` (dashboard widgets) switches to a compact layout and scrolls if needed.
 */
export function FunnelChart({ result, height, noun = "visitors" }: { result: FunnelResult; height?: number; noun?: string }) {
  const steps = result.steps ?? [];
  const total = Math.max(result.total_entered || steps[0]?.count || 0, 1);
  const compact = height !== undefined && height < 260;
  const worst = biggestDrop(steps);

  return (
    <ol className={cn(compact && "overflow-y-auto pr-1")} style={compact ? { maxHeight: height } : undefined}>
      {steps.map((s, i) => {
        const share = (s.count / total) * 100;
        const prev = steps[i - 1];
        const lost = prev ? Math.max(0, prev.count - s.count) : 0;
        const lostPct = prev && prev.count > 0 ? (lost / prev.count) * 100 : null;
        return (
          <li key={s.index}>
            {i > 0 && (
              <div className={cn("flex items-center gap-3 pl-9", compact ? "py-1" : "py-2")}>
                <span aria-hidden className="ml-[3px] h-5 w-px bg-border" />
                <span className={cn("text-[13px] text-muted-foreground", worst === i && lost > 0 && "font-medium text-destructive")}>
                  {lost > 0 ? (
                    <>
                      {fmtInt(lost)} left here ({fmtPct(lostPct, 0)})
                      {worst === i && steps.length > 2 && " · biggest drop"}
                    </>
                  ) : (
                    "Nobody left at this step"
                  )}
                  {s.median_time_from_prev_s !== null && s.median_time_from_prev_s !== undefined && s.count > 0 && (
                    <span className="font-normal text-muted-foreground"> · typically {fmtDuration(s.median_time_from_prev_s)} later</span>
                  )}
                </span>
              </div>
            )}
            <div className="grid grid-cols-[24px_minmax(0,1fr)] items-start gap-x-3">
              <span className="mt-0.5 flex size-6 items-center justify-center rounded-full bg-secondary text-[12px] font-semibold tabular">{i + 1}</span>
              <div className="min-w-0">
                <div className="flex items-baseline gap-3">
                  <span className="min-w-0 flex-1 truncate text-[14px] font-medium" title={s.label}>
                    {s.label || `Step ${i + 1}`}
                  </span>
                  <span className="text-[13px] text-muted-foreground tabular">
                    {fmtInt(s.count)} {s.count === 1 ? noun.replace(/s$/, "") : noun}
                  </span>
                  <span className="w-12 text-right text-[14px] font-semibold tabular">{fmtPct(s.conversion_from_start ?? share, 0)}</span>
                </div>
                <div aria-hidden className={cn("mt-1.5 overflow-hidden rounded-[4px] bg-muted", compact ? "h-2" : "h-3")}>
                  <div className="h-full rounded-[4px] bg-primary" style={{ width: `${s.count > 0 ? Math.max(1.5, share) : 0}%` }} />
                </div>
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Index of the step with the largest share of people lost from the step before it. */
export function biggestDrop(steps: Step[]): number | null {
  let best: number | null = null;
  let bestRate = 0;
  for (let i = 1; i < steps.length; i++) {
    const p = steps[i - 1].count;
    if (p <= 0) continue;
    const rate = (p - steps[i].count) / p;
    if (rate > bestRate) {
      bestRate = rate;
      best = i;
    }
  }
  return best;
}
