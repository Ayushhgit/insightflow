import { useEffect, useMemo, useState } from "react";
import { shortPlace } from "@/features/sessions/labels";
import { useNavigate, useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Bug,
  ChevronLeft,
  ChevronRight,
  Flame,
  MousePointerClick,
  OctagonX,
  PlayCircle,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { analyticsApi } from "@/api/endpoints";
import type { Filter, Session } from "@/api/types";
import type { QueryValue } from "@/api/client";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { useTerms } from "@/hooks/useTerms";
import { PageHeader } from "@/components/common/PageHeader";
import { DataTable } from "@/components/common/DataTable";
import { DeviceIcon } from "@/components/common/DeviceIcon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SimpleSelect } from "@/components/ui/select";
import { channelLabel, eventLabel, fmtDateTime, fmtDuration, fmtInt, fmtRelative, plural, visitorLabel } from "@/lib/format";
import { modelLabel, osLabel } from "@/lib/device";
import type { Terms } from "@/lib/terms";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 25;
const TEXT_PARAMS = ["min_duration", "max_duration", "visited_path", "min_clicks", "event", "visitor_id"] as const;
type TextParam = (typeof TEXT_PARAMS)[number];
const BOOL_PARAMS = ["has_replay", "has_rage", "has_dead", "has_errors", "has_crash"] as const;
type BoolParam = (typeof BOOL_PARAMS)[number];
const boolLabel = (k: BoolParam, t: Terms): string =>
  ({ has_replay: "Has replay", has_rage: `Rage ${t.clicks}`, has_dead: `Dead ${t.clicks}`, has_errors: "Errors", has_crash: "Crashed" })[k];
/** Websites don't crash, and most app SDKs can't tell a tap that did nothing. */
const boolShown = (k: BoolParam, t: Terms) => k !== (t.kind === "app" ? "has_dead" : "has_crash");
type SortKey = "start" | "duration" | "clicks" | "errors";

const DEVICES = [
  { value: "any", label: "Any" },
  { value: "desktop", label: "Desktop" },
  { value: "tablet", label: "Tablet" },
  { value: "mobile", label: "Mobile" },
];

/** How each advanced filter reads as a chip. */
function advancedChip(k: TextParam, v: string, t: Terms): string {
  switch (k) {
    case "min_duration":
      return `Longer than ${fmtDuration(Number(v))}`;
    case "max_duration":
      return `Shorter than ${fmtDuration(Number(v))}`;
    case "visited_path":
      return `Visited ${v}`;
    case "min_clicks":
      return `At least ${plural(Number(v), t.click)}`;
    case "event":
      return `Did “${eventLabel(v, t.kind)}”`;
    case "visitor_id":
      return `${t.Visitor} ${v.length > 12 ? `${v.slice(0, 12)}…` : v}`;
  }
}

/** Frustration signals as small colored icons with counts; text alternatives in title/aria-label. */
export function SignalBadges({ s, size = "sm" }: { s: Pick<Session, "rage_clicks" | "dead_clicks" | "errors" | "crashes">; size?: "sm" | "md" }) {
  const t = useTerms();
  const items = [
    { n: s.crashes, Icon: OctagonX, label: "crash", many: "crashes", cls: "text-white bg-destructive" },
    { n: s.rage_clicks, Icon: Flame, label: `rage ${t.click}`, cls: "text-destructive bg-destructive/10" },
    {
      n: s.dead_clicks,
      Icon: MousePointerClick,
      label: `dead ${t.click}`,
      cls: "text-[color-mix(in_oklch,var(--warning)_70%,var(--foreground))] bg-warning/15",
    },
    { n: s.errors - s.crashes, Icon: Bug, label: "error", cls: "text-destructive bg-destructive/10" },
  ].filter((i) => i.n > 0);
  if (!items.length) return <span className="text-[13px] text-muted-foreground/60">None</span>;
  return (
    <span className={cn("inline-flex gap-1", size === "md" ? "flex-wrap" : "flex-nowrap")}>
      {items.map(({ n, Icon, label, many, cls }) => (
        <span
          key={label}
          title={plural(n, label, many)}
          aria-label={plural(n, label, many)}
          className={cn(
            "inline-flex items-center gap-1 rounded-md font-medium tabular",
            size === "sm" ? "h-6 px-1.5 text-[12px]" : "h-7 px-2 text-[13px]",
            cls,
          )}
        >
          <Icon className={size === "sm" ? "size-3.5" : "size-4"} aria-hidden />
          {size === "md" ? plural(n, label, many) : n}
        </span>
      ))}
    </span>
  );
}

/** What the visit ran on: "Chrome on Android" on a website, "Google Pixel 8, Android 15" in an app. */
export const deviceLine = (s: Session): string =>
  (s.app
    ? [modelLabel(s.device), s.os && osLabel(s.os, s.device, true)].filter(Boolean).join(", ")
    : [s.browser, s.os].filter(Boolean).join(" on ")) || "Unknown";

function ToggleChip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 cursor-pointer items-center rounded-md border px-3 text-[13px] font-medium transition-colors",
        on ? "border-primary bg-accent text-accent-foreground" : "bg-card text-foreground/80 hover:bg-muted hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

export default function SessionsPage() {
  const { scope, href } = useWorkspace();
  const t = useTerms();
  const isApp = t.kind === "app";
  const [params, setParams] = useSearchParams();
  const toggles = BOOL_PARAMS.filter((k) => boolShown(k, t) || params.get(k) === "true");
  const navigate = useNavigate();
  const [moreOpen, setMoreOpen] = useState(false);

  const page = Math.max(1, Number(params.get("page")) || 1);
  const sort = (["start", "duration", "clicks", "errors"].includes(params.get("sort") ?? "") ? params.get("sort") : "start") as SortKey;
  const order = params.get("order") === "asc" ? "asc" : "desc";
  const device = params.get("device") ?? "any";

  const [draft, setDraft] = useState<Record<string, string>>({});
  const [draftDevice, setDraftDevice] = useState(device);
  useEffect(() => {
    const d: Record<string, string> = {};
    for (const k of TEXT_PARAMS) d[k] = params.get(k) ?? "";
    setDraft(d);
    setDraftDevice(params.get("device") ?? "any");
  }, [params, moreOpen]);

  const setParam = (mut: (p: URLSearchParams) => void) =>
    setParams((prev) => {
      const n = new URLSearchParams(prev);
      mut(n);
      return n;
    });

  const apiParams = useMemo(() => {
    const out: Record<string, QueryValue> = { page, page_size: PAGE_SIZE, sort, order };
    for (const k of TEXT_PARAMS) {
      const v = params.get(k);
      if (v) out[k] = v;
    }
    for (const k of BOOL_PARAMS) if (params.get(k) === "true") out[k] = true;
    return out;
  }, [params, page, sort, order]);

  // Device is expressed through the contract's `filters` param.
  const effectiveScope = useMemo(() => {
    const filters: Filter[] =
      device !== "any" ? [...scope.filters.filter((f) => f.key !== "device_type"), { key: "device_type", op: "eq", value: device }] : scope.filters;
    return { ...scope, filters };
  }, [scope, device]);

  const q = useQuery({
    queryKey: [
      "analytics",
      "sessions",
      effectiveScope.projectId,
      effectiveScope.from,
      effectiveScope.to,
      JSON.stringify(effectiveScope.filters),
      apiParams,
    ],
    queryFn: () => analyticsApi.sessions(effectiveScope, apiParams),
    enabled: !!scope.projectId,
    placeholderData: keepPreviousData,
  });
  const eventsQ = useScopedQuery("events", analyticsApi.events);

  const total = q.data?.total ?? 0;
  const pageSize = q.data?.page_size || PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const activeAdvanced = TEXT_PARAMS.filter((k) => params.get(k));
  const advancedCount = activeAdvanced.length + (device !== "any" ? 1 : 0);
  const anyActive = advancedCount > 0 || BOOL_PARAMS.some((k) => params.get(k) === "true");

  const applyDraft = () =>
    setParam((p) => {
      for (const k of TEXT_PARAMS) {
        const v = (draft[k] ?? "").trim();
        if (v) p.set(k, v);
        else p.delete(k);
      }
      if (draftDevice === "any") p.delete("device");
      else p.set("device", draftDevice);
      p.delete("page");
    });

  const reset = () =>
    setParam((p) => {
      for (const k of TEXT_PARAMS) p.delete(k);
      for (const k of BOOL_PARAMS) p.delete(k);
      p.delete("device");
      p.delete("page");
    });

  const field = (k: TextParam, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="space-y-1.5">
      <Label htmlFor={`sf-${k}`}>{label}</Label>
      <Input id={`sf-${k}`} value={draft[k] ?? ""} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} {...props} />
    </div>
  );

  return (
    <div>
      <PageHeader
        title="Sessions"
        description={`Every ${isApp ? "use of your app" : "visit to your site"}. Open one to watch the replay and see what happened, step by step.`}
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {toggles.map((k) => {
          const on = params.get(k) === "true";
          return (
            <ToggleChip
              key={k}
              on={on}
              onClick={() =>
                setParam((p) => {
                  if (on) p.delete(k);
                  else p.set(k, "true");
                  p.delete("page");
                })
              }
            >
              {boolLabel(k, t)}
            </ToggleChip>
          );
        })}
        <Popover open={moreOpen} onOpenChange={setMoreOpen}>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="sm" className="text-foreground/80">
              <SlidersHorizontal /> More filters
              {advancedCount > 0 && (
                <span className="rounded-full bg-primary px-1.5 text-[11px] leading-[18px] text-primary-foreground tabular">{advancedCount}</span>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[min(92vw,400px)] p-4">
            <form
              className="space-y-3.5"
              onSubmit={(e) => {
                e.preventDefault();
                applyDraft();
                setMoreOpen(false);
              }}
            >
              <div className="grid grid-cols-2 gap-3">
                {field("min_duration", "Longer than (seconds)", { type: "number", min: 0, inputMode: "numeric" })}
                {field("max_duration", "Shorter than (seconds)", { type: "number", min: 0, inputMode: "numeric" })}
              </div>
              {field("visited_path", isApp ? "Saw this screen" : "Visited page", { placeholder: isApp ? "Checkout" : "/checkout" })}
              <div className="grid grid-cols-2 gap-3">
                {field("min_clicks", `At least this many ${t.clicks}`, { type: "number", min: 0, inputMode: "numeric" })}
                <div className="space-y-1.5">
                  <Label htmlFor="sf-event">Did this event</Label>
                  <Input
                    id="sf-event"
                    list="sf-event-list"
                    placeholder="signup"
                    value={draft.event ?? ""}
                    onChange={(e) => setDraft({ ...draft, event: e.target.value })}
                  />
                  <datalist id="sf-event-list">
                    {(eventsQ.data?.events ?? []).map((ev) => (
                      <option key={ev.event} value={ev.event} label={eventLabel(ev.event, t.kind)} />
                    ))}
                  </datalist>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Device</Label>
                <div className="flex gap-1.5" role="radiogroup" aria-label="Device">
                  {DEVICES.map((d) => (
                    <button
                      key={d.value}
                      type="button"
                      role="radio"
                      aria-checked={draftDevice === d.value}
                      onClick={() => setDraftDevice(d.value)}
                      className={cn(
                        "h-8 flex-1 cursor-pointer rounded-md border text-[13px] transition-colors",
                        draftDevice === d.value ? "border-primary bg-accent font-medium text-accent-foreground" : "hover:bg-muted",
                      )}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
              {field("visitor_id", `${t.Visitor} ID`, { placeholder: `Paste a ${t.visitor} ID` })}
              <div className="flex justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setDraft({});
                    setDraftDevice("any");
                  }}
                >
                  Clear
                </Button>
                <Button type="submit">Apply filters</Button>
              </div>
            </form>
          </PopoverContent>
        </Popover>

        <div className="ml-auto flex items-center gap-1">
          <span className="hidden text-[13px] text-muted-foreground sm:inline">Sort by</span>
          <SimpleSelect<SortKey>
            ariaLabel="Sort sessions by"
            className="h-8 w-32"
            value={sort}
            onValueChange={(v) =>
              setParam((p) => {
                p.set("sort", v);
                p.delete("page");
              })
            }
            options={[
              { value: "start", label: "Most recent" },
              { value: "duration", label: "Duration" },
              { value: "clicks", label: t.Clicks },
              { value: "errors", label: "Errors" },
            ]}
          />
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={order === "desc" ? "Sort ascending" : "Sort descending"}
            title={order === "desc" ? "Highest first" : "Lowest first"}
            onClick={() => setParam((p) => p.set("order", order === "desc" ? "asc" : "desc"))}
          >
            {order === "desc" ? <ArrowDownWideNarrow /> : <ArrowUpNarrowWide />}
          </Button>
        </div>
      </div>

      {(activeAdvanced.length > 0 || device !== "any" || anyActive) && (
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          {activeAdvanced.map((k) => (
            <span key={k} className="inline-flex h-7 items-center gap-1 rounded-md bg-accent pl-2.5 pr-1 text-[13px] text-accent-foreground">
              {advancedChip(k, params.get(k)!, t)}
              <button
                type="button"
                className="cursor-pointer rounded p-1 hover:bg-primary/15"
                aria-label={`Remove filter: ${advancedChip(k, params.get(k)!, t)}`}
                onClick={() =>
                  setParam((p) => {
                    p.delete(k);
                    p.delete("page");
                  })
                }
              >
                <X className="size-3.5" />
              </button>
            </span>
          ))}
          {device !== "any" && (
            <span className="inline-flex h-7 items-center gap-1 rounded-md bg-accent pl-2.5 pr-1 text-[13px] text-accent-foreground">
              On {device}
              <button
                type="button"
                className="cursor-pointer rounded p-1 hover:bg-primary/15"
                aria-label="Remove device filter"
                onClick={() =>
                  setParam((p) => {
                    p.delete("device");
                    p.delete("page");
                  })
                }
              >
                <X className="size-3.5" />
              </button>
            </span>
          )}
          <Button variant="ghost" size="sm" className="h-7 px-2 text-muted-foreground" onClick={reset}>
            Clear session filters
          </Button>
        </div>
      )}

      <DataTable
        title={q.data ? plural(total, "session") : "Sessions"}
        exportName={`sessions-page-${page}`}
        rows={q.data?.items}
        loading={q.isPending}
        error={q.error}
        onRetry={() => q.refetch()}
        manualSort
        pageSize={PAGE_SIZE}
        rowKey={(r) => r.session_id}
        onRowClick={(r) => navigate(href(`/sessions/${encodeURIComponent(r.session_id)}`))}
        rowLabel={(r) => `Open session by ${visitorLabel(r.visitor_id, r.user_id, t.kind)}, ${fmtDateTime(r.start)}`}
        emptyTitle={anyActive ? "No sessions match these filters" : "No sessions in this period"}
        emptyDescription={
          anyActive ? (
            <>
              Try removing a filter.{" "}
              <button type="button" className="cursor-pointer text-primary hover:underline" onClick={reset}>
                Clear session filters
              </button>
            </>
          ) : (
            `${t.Visits} appear here a minute after they happen. Try a longer date range.`
          )
        }
        columns={[
          {
            key: "has_replay",
            header: <span className="sr-only">Replay</span>,
            csvHeader: "has_replay",
            className: "w-8 !pr-0",
            value: (r) => (r.has_replay ? "yes" : "no"),
            cell: (r) =>
              r.has_replay ? (
                <PlayCircle className="size-[18px] text-primary" aria-label="Replay available" />
              ) : (
                <span className="block size-[18px]" aria-label="No replay" />
              ),
          },
          {
            key: "visitor_id",
            header: t.Visitor,
            csvHeader: "visitor_id",
            value: (r) => `${r.visitor_id} (${r.channel ?? "unknown"})`,
            cell: (r) => (
              <div className="min-w-0 max-w-36 sm:max-w-40">
                <div className="truncate font-medium" title={r.user_id ?? r.visitor_id}>
                  {visitorLabel(r.visitor_id, r.user_id, t.kind)}
                </div>
                <div className="truncate text-[12.5px] text-muted-foreground" title={r.referrer_domain ?? undefined}>
                  {r.is_new ? "New" : "Returning"}
                  {r.channel !== "direct" ? `, from ${channelLabel(r.channel).toLowerCase()}` : isApp ? "" : ", came directly"}
                </div>
              </div>
            ),
          },
          {
            key: "start",
            header: "When",
            value: (r) => String(r.start),
            cell: (r) => (
              <div className="whitespace-nowrap">
                <div>{fmtRelative(r.start)}</div>
                <div className="hidden text-[12.5px] text-muted-foreground sm:block">{fmtDateTime(r.start)}</div>
              </div>
            ),
          },
          {
            key: "entry_path",
            header: isApp ? "Screens" : "Pages visited",
            className: "hidden sm:table-cell",
            value: (r) => [r.entry_path ?? r.entry_url, r.exit_path].filter(Boolean).join(" -> "),
            csvHeader: "entry_exit",
            cell: (r) => {
              const exit = r.exit_path && r.exit_path !== r.entry_path ? t.pageName(r.exit_path) : null;
              return (
                <div className="min-w-0 max-w-[13rem] 2xl:max-w-[22rem]">
                  <div className="truncate" title={[r.entry_path && t.pageName(r.entry_path), exit].filter(Boolean).join(" → ")}>
                    {t.pageName(r.entry_path)}
                    {exit && <span className="text-muted-foreground"> → {exit}</span>}
                  </div>
                  <div className="text-[12.5px] text-muted-foreground">
                    {plural(r.pageviews, t.page)}, {plural(r.clicks, t.click)}
                  </div>
                </div>
              );
            },
          },
          {
            key: "duration_s",
            header: "Duration",
            align: "right",
            cell: (r) => <span className="whitespace-nowrap">{fmtDuration(r.duration_s)}</span>,
          },
          {
            key: "signals",
            header: "Problems",
            className: "hidden md:table-cell",
            value: (r) => `${isApp ? `crashes:${r.crashes} ` : ""}rage:${r.rage_clicks} dead:${r.dead_clicks} errors:${r.errors}`,
            cell: (r) => <SignalBadges s={r} />,
          },
          {
            key: "device_type",
            header: "Device",
            className: "hidden lg:table-cell",
            value: (r) => [r.device_type, modelLabel(r.device), r.browser, r.os, r.country].filter(Boolean).join(" / "),
            cell: (r) => {
              // A phone's model is long enough to fill the line; its system goes below.
              const model = r.app ? modelLabel(r.device) : "";
              const system = model && r.os ? osLabel(r.os, r.device, true) : "";
              return (
                <div className={cn("flex items-start gap-2", isApp ? "max-w-56" : "max-w-40")}>
                  <DeviceIcon type={r.device_type} className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 truncate">
                    <div className="truncate">{model || deviceLine(r)}</div>
                    <div className="truncate text-[12.5px] text-muted-foreground">{[system, shortPlace(r)].filter(Boolean).join(", ")}</div>
                  </div>
                </div>
              );
            },
          },
        ]}
      />

      {q.data && total > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted-foreground">
          <span className="tabular">
            Showing {fmtInt((page - 1) * pageSize + 1)}–{fmtInt(Math.min(total, page * pageSize))} of {fmtInt(total)}
          </span>
          {pages > 1 && (
            <div className="flex gap-1.5">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setParam((p) => p.set("page", String(page - 1)))}>
                <ChevronLeft /> Previous
              </Button>
              <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setParam((p) => p.set("page", String(page + 1)))}>
                Next <ChevronRight />
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
