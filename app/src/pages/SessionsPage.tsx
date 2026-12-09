import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowDownWideNarrow, ArrowUpNarrowWide, ChevronLeft, ChevronRight, PlayCircle, RotateCcw, SlidersHorizontal, VideoOff } from "lucide-react";
import { analyticsApi } from "@/api/endpoints";
import type { Filter, Session } from "@/api/types";
import type { QueryValue } from "@/api/client";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { PageHeader } from "@/components/common/PageHeader";
import { DataTable } from "@/components/common/DataTable";
import { DeviceIcon } from "@/components/common/DeviceIcon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/ui/select";
import { channelLabel, fmtDateTime, fmtDuration, fmtInt, orUnknown } from "@/lib/format";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 25;
const TEXT_PARAMS = ["min_duration", "max_duration", "visited_path", "min_clicks", "event", "visitor_id"] as const;
const BOOL_PARAMS = [
  { key: "has_replay", label: "Has replay" },
  { key: "has_rage", label: "Rage clicks" },
  { key: "has_dead", label: "Dead clicks" },
  { key: "has_errors", label: "JS errors" },
] as const;
type SortKey = "start" | "duration" | "clicks" | "errors";

export function SignalBadges({ s }: { s: Pick<Session, "rage_clicks" | "dead_clicks" | "errors"> }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {s.rage_clicks > 0 && <Badge variant="destructive">{s.rage_clicks} rage</Badge>}
      {s.dead_clicks > 0 && <Badge variant="warning">{s.dead_clicks} dead</Badge>}
      {s.errors > 0 && <Badge variant="destructive">{s.errors} err</Badge>}
      {s.rage_clicks + s.dead_clicks + s.errors === 0 && <span className="text-xs text-muted-foreground">—</span>}
    </span>
  );
}

export default function SessionsPage() {
  const { scope, href } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();

  const page = Math.max(1, Number(params.get("page")) || 1);
  const sort = (["start", "duration", "clicks", "errors"].includes(params.get("sort") ?? "") ? params.get("sort") : "start") as SortKey;
  const order = params.get("order") === "asc" ? "asc" : "desc";
  const device = params.get("device") ?? "any";

  const [draft, setDraft] = useState<Record<string, string>>({});
  useEffect(() => {
    const d: Record<string, string> = {};
    for (const k of TEXT_PARAMS) d[k] = params.get(k) ?? "";
    setDraft(d);
  }, [params]);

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
    for (const b of BOOL_PARAMS) if (params.get(b.key) === "true") out[b.key] = true;
    return out;
  }, [params, page, sort, order]);

  // Device is expressed through the contract's `filters` param.
  const effectiveScope = useMemo(() => {
    const filters: Filter[] =
      device !== "any" ? [...scope.filters.filter((f) => f.key !== "device_type"), { key: "device_type", op: "eq", value: device }] : scope.filters;
    return { ...scope, filters };
  }, [scope, device]);

  const q = useQuery({
    queryKey: ["analytics", "sessions", effectiveScope.projectId, effectiveScope.from, effectiveScope.to, JSON.stringify(effectiveScope.filters), apiParams],
    queryFn: () => analyticsApi.sessions(effectiveScope, apiParams),
    enabled: !!scope.projectId,
    placeholderData: keepPreviousData,
  });
  const eventsQ = useScopedQuery("events", analyticsApi.events);

  const total = q.data?.total ?? 0;
  const pageSize = q.data?.page_size || PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const activeCount =
    TEXT_PARAMS.filter((k) => params.get(k)).length + BOOL_PARAMS.filter((b) => params.get(b.key) === "true").length + (device !== "any" ? 1 : 0);

  const applyDraft = () =>
    setParam((p) => {
      for (const k of TEXT_PARAMS) {
        const v = (draft[k] ?? "").trim();
        if (v) p.set(k, v);
        else p.delete(k);
      }
      p.delete("page");
    });

  const reset = () =>
    setParam((p) => {
      for (const k of TEXT_PARAMS) p.delete(k);
      for (const b of BOOL_PARAMS) p.delete(b.key);
      p.delete("device");
      p.delete("page");
    });

  return (
    <div>
      <PageHeader title="Sessions" description="Every visit, with replays where recording was enabled." />

      <Card className="mb-4">
        <CardContent className="pt-3.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              applyDraft();
            }}
          >
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <SlidersHorizontal className="size-4 text-muted-foreground" />
              <span className="text-[13px] font-medium">Session filters</span>
              {activeCount > 0 && <Badge variant="default">{activeCount} active</Badge>}
              <div className="flex-1" />
              {BOOL_PARAMS.map((b) => {
                const on = params.get(b.key) === "true";
                return (
                  <button
                    key={b.key}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setParam((p) => {
                        if (on) p.delete(b.key);
                        else p.set(b.key, "true");
                        p.delete("page");
                      })
                    }
                    className={cn(
                      "h-7 cursor-pointer rounded-full border px-2.5 text-xs font-medium transition-colors",
                      on ? "border-primary/40 bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {b.label}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
              <div className="space-y-1">
                <Label htmlFor="sf-min">Min duration (s)</Label>
                <Input id="sf-min" type="number" min={0} value={draft.min_duration ?? ""} onChange={(e) => setDraft({ ...draft, min_duration: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sf-max">Max duration (s)</Label>
                <Input id="sf-max" type="number" min={0} value={draft.max_duration ?? ""} onChange={(e) => setDraft({ ...draft, max_duration: e.target.value })} />
              </div>
              <div className="col-span-2 space-y-1">
                <Label htmlFor="sf-path">Visited page</Label>
                <Input id="sf-path" placeholder="/checkout" value={draft.visited_path ?? ""} onChange={(e) => setDraft({ ...draft, visited_path: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sf-clicks">Min clicks</Label>
                <Input id="sf-clicks" type="number" min={0} value={draft.min_clicks ?? ""} onChange={(e) => setDraft({ ...draft, min_clicks: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sf-event">Performed event</Label>
                <Input id="sf-event" list="sf-event-list" placeholder="signup" value={draft.event ?? ""} onChange={(e) => setDraft({ ...draft, event: e.target.value })} />
                <datalist id="sf-event-list">
                  {(eventsQ.data?.events ?? []).map((ev) => (
                    <option key={ev.event} value={ev.event} />
                  ))}
                </datalist>
              </div>
              <div className="space-y-1">
                <Label>Device</Label>
                <SimpleSelect
                  ariaLabel="Device"
                  value={device}
                  onValueChange={(v) =>
                    setParam((p) => {
                      if (v === "any") p.delete("device");
                      else p.set("device", v);
                      p.delete("page");
                    })
                  }
                  options={[
                    { value: "any", label: "Any device" },
                    { value: "desktop", label: "Desktop" },
                    { value: "tablet", label: "Tablet" },
                    { value: "mobile", label: "Mobile" },
                  ]}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sf-visitor">Visitor ID</Label>
                <Input id="sf-visitor" value={draft.visitor_id ?? ""} onChange={(e) => setDraft({ ...draft, visitor_id: e.target.value })} />
              </div>
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={reset} disabled={activeCount === 0}>
                <RotateCcw /> Reset
              </Button>
              <Button type="submit" size="sm">
                Apply filters
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <DataTable
        title={q.data ? `${fmtInt(total)} sessions` : "Sessions"}
        exportName={`sessions-page-${page}`}
        rows={q.data?.items}
        loading={q.isPending}
        error={q.error}
        onRetry={() => q.refetch()}
        manualSort
        pageSize={PAGE_SIZE}
        rowKey={(r) => r.session_id}
        onRowClick={(r) => navigate(href(`/sessions/${encodeURIComponent(r.session_id)}`))}
        rowLabel={(r) => `Open session ${r.session_id}`}
        emptyTitle="No sessions match"
        emptyDescription="Adjust the session filters, date range or global filters."
        actions={
          <div className="flex items-center gap-1">
            <SimpleSelect<SortKey>
              ariaLabel="Sort sessions by"
              className="h-7 w-32 text-xs"
              value={sort}
              onValueChange={(v) =>
                setParam((p) => {
                  p.set("sort", v);
                  p.delete("page");
                })
              }
              options={[
                { value: "start", label: "Start time" },
                { value: "duration", label: "Duration" },
                { value: "clicks", label: "Clicks" },
                { value: "errors", label: "Errors" },
              ]}
            />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={order === "desc" ? "Sort ascending" : "Sort descending"}
              onClick={() => setParam((p) => p.set("order", order === "desc" ? "asc" : "desc"))}
            >
              {order === "desc" ? <ArrowDownWideNarrow /> : <ArrowUpNarrowWide />}
            </Button>
          </div>
        }
        columns={[
          {
            key: "has_replay",
            header: "",
            value: (r) => (r.has_replay ? "yes" : "no"),
            csvHeader: "has_replay",
            cell: (r) =>
              r.has_replay ? (
                <PlayCircle className="size-4 text-primary" aria-label="Replay available" />
              ) : (
                <VideoOff className="size-4 text-muted-foreground/50" aria-label="No replay" />
              ),
          },
          { key: "start", header: "Started", value: (r) => String(r.start), cell: (r) => <span className="whitespace-nowrap">{fmtDateTime(r.start)}</span> },
          {
            key: "visitor_id",
            header: "Visitor",
            cell: (r) => (
              <div className="max-w-36">
                <div className="truncate font-mono text-[11px]" title={r.visitor_id}>
                  {r.visitor_id}
                </div>
                <div className="flex gap-1">
                  {r.user_id && <span className="truncate text-[11px] text-primary">{r.user_id}</span>}
                  {r.is_new && <span className="text-[11px] text-muted-foreground">new</span>}
                </div>
              </div>
            ),
          },
          {
            key: "entry_path",
            header: "Entry → exit",
            value: (r) => r.entry_path ?? r.entry_url,
            cell: (r) => (
              <div className="max-w-60 font-mono text-[11px]">
                <div className="truncate" title={r.entry_url ?? undefined}>
                  {r.entry_path ?? "—"}
                </div>
                {r.exit_path && r.exit_path !== r.entry_path && <div className="truncate text-muted-foreground">→ {r.exit_path}</div>}
              </div>
            ),
          },
          { key: "duration_s", header: "Duration", align: "right", cell: (r) => fmtDuration(r.duration_s) },
          { key: "pageviews", header: "Pages", align: "right", cell: (r) => fmtInt(r.pageviews) },
          { key: "clicks", header: "Clicks", align: "right", cell: (r) => fmtInt(r.clicks) },
          {
            key: "signals",
            header: "Signals",
            value: (r) => `rage:${r.rage_clicks} dead:${r.dead_clicks} errors:${r.errors}`,
            cell: (r) => <SignalBadges s={r} />,
          },
          {
            key: "device_type",
            header: "Device",
            value: (r) => [r.device_type, r.browser, r.os].filter(Boolean).join(" / "),
            cell: (r) => (
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs">
                <DeviceIcon type={r.device_type} className="size-3.5 text-muted-foreground" />
                {orUnknown(r.browser)} · {orUnknown(r.os)}
              </span>
            ),
          },
          { key: "country", header: "Country", cell: (r) => orUnknown(r.country) },
          { key: "channel", header: "Channel", value: (r) => r.channel, cell: (r) => <span className="whitespace-nowrap">{channelLabel(r.channel)}</span> },
        ]}
      />

      {q.data && total > 0 && (
        <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Page {page} of {pages} · showing {fmtInt((page - 1) * pageSize + 1)}–{fmtInt(Math.min(total, page * pageSize))} of {fmtInt(total)}
          </span>
          <div className="flex gap-1">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setParam((p) => p.set("page", String(page - 1)))}>
              <ChevronLeft /> Previous
            </Button>
            <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setParam((p) => p.set("page", String(page + 1)))}>
              Next <ChevronRight />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
