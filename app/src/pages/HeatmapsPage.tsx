import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Flame, Monitor, MousePointerClick, MousePointerBan, Move, Rows3, Search, Smartphone, Tablet } from "lucide-react";
import { analyticsApi, heatmapApi } from "@/api/endpoints";
import { isNotFound } from "@/api/client";
import type { DeviceType } from "@/api/types";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { useTerms } from "@/hooks/useTerms";
import { HeatmapView, type HeatmapMode } from "@/features/heatmap/HeatmapView";
import { PageHeader } from "@/components/common/PageHeader";
import { KpiStrip } from "@/components/common/KpiCard";
import { DataTable } from "@/components/common/DataTable";
import { EmptyState, ErrorState, LoadingRows } from "@/components/common/StateViews";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fmtInt, fmtPct, plural } from "@/lib/format";
import { cn } from "@/lib/utils";

const DEVICES: { value: DeviceType; label: string; icon: typeof Monitor }[] = [
  { value: "desktop", label: "Desktop", icon: Monitor },
  { value: "tablet", label: "Tablet", icon: Tablet },
  { value: "mobile", label: "Mobile", icon: Smartphone },
];

export default function HeatmapsPage() {
  const [params, setParams] = useSearchParams();
  const t = useTerms();
  const isApp = t.kind === "app";

  // Open on the device most people use.
  const trafficQ = useScopedQuery("traffic", analyticsApi.traffic);
  const used = useMemo(
    () =>
      [...(trafficQ.data?.devices ?? [])]
        .sort((a, b) => b.visitors - a.visitors)
        .map((d) => d.device_type)
        .filter((d): d is DeviceType => DEVICES.some((x) => x.value === d)),
    [trafficQ.data],
  );
  const chosen = DEVICES.find((d) => d.value === params.get("device"))?.value;
  const device: DeviceType = chosen ?? used[0] ?? (isApp ? "mobile" : "desktop");
  const deviceKnown = !!chosen || !trafficQ.isPending;
  const devices = isApp ? DEVICES.filter((d) => d.value === device || used.includes(d.value)) : DEVICES;
  const [search, setSearch] = useState("");
  const set = (k: string, v: string) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      n.set(k, v);
      return n;
    });

  const pagesQ = useScopedQuery("heatmap-pages", (s) => heatmapApi.pages(s, device), [device], { enabled: deviceKnown });
  const pages = useMemo(() => [...(pagesQ.data ?? [])].sort((a, b) => b.clicks - a.clicks || b.pageviews - a.pageviews), [pagesQ.data]);
  const path = params.get("path") ?? pages[0]?.path ?? null;
  const filteredPages = pages.filter((p) => t.pageName(p.path).toLowerCase().includes(search.toLowerCase()));
  // Native apps report taps. Scrolling and cursor movement exist on websites and in apps built with web technology.
  const tapsOnly = isApp && !pages.some((p) => p.scrolls);
  const modes: HeatmapMode[] = tapsOnly ? ["clicks"] : device === "mobile" ? ["clicks", "scroll"] : ["clicks", "scroll", "movement"]; // a phone has no cursor
  const mode = modes.find((m) => m === params.get("type")) ?? "clicks";

  const enabled = !!path && deviceKnown;
  const snapshotQ = useScopedQuery(
    "heatmap-snapshot",
    async (s) => {
      try {
        return await heatmapApi.snapshot(s, path!, device);
      } catch (e) {
        if (isNotFound(e)) return null;
        throw e;
      }
    },
    [path, device],
    { enabled },
  );
  const clicksQ = useScopedQuery("heatmap-clicks", (s) => heatmapApi.clicks(s, path!, device), [path, device], { enabled });
  const scrollQ = useScopedQuery("heatmap-scroll", (s) => heatmapApi.scrolls(s, path!, device), [path, device], {
    enabled: enabled && mode === "scroll",
  });
  const moveQ = useScopedQuery("heatmap-move", (s) => heatmapApi.movement(s, path!, device), [path, device], {
    enabled: enabled && mode === "movement",
  });

  const activeQ = mode === "clicks" ? clicksQ : mode === "scroll" ? scrollQ : moveQ;
  const loading = snapshotQ.isPending || activeQ.isPending;
  const err = activeQ.error ?? snapshotQ.error;

  const stat =
    mode === "clicks"
      ? plural(clicksQ.data?.total_clicks ?? 0, t.click)
      : mode === "scroll"
        ? `${plural(scrollQ.data?.pageviews ?? 0, t.view)} measured`
        : `${plural(moveQ.data?.total_points ?? 0, "cursor position")} sampled`;
  const isEmpty =
    (mode === "clicks" && clicksQ.data && clicksQ.data.points.length === 0) ||
    (mode === "scroll" && scrollQ.data && (scrollQ.data.buckets ?? []).length === 0) ||
    (mode === "movement" && moveQ.data && moveQ.data.points.length === 0);
  const reached = (d: number) => scrollQ.data?.buckets.find((x) => x.depth_pct === d)?.reached_pct;

  return (
    <div>
      <PageHeader
        title="Heatmaps"
        description={
          isApp
            ? "See where people tap, screen by screen."
            : "See where visitors click, how far down they scroll and where their cursor goes, page by page."
        }
        scope="date"
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {!tapsOnly && (
          <Tabs value={mode} onValueChange={(v) => set("type", v)}>
            <TabsList aria-label="Heatmap type">
              <TabsTrigger value="clicks">
                <MousePointerClick /> {t.Clicks}
              </TabsTrigger>
              <TabsTrigger value="scroll">
                <Rows3 /> Scroll<span className="hidden sm:inline"> depth</span>
              </TabsTrigger>
              {modes.includes("movement") && (
                <TabsTrigger value="movement">
                  <Move /> <span className="hidden sm:inline">Cursor movement</span>
                  <span className="sm:hidden">Movement</span>
                </TabsTrigger>
              )}
            </TabsList>
          </Tabs>
        )}
        {devices.length > 1 && (
          <Tabs value={device} onValueChange={(v) => set("device", v)}>
            <TabsList aria-label="Device">
              {devices.map((d) => (
                <TabsTrigger key={d.value} value={d.value}>
                  <d.icon /> {isApp && d.value === "mobile" ? "Phone" : d.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
        {/* Page list */}
        <Card className="flex max-h-72 flex-col overflow-hidden lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:self-start">
          <div className="space-y-2.5 px-3 pb-2 pt-3.5">
            <h2 className="px-1 text-[15px] font-semibold">{t.Pages}</h2>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-8"
                placeholder={`Find a ${t.page}`}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label={`Find a ${t.page}`}
              />
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
            {pagesQ.isPending ? (
              <LoadingRows rows={8} className="px-2" />
            ) : pagesQ.isError ? (
              <ErrorState error={pagesQ.error} onRetry={() => pagesQ.refetch()} compact />
            ) : filteredPages.length === 0 ? (
              <EmptyState
                compact
                title={pages.length ? `No matching ${t.pages}` : "No heatmap data yet"}
                description={pages.length ? undefined : `No ${device} ${t.visits} recorded in this period.`}
              />
            ) : (
              <ul className="space-y-px" role="listbox" aria-label={t.Pages}>
                {filteredPages.map((p) => (
                  <li key={p.path}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={p.path === path}
                      onClick={() => set("path", p.path)}
                      className={cn(
                        "w-full cursor-pointer rounded-md px-2.5 py-2 text-left transition-colors hover:bg-muted",
                        p.path === path && "bg-accent text-accent-foreground hover:bg-accent",
                      )}
                    >
                      <span className="block truncate text-[14px] font-medium" title={t.pageName(p.path)}>
                        {t.pageName(p.path)}
                      </span>
                      <span className="mt-0.5 block text-[12.5px] text-muted-foreground">
                        {plural(p.clicks, t.click)}, {plural(p.pageviews, "view")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <div
          className={cn(
            "grid min-w-0 items-start gap-4 [&>*]:min-w-0",
            tapsOnly && device === "mobile" && "xl:grid-cols-[minmax(0,4fr)_minmax(0,6fr)]",
          )}
        >
          {mode === "scroll" && scrollQ.data && (
            <KpiStrip
              size="sm"
              items={[
                { key: "pv", label: `${t.Views} measured`, value: fmtInt(scrollQ.data.pageviews) },
                {
                  key: "fold",
                  label: "Screen height",
                  value: scrollQ.data.avg_fold_px ? `${fmtInt(scrollQ.data.avg_fold_px)} px` : "—",
                  hint: "Average visible area before scrolling (the fold)",
                },
                { key: "50", label: "Scrolled halfway", value: fmtPct(reached(50)) },
                { key: "100", label: "Reached the bottom", value: fmtPct(reached(100)) },
              ]}
            />
          )}

          {/* Heatmap */}
          <Card className="min-w-0">
            <CardHeader className="items-center">
              <div className="min-w-0">
                <CardTitle className="truncate">{path ? t.pageName(path) : `Select a ${t.page}`}</CardTitle>
                <CardDescription>
                  {!path ? `Pick a ${t.page} from the list` : loading ? "Loading…" : `${stat} on ${device} in this period`}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              {!path ? (
                <EmptyState
                  icon={<Flame />}
                  title={`No ${t.page} selected`}
                  description={isApp ? "Heatmaps appear once people use the app." : "Heatmaps appear once pages get visits."}
                />
              ) : loading ? (
                <Skeleton className="h-[60vh] w-full" />
              ) : err && !activeQ.data ? (
                <ErrorState error={err} onRetry={() => void Promise.all([activeQ.refetch(), snapshotQ.refetch()])} />
              ) : (
                <div className="max-h-[78vh] overflow-y-auto">
                  {isEmpty && (
                    <div className="mb-3 rounded-md bg-muted px-3 py-2.5 text-[13px] text-muted-foreground">
                      No {mode === "clicks" ? t.clicks : mode === "scroll" ? "scrolling" : "cursor movement"} recorded on this {t.page} on {device} in
                      this period.
                    </div>
                  )}
                  <HeatmapView mode={mode} snapshot={snapshotQ.data ?? null} clicks={clicksQ.data} scroll={scrollQ.data} movement={moveQ.data} />
                </div>
              )}
            </CardContent>
          </Card>

          {mode === "clicks" && (
            <DataTable
              title={`Most ${t.clicked} elements`}
              description={path ? `On ${isApp ? t.pagePhrase(path) : path}` : undefined}
              exportName="heatmap-top-elements"
              rows={clicksQ.data?.top_elements}
              loading={!!path && clicksQ.isPending}
              error={clicksQ.error}
              onRetry={() => clicksQ.refetch()}
              rowKey={(r, i) => `${r.selector}-${i}`}
              initialSort={{ key: "clicks", dir: "desc" }}
              pageSize={10}
              emptyTitle={`No ${t.clicks}`}
              emptyDescription={path ? `Nobody ${t.clicked} anything on this ${t.page} in this period.` : `Select a ${t.page}.`}
              columns={[
                {
                  key: "selector",
                  header: "Element",
                  value: (r) => r.selector,
                  cell: (r) => (
                    <div className="min-w-0 max-w-[28rem]">
                      <div className="truncate font-medium">{r.text ? `“${r.text}”` : "Unlabelled element"}</div>
                      <div className="truncate font-mono text-[11.5px] text-muted-foreground" title={r.selector}>
                        {r.selector}
                      </div>
                    </div>
                  ),
                },
                { key: "clicks", header: t.Clicks, align: "right", bar: true, cell: (r) => fmtInt(r.clicks) },
                { key: "pct", header: `Share of ${t.clicks}`, align: "right", className: "hidden sm:table-cell", cell: (r) => fmtPct(r.pct) },
                {
                  key: "rage_clicks",
                  header: "Problems",
                  csvHeader: "rage_clicks",
                  className: "hidden md:table-cell",
                  value: (r) => r.rage_clicks + r.dead_clicks,
                  cell: (r) =>
                    r.rage_clicks + r.dead_clicks === 0 ? (
                      <span className="text-[13px] text-muted-foreground/60">None</span>
                    ) : (
                      <span className="inline-flex flex-wrap gap-1">
                        {r.rage_clicks > 0 && (
                          <span className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-md bg-destructive/10 px-1.5 text-[12px] font-medium text-destructive tabular">
                            <Flame className="size-3.5" aria-hidden /> {plural(r.rage_clicks, `rage ${t.click}`)}
                          </span>
                        )}
                        {r.dead_clicks > 0 && (
                          <span className="inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-md bg-warning/15 px-1.5 text-[12px] font-medium text-[color-mix(in_oklch,var(--warning)_70%,var(--foreground))] tabular">
                            <MousePointerBan className="size-3.5" aria-hidden /> {plural(r.dead_clicks, `dead ${t.click}`)}
                          </span>
                        )}
                      </span>
                    ),
                },
              ]}
            />
          )}
        </div>
      </div>
    </div>
  );
}
