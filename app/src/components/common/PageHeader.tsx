import type { ReactNode } from "react";
import { DateRangePicker } from "@/components/layout/DateRangePicker";
import { FilterButton, FilterChips } from "@/components/layout/FilterBar";
import { cn } from "@/lib/utils";

/**
 * Page title row. The right side carries the page's own actions followed by the workspace scope controls:
 * `scope="full"` (date range + filters), `"date"` (reports that ignore filters) or `"none"`.
 */
export function PageHeader({
  title,
  description,
  actions,
  scope = "full",
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  scope?: "full" | "date" | "none";
  className?: string;
}) {
  return (
    <header className={cn("mb-6", className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 max-w-[68ch]">
          <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.015em]">{title}</h1>
          {description && <p className="mt-1 text-[14px] text-muted-foreground">{description}</p>}
        </div>
        {(actions || scope !== "none") && (
          <div className="flex flex-wrap items-center gap-2">
            {actions}
            {scope === "full" && <FilterButton />}
            {scope !== "none" && <DateRangePicker />}
          </div>
        )}
      </div>
      {scope === "full" && (
        <div className="mt-3 empty:hidden">
          <FilterChips />
        </div>
      )}
    </header>
  );
}

/** Heading for a group of panels on a page. */
export function SectionTitle({ children, right, description }: { children: ReactNode; right?: ReactNode; description?: ReactNode }) {
  return (
    <div className="mb-3 mt-10 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 className="text-[17px] font-semibold leading-snug">{children}</h2>
        {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
      </div>
      {right}
    </div>
  );
}
