import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { analyticsApi } from "@/api/endpoints";
import type { PerformanceResponse, VitalKey, VitalSummary } from "@/api/types";
import { AppHealthReport } from "@/features/performance/AppHealthReport";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { useTerms } from "@/hooks/useTerms";
import { PageHeader } from "@/components/common/PageHeader";
import { DataTable } from "@/components/common/DataTable";
import { DeviceIcon } from "@/components/common/DeviceIcon";
import { EmptyState, ErrorState, LoadingChart } from "@/components/common/StateViews";
import { TimeseriesChart } from "@/components/charts/TimeseriesChart";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DASH, fmtInt, fmtMs, fmtPct, fmtRelative, orUnknown, pctValue, titleCase } from "@/lib/format";
import type { Terms } from "@/lib/terms";
import { cn, isNum } from "@/lib/utils";

export const VITALS: Record<VitalKey, { name: string; plain: string; explain: string; good: number; poor: number; unit: "ms" | "" }> = {
  lcp: { name: "LCP", plain: "Loading speed", explain: "How long until the main content of the page shows", good: 2500, poor: 4000, unit: "ms" },
  inp: { name: "INP", plain: "Responsiveness", explain: "Delay between a click or tap and the page reacting", good: 200, poor: 500, unit: "ms" },
  cls: {
    name: "CLS",
    plain: "Visual stability",
    explain: "How much the layout jumps around while it loads (score, lower is better)",
    good: 0.1,
    poor: 0.25,
    unit: "",
  },
  fcp: { name: "FCP", plain: "First paint", explain: "How long until anything at all appears", good: 1800, poor: 3000, unit: "ms" },
  ttfb: { name: "TTFB", plain: "Server response", explain: "How long your server takes to start replying", good: 800, poor: 1800, unit: "ms" },
};
const ORDER: VitalKey[] = ["lcp", "inp", "cls", "fcp", "ttfb"];

export function fmtVital(k: VitalKey, v: number | null | undefined) {
  if (!isNum(v)) return DASH;
  return VITALS[k].unit === "ms" ? fmtMs(v) : v.toFixed(2);
}

export function rating(k: VitalKey, v: number | null | undefined): "good" | "needs" | "poor" | null {
  if (!isNum(v)) return null;
  const t = VITALS[k];
  return v <= t.good ? "good" : v <= t.poor ? "needs" : "poor";
}

const RATING_STYLE = {
  good: { text: "text-success", pill: "bg-success/12 text-success", label: "Good" },
  needs: {
    text: "text-[color-mix(in_oklch,var(--warning)_80%,var(--foreground))]",
    pill: "bg-warning/15 text-[color-mix(in_oklch,var(--warning)_70%,var(--foreground))]",
    label: "Needs work",
  },
  poor: { text: "text-destructive", pill: "bg-destructive/10 text-destructive", label: "Poor" },
};

function VitalValue({ k, v }: { k: VitalKey; v: number | null | undefined }) {
  const r = rating(k, v);
  return (
    <span className={cn("font-medium", r && RATING_STYLE[r].text)} title={r ? RATING_STYLE[r].label : undefined}>
      {fmtVital(k, v)}
    </span>
  );
}

/** Compact axis label: the chart axis is narrow. */
function axisVital(k: VitalKey, v: number) {
  if (VITALS[k].unit !== "ms") return v.toFixed(2);
  return v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${Math.round(v)}ms`;
}

function thresholds(k: VitalKey) {
  const t = VITALS[k];
  return `Good up to ${fmtVital(k, t.good)}, poor above ${fmtVital(k, t.poor)}`;
}

/** One vital as a report row: what it means, the verdict, and how visits split across good / needs work / poor. */
function VitalRow({ k, s, loading }: { k: VitalKey; s: VitalSummary | undefined; loading: boolean }) {
  const t = VITALS[k];
  const r = rating(k, s?.p75);
  const good = pctValue(s?.good_pct);
  const needs = pctValue(s?.needs_pct);
  const poor = pctValue(s?.poor_pct);
  const hasDist = good + needs + poor > 0;
  return (
    <li className="grid gap-x-6 gap-y-2 px-5 py-4 md:grid-cols-[minmax(0,1.3fr)_minmax(140px,auto)_minmax(0,1fr)] md:items-center">
      <div className="min-w-0">
        <div className="text-[14.5px] font-semibold">
          {t.plain} <span className="ml-1 text-[12px] font-normal text-muted-foreground">{t.name}</span>
        </div>
        <div className="text-[13px] text-muted-foreground">{t.explain}</div>
      </div>
      <div className="flex items-center gap-2.5">
        {loading ? (
          <Skeleton className="h-7 w-20" />
        ) : (
          <>
            <span className={cn("text-[22px] font-semibold", r ? RATING_STYLE[r].text : "text-muted-foreground")}>{fmtVital(k, s?.p75)}</span>
            {r && <span className={cn("rounded-full px-2 py-0.5 text-[12px] font-medium", RATING_STYLE[r].pill)}>{RATING_STYLE[r].label}</span>}
          </>
        )}
      </div>
      <div className="min-w-0">
        <div
          className="flex h-2 overflow-hidden rounded-full bg-muted"
          role="img"
          aria-label={`${fmtPct(s?.good_pct, 0)} good, ${fmtPct(s?.needs_pct, 0)} needs work, ${fmtPct(s?.poor_pct, 0)} poor`}
        >
          {hasDist && (
            <>
              <span className="bg-success" style={{ width: `${good}%` }} />
              <span className="bg-warning" style={{ width: `${needs}%` }} />
              <span className="bg-destructive" style={{ width: `${poor}%` }} />
            </>
          )}
        </div>
        <div className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-[12px] text-muted-foreground">
          <span>{hasDist ? `${fmtPct(s?.good_pct, 0)} of visits good` : "No samples yet"}</span>
          <span>{thresholds(k)}</span>
        </div>
      </div>
    </li>
  );
}

/** Core Web Vitals: the verdict, the trend, and where the numbers come from. */
function WebVitals({
  d,
  loading,
  metric,
  setMetric,
  t,
}: {
  d: PerformanceResponse | undefined;
  loading: boolean;
  metric: VitalKey;
  setMetric: (k: VitalKey) => void;
  t: Terms;
}) {
  const common = { loading };
  const seriesDays = (d?.timeseries ?? []).filter((r) => isNum(r[metric])).length;
  return (
    <>
      <Card>
        <CardHeader>
          <div>
            <CardTitle>{t.Page} experience</CardTitle>
            <CardDescription>
              Google's Core Web Vitals, measured on your {t.visitors}' devices. Each number is what 3 out of 4 {t.visits} got or better.
            </CardDescription>
          </div>
        </CardHeader>
        <ul className="divide-y border-t">
          {ORDER.map((k) => (
            <VitalRow key={k} k={k} s={d?.vitals?.[k]} loading={loading} />
          ))}
        </ul>
      </Card>

      <Card className="mt-4 min-w-0">
        <CardHeader className="flex-wrap items-center">
          <div>
            <CardTitle>{VITALS[metric].plain} over time</CardTitle>
            <CardDescription>{thresholds(metric)}</CardDescription>
          </div>
          <Tabs value={metric} onValueChange={(v) => setMetric(v as VitalKey)}>
            <TabsList>
              {ORDER.map((k) => (
                <TabsTrigger key={k} value={k} title={VITALS[k].name}>
                  {VITALS[k].plain}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </CardHeader>
        <CardContent>
          {loading ? (
            <LoadingChart />
          ) : seriesDays === 0 ? (
            <EmptyState title="No measurements of this kind in this period" description="Performance tracking may be turned off in the settings." />
          ) : seriesDays < 2 ? (
            <EmptyState
              icon={<CalendarDays />}
              title="A trend needs at least two days of measurements"
              description={`So far there is one day, at ${fmtVital(metric, d?.vitals?.[metric]?.p75)}.`}
            />
          ) : (
            <TimeseriesChart
              variant="line"
              toggle={false}
              data={(d?.timeseries ?? []) as unknown as Record<string, unknown>[]}
              yFormat={(v) => axisVital(metric, v)}
              series={[{ key: metric, label: VITALS[metric].plain, format: (v) => fmtVital(metric, v) }]}
            />
          )}
        </CardContent>
      </Card>

      <DataTable
        className="mt-4"
        title={`By ${t.page}`}
        description="Colour shows the verdict: green good, amber needs work, red poor"
        exportName="vitals-by-page"
        rows={d?.by_page}
        {...common}
        rowKey={(r) => r.path}
        initialSort={{ key: "samples", dir: "desc" }}
        pageSize={15}
        columns={[
          { key: "path", header: t.Page, cell: (r) => <span className="font-medium">{t.pageName(r.path)}</span> },
          ...ORDER.map((k) => ({
            key: k,
            header: VITALS[k].plain,
            csvHeader: VITALS[k].name,
            align: "right" as const,
            value: (r: { [key: string]: unknown }) => (r[k] as number | null | undefined) ?? null,
            cell: (r: { [key: string]: unknown }) => <VitalValue k={k} v={r[k] as number | null | undefined} />,
          })),
          { key: "samples", header: t.Visits, align: "right", cell: (r) => fmtInt(r.samples) },
        ]}
      />

      <div className="mt-4 grid items-start gap-4 2xl:grid-cols-2 [&>*]:min-w-0">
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
                  <DeviceIcon type={r.device_type} className="size-4 text-muted-foreground" />
                  {titleCase(orUnknown(r.device_type))}
                </span>
              ),
            },
            { key: "lcp", header: "Loading", csvHeader: "LCP", align: "right", cell: (r) => <VitalValue k="lcp" v={r.lcp} /> },
            { key: "inp", header: "Responsiveness", csvHeader: "INP", align: "right", cell: (r) => <VitalValue k="inp" v={r.inp} /> },
            { key: "cls", header: "Stability", csvHeader: "CLS", align: "right", cell: (r) => <VitalValue k="cls" v={r.cls} /> },
            { key: "samples", header: t.Visits, align: "right", cell: (r) => fmtInt(r.samples) },
          ]}
        />
        <DataTable
          title={t.kind === "app" ? "By app version" : "By browser"}
          exportName="vitals-by-browser"
          rows={d?.by_browser}
          {...common}
          rowKey={(r, i) => `${r.browser}-${i}`}
          initialSort={{ key: "samples", dir: "desc" }}
          columns={[
            { key: "browser", header: t.kind === "app" ? "Version" : "Browser", cell: (r) => orUnknown(r.browser) },
            { key: "lcp", header: "Loading", csvHeader: "LCP", align: "right", cell: (r) => <VitalValue k="lcp" v={r.lcp} /> },
            { key: "inp", header: "Responsiveness", csvHeader: "INP", align: "right", cell: (r) => <VitalValue k="inp" v={r.inp} /> },
            { key: "cls", header: "Stability", csvHeader: "CLS", align: "right", cell: (r) => <VitalValue k="cls" v={r.cls} /> },
            { key: "samples", header: t.Visits, align: "right", cell: (r) => fmtInt(r.samples) },
          ]}
        />
      </div>
    </>
  );
}

export default function PerformancePage() {
  const q = useScopedQuery("performance", analyticsApi.performance);
  const t = useTerms();
  const isApp = t.kind === "app";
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

  // Apps built with web technology (Electron, Capacitor...) measure Web Vitals too.
  const hasVitals = !isApp || ORDER.some((k) => (d?.vitals?.[k]?.samples ?? 0) > 0);

  return (
    <div>
      <PageHeader
        title="Performance"
        description={
          isApp
            ? "How reliably and quickly your app runs on people's devices, plus the errors they ran into."
            : "How fast and stable your pages feel to real visitors, plus the errors they ran into."
        }
      />
      {(isApp || d?.app) && (
        <div className={hasVitals ? "mb-8" : undefined}>
          <AppHealthReport d={d?.app} loading={q.isPending} />
        </div>
      )}
      {hasVitals && <WebVitals d={d} loading={q.isPending} metric={metric} setMetric={setMetric} t={t} />}

      <DataTable
        className="mt-4"
        title={isApp ? "Errors" : "JavaScript errors"}
        exportName="errors"
        rows={d?.errors}
        {...common}
        rowKey={(r, i) => `${r.message}-${i}`}
        initialSort={{ key: "count", dir: "desc" }}
        pageSize={15}
        emptyTitle={isApp ? "No errors" : "No JavaScript errors"}
        description={isApp ? "What went wrong in the app, and which of it ended it" : "Scripts that crashed in visitors' browsers"}
        emptyDescription={isApp ? "Nothing went wrong in this period." : "No script crashed in visitors' browsers in this period."}
        columns={[
          {
            key: "message",
            header: "Message",
            value: (r) => (r.source ? `${r.message} (${r.source})` : r.message),
            cell: (r) => (
              <div className="max-w-[560px]">
                <div className="line-clamp-2 font-mono text-[12.5px]">
                  {r.crashes > 0 && (
                    <span className="mr-1.5 rounded-full bg-destructive/10 px-2 py-0.5 font-sans text-[12px] font-medium text-destructive">
                      Crash
                    </span>
                  )}
                  {r.message}
                </div>
                {r.source && <div className="truncate text-[12px] text-muted-foreground">{r.source}</div>}
              </div>
            ),
          },
          { key: "count", header: "Times", align: "right", bar: true, cell: (r) => fmtInt(r.count) },
          { key: "sessions", header: `${t.Visits} affected`, align: "right", cell: (r) => fmtInt(r.sessions) },
          { key: "last_seen", header: "Last seen", align: "right", value: (r) => String(r.last_seen ?? ""), cell: (r) => fmtRelative(r.last_seen) },
        ]}
      />

      {hasVitals && (
        <div className="mt-4 grid items-start gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          <DataTable
            title="Files that failed to load"
            description="Images, scripts and styles that returned an error"
            exportName="failed-resources"
            rows={d?.failed_resources}
            {...common}
            rowKey={(r, i) => `${r.url}-${i}`}
            initialSort={{ key: "count", dir: "desc" }}
            emptyTitle="Every file loaded"
            columns={[
              {
                key: "url",
                header: "File",
                cell: (r) => (
                  <span className="line-clamp-1 max-w-[340px] break-all text-[13px]" title={r.url}>
                    {r.url}
                  </span>
                ),
              },
              { key: "resource_type", header: "Type", cell: (r) => titleCase(orUnknown(r.resource_type)) },
              { key: "count", header: "Failures", align: "right", bar: true, cell: (r) => fmtInt(r.count) },
            ]}
          />
          <DataTable
            title="Load times"
            description={`Average time until each ${t.page} finished loading`}
            exportName="page-load"
            rows={d?.page_load}
            {...common}
            rowKey={(r) => r.path}
            initialSort={{ key: "samples", dir: "desc" }}
            columns={[
              { key: "path", header: t.Page, cell: (r) => <span className="font-medium">{t.pageName(r.path)}</span> },
              { key: "avg_load_ms", header: "Fully loaded", align: "right", cell: (r) => fmtMs(r.avg_load_ms) },
              { key: "avg_dom_ready_ms", header: "Usable", align: "right", cell: (r) => fmtMs(r.avg_dom_ready_ms) },
              { key: "avg_ttfb_ms", header: "Server response", align: "right", cell: (r) => <VitalValue k="ttfb" v={r.avg_ttfb_ms} /> },
              { key: "samples", header: t.Visits, align: "right", cell: (r) => fmtInt(r.samples) },
            ]}
          />
        </div>
      )}
    </div>
  );
}
