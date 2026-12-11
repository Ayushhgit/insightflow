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

/** Ranked rows: label and value on one line, a thin proportion track underneath. */
export function BarList({ items, className, valueFormatter = fmtCompact, color = "bg-primary" }: {
  items: BarListItem[];
  className?: string;
  valueFormatter?: (v: number) => string;
  /** Tailwind background class for the filled part of the track. */
  color?: string;
}) {
  const max = Math.max(1, ...items.map((i) => i.value || 0));
  return (
    <ul className={cn("-mx-2.5", className)}>
      {items.map((it) => {
        const inner = (
          <>
            <span className="flex items-baseline gap-3">
              <span className="min-w-0 flex-1 truncate text-left">{it.label}</span>
              {it.secondary && <span className="text-[12.5px] text-muted-foreground tabular">{it.secondary}</span>}
              <span className="min-w-8 text-right font-semibold tabular">{valueFormatter(it.value)}</span>
            </span>
            <span aria-hidden className="mt-1.5 block h-1 overflow-hidden rounded-full bg-muted">
              <span className={cn("block h-full rounded-full", color)} style={{ width: `${Math.max(2, ((it.value || 0) / max) * 100)}%` }} />
            </span>
          </>
        );
        return (
          <li key={it.key}>
            {it.onClick ? (
              <button
                type="button"
                onClick={it.onClick}
                className="block w-full cursor-pointer rounded-md px-2.5 py-2 text-[14px] transition-colors hover:bg-muted/70"
                title="Filter by this value"
              >
                {inner}
              </button>
            ) : (
              <div className="px-2.5 py-2 text-[14px]">{inner}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
