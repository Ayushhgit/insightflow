import { cn } from "@/lib/utils";

/** Mark: a traffic line rising to a single highlighted moment. `inverted` for dark panels. */
export function Logo({ compact, inverted }: { compact?: boolean; inverted?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="8" className={inverted ? "fill-white" : "fill-foreground"} />
        <path d="M7 22l6-6 4 4 8-9" fill="none" stroke="var(--primary)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="25" cy="11" r="2.6" fill="var(--highlight)" />
      </svg>
      {!compact && <span className={cn("text-[16px] font-semibold tracking-[-0.01em]", inverted && "text-white")}>InsightFlow</span>}
    </div>
  );
}
