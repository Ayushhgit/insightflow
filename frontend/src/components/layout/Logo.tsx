export function Logo({ compact }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="8" className="fill-foreground" />
        <path d="M6 21c4 0 5-10 10-10s6 10 10 10" fill="none" stroke="var(--primary)" strokeWidth="3" strokeLinecap="round" />
        <circle cx="16" cy="11" r="2.5" fill="var(--highlight)" />
      </svg>
      {!compact && <span className="text-[15px] font-semibold tracking-tight">InsightFlow</span>}
    </div>
  );
}
