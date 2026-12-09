import { useState } from "react";
import { analyticsApi } from "@/api/endpoints";
import type { VitalKey, VitalSummary } from "@/api/types";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { PageHeader } from "@/components/common/PageHeader";
import { DataTable } from "@/components/common/DataTable";
import { DeviceIcon } from "@/components/common/DeviceIcon";
import { EmptyState, ErrorState, LoadingChart } from "@/components/common/StateViews";
import { TimeseriesChart } from "@/components/charts/TimeseriesChart";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DASH, fmtInt, fmtMs, fmtPct, fmtRelative, orUnknown, pctValue, titleCase } from "@/lib/format";
import { cn, isNum } from "@/lib/utils";

export const VITALS: Record<VitalKey, { name: string; full: string; good: number; poor: number; unit: "ms" | "" }> = {
  lcp: { name: "LCP", full: "Largest Contentful Paint", good: 2500, poor: 4000, unit: "ms" },
  inp: { name: "INP", full: "Interaction to Next Paint", good: 200, poor: 500, unit: "ms" },
  cls: { name: "CLS", full: "Cumulative Layout Shift", good: 0.1, poor: 0.25, unit: "" },
  fcp: { name: "FCP", full: "First Contentful Paint", good: 1800, poor: 3000, unit: "ms" },
  ttfb: { name: "TTFB", full: "Time to First Byte", good: 800, poor: 1800, unit: "ms" },
};
const ORDER: VitalKey[] = ["lcp", "inp", "cls", "fcp", "ttfb"];

export function fmtVital(k: VitalKey, v: number | null | undefined) {
  if (!isNum(v)) return DASH;
  return VITALS[k].unit === "ms" ? fmtMs(v) : v.toFixed(3);
}

export function rating(k: VitalKey, v: number | null | undefined): "good" | "needs" | "poor" | null {
  if (!isNum(v)) return null;
  const t = VITALS[k];
  return v <= t.good ? "good" : v <= t.poor ? "needs" : "poor";
}

const RATING_STYLE = {
  good: { text: "text-success", bg: "bg-success", label: "Good" },
  needs: { text: "text-warning", bg: "bg-warning", label: "Needs improvement" },
  poor: { text: "text-destructive", bg: "bg-destructive", label: "Poor" },
};

function VitalValue({ k, v }: { k: VitalKey; v: number | null | undefined }) {
  const r = rating(k, v);
  return <span className={cn("font-medium tabular", r && RATING_STYLE[r].text)}>{fmtVital(k, v)}</span>;
}

function VitalCard({ k, s, loading }: { k: VitalKey; s: VitalSummary | undefined; loading: boolean }) {
  const t = VITALS[k];
  const r = rating(k, s?.p75);
  const thr = t.unit === "ms" ? `≤ ${fmtMs(t.good)} good · > ${fmtMs(t.poor)} poor` : `≤ ${t.good} good · > ${t.poor} poor`;
  const good = pctValue(s?.good_pct);
  const needs = pctValue(s?.needs_pct);
  const poor = pctValue(s?.poor_pct);
  const hasDist = good + needs + poor > 0;
  return (
    <Card className="px-4 py-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-semibold" title={t.full}>
          {t.name}
        </span>
        <span className="truncate text-[10px] text-muted-foreground">{t.full}</span>
      </div>
      {loading ? (
        <Skeleton className="mt-2 h-7 w-20" />
      ) : (
        <div className="mt-1 flex items-baseline gap-2">
          <span className={cn("text-[22px] font-semibold tracking-tight tabular", r && RATING_STYLE[r].text)}>{fmtVital(k, s?.p75)}</span>
          <span className="text-[11px] text-muted-foreground">p75{r ? ` · ${RATING_STYLE[r].label}` : ""}</span>
        </div>
      )}
      <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${fmtPct(s?.good_pct)} good, ${fmtPct(s?.needs_pct)} needs improvement, ${fmtPct(s?.poor_pct)} poor`}>
        {hasDist && (
          <>
            <span className="bg-success" style={{ width: `${good}%` }} />
            <span className="bg-warning" style={{ width: `${needs}%` }} />
            <span className="bg-destructive" style={{ width: `${poor}%` }} />
          </>
        )}
      </div>
      <div className="mt-1.5 flex justify-between text-[10px] text-muted-foreground tabular">
        <span>
          <span className="text-success">{fmtPct(s?.good_pct, 0)}</span> · <span className="text-warning">{fmtPct(s?.needs_pct, 0)}</span> ·{" "}
          <span className="text-destructive">{fmtPct(s?.poor_pct, 0)}</span>
        </span>
        <span>{fmtInt(s?.samples)} samples</span>
      </div>
      <div className="mt-1 text-[10px] text-muted-foreground">{thr}</div>
    </Card>
  );
}

export default function PerformancePage() {
  const q = useScopedQuery("performance", analyticsApi.performance);
  const d = q.data;
  const [metric, setMetric] = useState<VitalKey>("lcp");
  const common = { loading: q.isPending };

  if (q.isError && !d) {
    return (
      <div>
        <PageHeader title="Performance" />
        <Card>
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="Performance" description="Core Web Vitals from real visitors (p75), JavaScript errors and failed resources." />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {ORDER.map((k) => (
          <VitalCard key={k} k={k} s={d?.vitals?.[k]} loading={q.isPending} />
        ))}
      </div>

      <Card className="mt-4">
        <CardHeader className="items-center">
          <div>
            <CardTitle>{VITALS[metric].full} over time</CardTitle>
            <CardDescription>p75 per bucket; dashed thresholds are the standard good / poor boundaries</CardDescription>
          </div>
          <Tabs value={metric} onValueChange={(v) => setMetric(v as VitalKey)}>
            <TabsList>
              {ORDER.map((k) => (
                <TabsTrigger key={k} value={k}>
                  {VITALS[k].name}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </CardHeader>
        <CardContent>
          {q.isPending ? (
            <LoadingChart />
          ) : (d?.timeseries ?? []).length === 0 ? (
            <EmptyState title="No web-vitals samples in this period" description="Performance capture may be disabled in project settings." />
          ) : (
            <TimeseriesChart
              variant="line"
              toggle={false}
              data={(d?.timeseries ?? []) as unknown as Record<string, unknown>[]}
              yFormat={(v) => fmtVital(metric, v)}
              series={[{ key: metric, label: VITALS[metric].name, format: (v) => fmtVital(metric, v) }]}
            />
          )}
          <div className="mt-2 flex gap-4 text-[11px] text-muted-foreground">
            <span>
              <span className="text-success">Good</span> ≤ {fmtVital(metric, VITALS[metric].good)}
            </span>
            <span>
              <span className="text-destructive">Poor</span> &gt; {fmtVital(metric, VITALS[metric].poor)}
            </span>
          </div>
        </CardContent>
      </Card>

      <DataTable
        className="mt-4"
        title="Vitals by page"
        exportName="vitals-by-page"
        rows={d?.by_page}
        {...common}
        rowKey={(r) => r.path}
        initialSort={{ key: "samples", dir: "desc" }}
        pageSize={15}
        columns={[
          { key: "path", header: "Page", cell: (r) => <span className="font-mono text-xs">{r.path}</span> },
          ...ORDER.map((k) => ({
            key: k,
            header: VITALS[k].name,
            align: "right" as const,
            value: (r: { [key: string]: unknown }) => (r[k] as number | null | undefined) ?? null,
            cell: (r: { [key: string]: unknown }) => <VitalValue k={k} v={r[k] as number | null | undefined} />,
          })),
          { key: "samples", header: "Samples", align: "right", cell: (r) => fmtInt(r.samples) },
        ]}
      />

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <DataTable
          title="By device"
          exportName="vitals-by-device"
          rows={d?.by_device}
          {...common}
          rowKey={(r, i) => `${r.device_type}-${i}`}
          initialSort={{ key: "samples", dir: "desc" }}
          columns={[
            {
              key: "device_type",
              header: "Device",
              cell: (r) => (
                <span className="inline-flex items-center gap-1.5">
                  <DeviceIcon type={r.device_type} className="size-3.5 text-muted-foreground" />
                  {titleCase(orUnknown(r.device_type))}
                </span>
              ),
            },
            { key: "lcp", header: "LCP", align: "right", cell: (r) => <VitalValue k="lcp" v={r.lcp} /> },
            { key: "inp", header: "INP", align: "right", cell: (r) => <VitalValue k="inp" v={r.inp} /> },
            { key: "cls", header: "CLS", align: "right", cell: (r) => <VitalValue k="cls" v={r.cls} /> },
            { key: "samples", header: "Samples", align: "right", cell: (r) => fmtInt(r.samples) },
          ]}
        />
        <DataTable
          title="By browser"
          exportName="vitals-by-browser"
          rows={d?.by_browser}
          {...common}
          rowKey={(r, i) => `${r.browser}-${i}`}
          initialSort={{ key: "samples", dir: "desc" }}
          columns={[
            { key: "browser", header: "Browser", cell: (r) => orUnknown(r.browser) },
            { key: "lcp", header: "LCP", align: "right", cell: (r) => <VitalValue k="lcp" v={r.lcp} /> },
            { key: "inp", header: "INP", align: "right", cell: (r) => <VitalValue k="inp" v={r.inp} /> },
            { key: "cls", header: "CLS", align: "right", cell: (r) => <VitalValue k="cls" v={r.cls} /> },
            { key: "samples", header: "Samples", align: "right", cell: (r) => fmtInt(r.samples) },
          ]}
        />
      </div>

      <DataTable
        className="mt-4"
        title="JavaScript errors"
        exportName="js-errors"
        rows={d?.errors}
        {...common}
        rowKey={(r, i) => `${r.message}-${i}`}
        initialSort={{ key: "count", dir: "desc" }}
        pageSize={15}
        emptyTitle="No JavaScript errors"
        emptyDescription="No uncaught exceptions were reported in this period."
        columns={[
          {
            key: "message",
            header: "Message",
            value: (r) => (r.source ? `${r.message} (${r.source})` : r.message),
            cell: (r) => (
              <div className="max-w-[560px]">
                <div className="line-clamp-2 font-mono text-[11px] text-destructive">{r.message}</div>
                {r.source && <div className="truncate font-mono text-[10px] text-muted-foreground">{r.source}</div>}
              </div>
            ),
          },
          { key: "count", header: "Occurrences", align: "right", bar: true, cell: (r) => fmtInt(r.count) },
          { key: "sessions", header: "Sessions", align: "right", cell: (r) => fmtInt(r.sessions) },
          { key: "last_seen", header: "Last seen", align: "right", value: (r) => String(r.last_seen ?? ""), cell: (r) => fmtRelative(r.last_seen) },
        ]}
      />

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <DataTable
          title="Failed resources"
          exportName="failed-resources"
          rows={d?.failed_resources}
          {...common}
          rowKey={(r, i) => `${r.url}-${i}`}
          initialSort={{ key: "count", dir: "desc" }}
          emptyTitle="No failed resources"
          columns={[
            { key: "url", header: "URL", cell: (r) => <span className="line-clamp-1 max-w-[340px] break-all font-mono text-[11px]" title={r.url}>{r.url}</span> },
            { key: "resource_type", header: "Type", cell: (r) => orUnknown(r.resource_type) },
            { key: "count", header: "Count", align: "right", bar: true, cell: (r) => fmtInt(r.count) },
          ]}
        />
        <DataTable
          title="Page load timing"
          exportName="page-load"
          rows={d?.page_load}
          {...common}
          rowKey={(r) => r.path}
          initialSort={{ key: "samples", dir: "desc" }}
          columns={[
            { key: "path", header: "Page", cell: (r) => <span className="font-mono text-xs">{r.path}</span> },
            { key: "avg_load_ms", header: "Load", align: "right", cell: (r) => fmtMs(r.avg_load_ms) },
            { key: "avg_dom_ready_ms", header: "DOM ready", align: "right", cell: (r) => fmtMs(r.avg_dom_ready_ms) },
            { key: "avg_ttfb_ms", header: "TTFB", align: "right", cell: (r) => <VitalValue k="ttfb" v={r.avg_ttfb_ms} /> },
            { key: "samples", header: "Samples", align: "right", cell: (r) => fmtInt(r.samples) },
          ]}
        />
      </div>
    </div>
  );
}
