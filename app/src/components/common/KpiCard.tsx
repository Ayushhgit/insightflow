import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn, isNum } from "@/lib/utils";

export interface KpiItem {
  key: string;
  label: string;
  value: ReactNode;
  /** Percent change vs the previous period (0–100 scale), null when not comparable. */
  change?: number | null;
  /** Raw previous-period value, used to say "none before" when the change can't be computed. */
  previousRaw?: number | null;
  /** Formatted previous-period value for the tooltip. */
  previous?: ReactNode;
  /** When true, a decrease is good (bounce rate, load time). */
  invert?: boolean;
  /** Replaces the value line, e.g. a setup prompt. */
  note?: ReactNode;
  hint?: string;
}

function Delta({ item }: { item: KpiItem }) {
  const { change, previousRaw, previous, invert } = item;
  if (isNum(change)) {
    const flat = Math.abs(change) < 0.05;
    const up = change > 0;
    const good = flat ? null : invert ? !up : up;
    const Icon = up ? ArrowUpRight : ArrowDownRight;
    return (
      <span className="text-[12.5px] text-muted-foreground" title={previous !== undefined ? `Previous period: ${String(previous)}` : undefined}>
        <span className={cn("inline-flex items-center font-medium tabular", good === true && "text-success", good === false && "text-destructive")}>
          {!flat && <Icon className="size-3.5" aria-hidden />}
          {flat ? "No change" : `${Math.abs(change).toFixed(Math.abs(change) >= 100 ? 0 : 1)}%`}
        </span>{" "}
        vs previous
      </span>
    );
  }
  void previousRaw;
  return null;
}

/** One cell of a KPI strip. */
export function Kpi({
  item,
  loading,
  selected,
  onSelect,
  size = "lg",
}: {
  item: KpiItem;
  loading?: boolean;
  selected?: boolean;
  onSelect?: () => void;
  size?: "lg" | "sm";
}) {
  const body = (
    <>
      <span className={cn("block truncate text-[13px] text-muted-foreground", selected && "text-foreground")} title={item.hint}>
        {item.label}
      </span>
      {loading ? (
        <Skeleton className={cn("mt-2", size === "lg" ? "h-8 w-24" : "h-6 w-16")} />
      ) : item.note ? (
        <span className="mt-1.5 block text-[13px] text-muted-foreground">{item.note}</span>
      ) : (
        <span className={cn("mt-0.5 block font-semibold tracking-[-0.01em]", size === "lg" ? "text-[30px] leading-[1.15]" : "text-[21px] leading-tight")}>
          {item.value}
        </span>
      )}
      {!loading && !item.note && isNum(item.change) && (
        <span className="mt-1 block">
          <Delta item={item} />
        </span>
      )}
    </>
  );
  const cls = cn(
    "relative block w-full min-w-0 px-5 py-4 text-left max-sm:px-3.5",
    onSelect && "cursor-pointer transition-colors hover:bg-muted/50",
    selected && "after:absolute after:inset-x-0 after:top-0 after:h-[3px] after:bg-primary",
  );
  return onSelect ? (
    <button type="button" className={cls} onClick={onSelect} aria-pressed={selected}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/**
 * KPIs on one surface, separated by rules rather than boxed individually.
 * Pass `selected` + `onSelect` to make the strip drive a chart.
 */
export function KpiStrip({
  items,
  loading,
  selected,
  onSelect,
  size = "lg",
  className,
  columns,
}: {
  items: KpiItem[];
  loading?: boolean;
  selected?: string;
  onSelect?: (key: string) => void;
  size?: "lg" | "sm";
  className?: string;
  /** Columns at the widest breakpoint (defaults to the item count, max 5). */
  columns?: number;
}) {
  const cols = columns ?? Math.min(items.length, 5);
  return (
    <Card className={cn("overflow-hidden", className)}>
      <div
        className={cn(
          "grid grid-cols-2 gap-px bg-border [&>*]:bg-card max-md:[&>*:last-child:nth-child(odd)]:col-span-2",
          cols === 3 && "md:grid-cols-3",
          cols === 4 && "md:grid-cols-4",
          cols === 5 && "md:grid-cols-5",
        )}
      >
        {items.map((it) => (
          <Kpi
            key={it.key}
            item={it}
            loading={loading}
            size={size}
            selected={selected === it.key}
            onSelect={onSelect ? () => onSelect(it.key) : undefined}
          />
        ))}
      </div>
    </Card>
  );
}

/** Single framed KPI, for places that show one number on its own (dashboard widgets). */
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
  invert?: boolean;
  hint?: string;
  loading?: boolean;
  className?: string;
}) {
  return (
    <Card className={cn("overflow-hidden", className)}>
      <Kpi item={{ key: label, label, value, change, previous, invert, hint }} loading={loading} />
    </Card>
  );
}
