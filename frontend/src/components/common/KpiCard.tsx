import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tip } from "@/components/ui/tooltip";
import { fmtChange } from "@/lib/format";
import { cn, isNum } from "@/lib/utils";

export function KpiCard({
  label,
  value,
  change,
  previous,
  invert,
  hint,
  loading,
  className,
}: {
  label: string;
  value: ReactNode;
  change?: number | null;
  previous?: ReactNode;
  /** When true, a decrease is good (e.g. bounce rate). */
  invert?: boolean;
  hint?: string;
  loading?: boolean;
  className?: string;
}) {
  const up = isNum(change) && change > 0;
  const down = isNum(change) && change < 0;
  const good = invert ? down : up;
  const bad = invert ? up : down;
  return (
    <Card className={cn("px-4 py-3", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs font-medium text-muted-foreground" title={hint}>
          {label}
        </span>
        {change !== undefined && !loading && (
          <Tip content={previous !== undefined ? <>Previous period: {previous}</> : "vs previous period"}>
            <span
              className={cn(
                "inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[11px] font-medium tabular",
                good && "bg-success/12 text-success",
                bad && "bg-destructive/10 text-destructive",
                !good && !bad && "text-muted-foreground",
              )}
            >
              {up ? <ArrowUpRight className="size-3" /> : down ? <ArrowDownRight className="size-3" /> : <Minus className="size-3" />}
              {fmtChange(change)}
            </span>
          </Tip>
        )}
      </div>
      {loading ? (
        <Skeleton className="mt-2 h-7 w-24" />
      ) : (
        <div className="mt-1 text-[22px] font-semibold tracking-tight tabular">{value}</div>
      )}
    </Card>
  );
}
