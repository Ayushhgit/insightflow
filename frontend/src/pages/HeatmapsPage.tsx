import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Camera, Flame, Monitor, MousePointerClick, Move, Rows3, Search, Smartphone, Tablet } from "lucide-react";
import { heatmapApi } from "@/api/endpoints";
import { isNotFound } from "@/api/client";
import type { DeviceType } from "@/api/types";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { HeatmapView, type HeatmapMode } from "@/features/heatmap/HeatmapView";
import { PageHeader } from "@/components/common/PageHeader";
import { DataTable } from "@/components/common/DataTable";
import { EmptyState, ErrorState, LoadingRows } from "@/components/common/StateViews";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Tip } from "@/components/ui/tooltip";
import { fmtCompact, fmtInt, fmtPct } from "@/lib/format";
import { cn } from "@/lib/utils";

const DEVICES: { value: DeviceType; label: string; icon: typeof Monitor }[] = [
  { value: "desktop", label: "Desktop", icon: Monitor },
  { value: "tablet", label: "Tablet", icon: Tablet },
  { value: "mobile", label: "Mobile", icon: Smartphone },
];

export default function HeatmapsPage() {
  const [params, setParams] = useSearchParams();
  const device = (["desktop", "tablet", "mobile"].includes(params.get("device") ?? "") ? params.get("device") : "desktop") as DeviceType;
  const mode = (["clicks", "scroll", "movement"].includes(params.get("type") ?? "") ? params.get("type") : "clicks") as HeatmapMode;
  const [search, setSearch] = useState("");
  const set = (k: string, v: string) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      n.set(k, v);
      return n;
    });

  const pagesQ = useScopedQuery("heatmap-pages", (s) => heatmapApi.pages(s, device), [device]);
  const pages = useMemo(() => [...(pagesQ.data ?? [])].sort((a, b) => b.clicks - a.clicks || b.pageviews - a.pageviews), [pagesQ.data]);
  const path = params.get("path") ?? pages[0]?.path ?? null;
  const filteredPages = pages.filter((p) => p.path.toLowerCase().includes(search.toLowerCase()));
  const selected = pages.find((p) => p.path === path);

  const enabled = !!path;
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
      ? `${fmtInt(clicksQ.data?.total_clicks)} clicks`
      : mode === "scroll"
        ? `${fmtInt(scrollQ.data?.pageviews)} pageviews`
        : `${fmtInt(moveQ.data?.total_points)} movement samples`;
  const isEmpty =
    (mode === "clicks" && clicksQ.data && clicksQ.data.points.length === 0) ||
    (mode === "scroll" && scrollQ.data && (scrollQ.data.buckets ?? []).length === 0) ||
    (mode === "movement" && moveQ.data && moveQ.data.points.length === 0);

  return (
    <div>
      <PageHeader
        title="Heatmaps"
        description="Where visitors click, how far they scroll and where their cursor moves. Heatmaps use the date range; global filters don't apply."
        actions={
          <>
            <Tabs value={device} onValueChange={(v) => set("device", v)}>
              <TabsList aria-label="Device">
                {DEVICES.map((d) => (
                  <TabsTrigger key={d.value} value={d.value}>
                    <d.icon /> {d.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
            <Tabs value={mode} onValueChange={(v) => set("type", v)}>
              <TabsList aria-label="Heatmap type">
                <TabsTrigger value="clicks">
                  <MousePointerClick /> Clicks
                </TabsTrigger>
                <TabsTrigger value="scroll">
                  <Rows3 /> Scroll
                </TabsTrigger>
                <TabsTrigger value="movement">
                  <Move /> Movement
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[250px_minmax(0,1fr)_320px]">
        {/* Page list */}
        <Card className="flex max-h-[78vh] flex-col overflow-hidden">
          <CardHeader className="flex-col items-stretch gap-2">
            <CardTitle>Pages</CardTitle>
            <div className="relative">
              <Search className="absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-7" placeholder="Filter pages" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Filter pages" />
            </div>
          </CardHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
            {pagesQ.isPending ? (
              <LoadingRows rows={8} className="px-2" />
            ) : pagesQ.isError ? (
              <ErrorState error={pagesQ.error} onRetry={() => pagesQ.refetch()} compact />
            ) : filteredPages.length === 0 ? (
              <EmptyState compact title={pages.length ? "No matching pages" : "No heatmap data"} description={pages.length ? undefined : `No ${device} interactions recorded in this period.`} />
            ) : (
              <ul className="space-y-px" role="listbox" aria-label="Pages">
                {filteredPages.map((p) => (
                  <li key={p.path}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={p.path === path}
                      onClick={() => set("path", p.path)}
                      className={cn(
                        "w-full cursor-pointer rounded-md px-2 py-1.5 text-left hover:bg-muted",
                        p.path === path && "bg-accent text-accent-foreground",
                      )}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="min-w-0 flex-1 truncate font-mono text-xs" title={p.path}>
                          {p.path}
                        </span>
                        {p.has_snapshot && (
                          <Tip content="Snapshot available">
                            <Camera className="size-3 text-muted-foreground" />
                          </Tip>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground tabular">
                        {fmtCompact(p.clicks)} clicks · {fmtCompact(p.pageviews)} views
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        {/* Heatmap */}
        <Card className="min-w-0">
          <CardHeader className="items-center">
            <div className="min-w-0">
              <CardTitle className="truncate font-mono text-xs">{path ?? "Select a page"}</CardTitle>
              <CardDescription>{path ? stat : "Pick a page from the list"}</CardDescription>
            </div>
            {selected && (
              <Badge variant={selected.has_snapshot && snapshotQ.data ? "success" : "secondary"}>
                {snapshotQ.isPending ? "Loading snapshot" : snapshotQ.data ? "Live snapshot" : "No snapshot"}
              </Badge>
            )}
          </CardHeader>
          <CardContent>
            {!path ? (
              <EmptyState icon={<Flame />} title="No page selected" description="Heatmaps appear once pages receive clicks." />
            ) : loading ? (
              <Skeleton className="h-[60vh] w-full" />
            ) : err && !activeQ.data ? (
              <ErrorState error={err} onRetry={() => void Promise.all([activeQ.refetch(), snapshotQ.refetch()])} />
            ) : (
              <div className="max-h-[72vh] overflow-y-auto pr-1">
                {isEmpty && (
                  <div className="mb-2 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
                    No {mode === "clicks" ? "clicks" : mode === "scroll" ? "scroll data" : "movement data"} recorded for this page on {device} in this period.
                  </div>
                )}
                <HeatmapView
                  mode={mode}
                  snapshot={snapshotQ.data ?? null}
                  clicks={clicksQ.data}
                  scroll={scrollQ.data}
                  movement={moveQ.data}
                />
              </div>
            )}
          </CardContent>
        </Card>

        {/* Side panel */}
        <div className="space-y-4">
          <DataTable
            title="Top clicked elements"
            exportName="heatmap-top-elements"
            rows={clicksQ.data?.top_elements}
            loading={!!path && clicksQ.isPending}
            error={clicksQ.error}
            onRetry={() => clicksQ.refetch()}
            rowKey={(r, i) => `${r.selector}-${i}`}
            initialSort={{ key: "clicks", dir: "desc" }}
            pageSize={12}
            emptyTitle="No clicks"
            emptyDescription={path ? "No element clicks in this period." : "Select a page."}
            columns={[
              {
                key: "selector",
                header: "Element",
                cell: (r) => (
                  <div className="max-w-[170px]">
                    <div className="truncate font-mono text-[11px]" title={r.selector}>
                      {r.selector}
                    </div>
                    {r.text && <div className="truncate text-[11px] text-muted-foreground">“{r.text}”</div>}
                    {(r.rage_clicks > 0 || r.dead_clicks > 0) && (
                      <div className="mt-0.5 flex gap-1">
                        {r.rage_clicks > 0 && <Badge variant="destructive">{r.rage_clicks} rage</Badge>}
                        {r.dead_clicks > 0 && <Badge variant="warning">{r.dead_clicks} dead</Badge>}
                      </div>
                    )}
                  </div>
                ),
              },
              { key: "clicks", header: "Clicks", align: "right", bar: true, cell: (r) => fmtInt(r.clicks) },
              { key: "pct", header: "Share", align: "right", cell: (r) => fmtPct(r.pct) },
              { key: "rage_clicks", header: "Rage", align: "right", cell: (r) => fmtInt(r.rage_clicks), csvHeader: "rage_clicks" },
            ]}
          />
          {mode === "scroll" && scrollQ.data && (
            <Card>
              <CardHeader>
                <CardTitle>Scroll summary</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Pageviews</dt>
                    <dd className="font-medium tabular">{fmtInt(scrollQ.data.pageviews)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Average fold</dt>
                    <dd className="font-medium tabular">{scrollQ.data.avg_fold_px ? `${fmtInt(scrollQ.data.avg_fold_px)} px` : "—"}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Avg. document height</dt>
                    <dd className="font-medium tabular">{scrollQ.data.avg_doc_height ? `${fmtInt(scrollQ.data.avg_doc_height)} px` : "—"}</dd>
                  </div>
                  {[25, 50, 75, 100].map((d) => {
                    const b = scrollQ.data!.buckets.find((x) => x.depth_pct === d);
                    return (
                      <div key={d} className="flex justify-between">
                        <dt className="text-muted-foreground">Reached {d}%</dt>
                        <dd className="font-medium tabular">{fmtPct(b?.reached_pct)}</dd>
                      </div>
                    );
                  })}
                </dl>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
