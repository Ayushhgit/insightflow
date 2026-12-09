import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { fmtCompact } from "@/lib/format";

export interface BarListItem {
  key: string;
  label: ReactNode;
  value: number;
  secondary?: ReactNode;
  onClick?: () => void;
}

export function BarList({ items, className, valueFormatter = fmtCompact, color = "bg-primary/12" }: {
  items: BarListItem[];
  className?: string;
  valueFormatter?: (v: number) => string;
  color?: string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value || 0));
  return (
    <ul className={cn("space-y-1", className)}>
      {items.map((it) => {
        const inner = (
          <>
            <span aria-hidden className={cn("absolute inset-y-0 left-0 rounded-sm", color)} style={{ width: `${((it.value || 0) / max) * 100}%` }} />
            <span className="relative min-w-0 flex-1 truncate text-left">{it.label}</span>
            {it.secondary && <span className="relative text-xs text-muted-foreground tabular">{it.secondary}</span>}
            <span className="relative w-14 text-right font-medium tabular">{valueFormatter(it.value)}</span>
          </>
        );
        return (
          <li key={it.key}>
            {it.onClick ? (
              <button
                type="button"
                onClick={it.onClick}
                className="relative flex w-full cursor-pointer items-center gap-3 rounded-sm px-2 py-1 text-[13px] hover:bg-muted/60"
                title="Filter by this value"
              >
                {inner}
              </button>
            ) : (
              <div className="relative flex items-center gap-3 px-2 py-1 text-[13px]">{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
