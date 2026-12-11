import { useState } from "react";
import { Link } from "react-router-dom";
import { analyticsApi } from "@/api/endpoints";
import type { OverviewResponse } from "@/api/types";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { useWorkspace } from "@/hooks/useWorkspace";
import { PageHeader } from "@/components/common/PageHeader";
import { Kpi, KpiStrip, type KpiItem } from "@/components/common/KpiCard";
import { DataTable } from "@/components/common/DataTable";
import { BarList } from "@/components/common/BarList";
import { DeviceIcon } from "@/components/common/DeviceIcon";
import { EmptyState, ErrorState, LoadingChart, LoadingRows } from "@/components/common/StateViews";
import { TimeseriesChart, type Series } from "@/components/charts/TimeseriesChart";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { arr } from "@/lib/utils";
import { rangeLabel } from "@/lib/dates";
import { channelLabel, fmtDuration, fmtInt, fmtNum, fmtPct, orUnknown, plural, titleCase } from "@/lib/format";

type Metrics = OverviewResponse["metrics"];
type ChartMetric = "visitors" | "sessions" | "pageviews";

const CHART_METRICS: { key: ChartMetric; label: string }[] = [
  { key: "visitors", label: "Visitors" },
  { key: "sessions", label: "Sessions" },
  { key: "pageviews", label: "Pageviews" },
];

function item(m: Metrics, key: keyof Metrics, label: string, fmt: (v: number | null) => string, extra: Partial<KpiItem> = {}): KpiItem {
  const v = m[key];
  return { key, label, value: fmt(v?.value ?? null), change: v?.change_pct ?? null, previousRaw: v?.previous ?? null, previous: fmt(v?.previous ?? null), ...extra };
}

const SOURCE_PHRASE: Record<string, string> = {
  direct: "Most came directly, by typing the address or from a bookmark",
  organic_search: "Most came from search engines",
  social: "Most came from social media",
  referral: "Most came from links on other sites",
  paid: "Most came from ads",
  email: "Most came from email",
};

function periodPhrase(label: string) {
  if (label === "Today") return "today";
  if (label.startsWith("Last")) return `in the ${label.toLowerCase()}`;
  return `between ${label.replace(" – ", " and ")}`;
}

/** The page's lead: what happened, in one or two plain sentences built from the same numbers as the tiles. */
function Digest({ d, site, period }: { d: OverviewResponse; site: string; period: string }) {
  const visitors = d.metrics.visitors?.value ?? 0;
  const pageviews = d.metrics.pageviews?.value ?? 0;
  const change = d.metrics.visitors?.change_pct;
  const topSource = arr(d.sources)[0];
  const topPage = [...arr(d.top_pages)].sort((a, b) => b.pageviews - a.pageviews)[0];
  const n = (v: number) => <strong className="font-semibold tabular">{fmtInt(v)}</strong>;

  if (!visitors) {
    return (
      <p className="max-w-[60ch] text-[19px] leading-[1.45] text-muted-foreground">
        Nobody visited {site} {period}. Check that the tracking snippet is installed, or pick a longer date range.
      </p>
    );
  }
  return (
    <p className="max-w-[62ch] text-[19px] leading-[1.45] text-foreground/90">
      {n(visitors)} {visitors === 1 ? "person" : "people"} visited {site} {period} and viewed {n(pageviews)} {pageviews === 1 ? "page" : "pages"}
      {typeof change === "number" && Math.abs(change) >= 0.05 ? (
        <>
          , {Math.abs(change).toFixed(Math.abs(change) >= 100 ? 0 : 1)}% {change > 0 ? "more" : "fewer"} visitors than the period before.
        </>
      ) : (
        "."
      )}{" "}
      {topSource && <>{SOURCE_PHRASE[topSource.channel] ?? `Most came from ${channelLabel(topSource.channel)}`}</>}
      {topSource && topPage ? <>, and </> : null}
      {topPage && (
        <>
          {topSource ? "the" : "The"} most viewed page was{" "}
          {topPage.path === "/" ? "the home page" : <span className="font-semibold">{topPage.path}</span>}
        </>
      )}
      {(topSource || topPage) && "."}
    </p>
  );
}

export default function OverviewPage() {
  const { href, addFilter, project, preset, from, to } = useWorkspace();
  const q = useScopedQuery("overview", (s) => analyticsApi.overview(s, true));
  const d = q.data;
  const [metric, setMetric] = useState<ChartMetric>("visitors");
  const period = rangeLabel(preset, from, to);

  const chartData = arr(d?.timeseries).map((row, i) => ({
    ...row,
    previous: d?.previous_timeseries?.[i]?.[metric] ?? null,
  }));
  const hasPrevious = arr(d?.previous_timeseries).some((r) => (r[metric] ?? 0) > 0);
  const selectedLabel = CHART_METRICS.find((m) => m.key === metric)!.label;
  const series: Series[] = [
    { key: metric, label: selectedLabel },
    ...(hasPrevious ? [{ key: "previous", label: "Previous period", dashed: true }] : []),
  ];

  const conversionUnset = d && (d.metrics.conversion_rate?.value === null || d.metrics.conversion_rate?.value === undefined);
  const secondary: KpiItem[] = d
    ? [
        item(d.metrics, "avg_engagement_s", "Avg. time engaged", fmtDuration, { hint: "Time the page was visible and in use, per visit" }),
        item(d.metrics, "pages_per_session", "Pages per visit", (v) => fmtNum(v, 1)),
        item(d.metrics, "bounce_rate", "Bounce rate", (v) => fmtPct(v), { invert: true, hint: "Visits that saw one page and left" }),
        item(d.metrics, "returning_pct", "Returning visitors", (v) => fmtPct(v)),
        conversionUnset
          ? {
              key: "conversion_rate",
              label: "Conversion rate",
              value: null,
              note: (
                <Link className="text-primary hover:underline" to={href("/settings", { tab: "project" })}>
                  Choose a conversion event
                </Link>
              ),
            }
          : item(d.metrics, "conversion_rate", "Conversion rate", (v) => fmtPct(v, 1)),
      ]
    : ["Avg. time engaged", "Pages per visit", "Bounce rate", "Returning visitors", "Conversion rate"].map((label) => ({ key: label, label, value: null }));

  return (
    <div>
      <PageHeader title="Overview" />

      {q.isError && !d ? (
        <Card>
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        </Card>
      ) : (
        <>
          <div className="-mt-2 mb-7">
            {d ? (
              <Digest d={d} site={project?.name ?? "your site"} period={periodPhrase(period)} />
            ) : (
              <div className="space-y-2">
                <Skeleton className="h-6 w-[min(560px,90%)]" />
                <Skeleton className="h-6 w-[min(380px,70%)]" />
              </div>
            )}
          </div>

          <Card className="overflow-hidden">
            <div className="grid grid-cols-3 border-b" role="group" aria-label="Metric shown in the chart">
              {CHART_METRICS.map((m, i) => (
                <div key={m.key} className={i < CHART_METRICS.length - 1 ? "border-r" : undefined}>
                  <Kpi
                    loading={q.isPending}
                    selected={metric === m.key}
                    onSelect={() => setMetric(m.key)}
                    item={d ? item(d.metrics, m.key, m.label, fmtInt) : { key: m.key, label: m.label, value: null }}
                  />
                </div>
              ))}
            </div>
            <div className="px-3 pb-4 pt-5 sm:px-5">
              {q.isPending ? (
                <LoadingChart height={280} />
              ) : chartData.length === 0 ? (
                <EmptyState title="No traffic recorded in this period" description="Once the tracking snippet sends events, they appear here within a minute." />
              ) : (
                <>
                  <TimeseriesChart data={chartData} interval={d?.interval} series={series} toggle={false} height={280} />
                  <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 pl-10 text-[12.5px] text-muted-foreground">
                    <span className="inline-flex items-center gap-2">
                      <span className="h-0.5 w-4 rounded bg-chart-1" aria-hidden />
                      {selectedLabel}, {period.toLowerCase()}
                    </span>
                    {hasPrevious && (
                      <span className="inline-flex items-center gap-2">
                        <span className="w-4 border-t-[1.5px] border-dashed border-[var(--chart-prev)]" aria-hidden />
                        Previous period
                      </span>
                    )}
                    <span className="ml-auto">{d?.interval === "hour" ? "Hourly" : "Daily"}, UTC</span>
                  </div>
                </>
              )}
            </div>
          </Card>

          <KpiStrip className="mt-4" items={secondary} loading={q.isPending} size="sm" />

          <div className="mt-10 grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Where visitors come from</CardTitle>
                  <CardDescription>Select a source to filter every report</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                {q.isPending ? (
                  <LoadingRows rows={5} />
                ) : arr(d?.sources).length === 0 ? (
                  <EmptyState compact title="No sources yet" />
                ) : (
                  <BarList
                    items={arr(d?.sources).map((s) => ({
                      key: s.channel,
                      label: channelLabel(s.channel),
                      value: s.visitors,
                      secondary: plural(s.sessions, "session"),
                      onClick: () => addFilter({ key: "channel", op: "eq", value: s.channel }),
                    }))}
                  />
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Devices</CardTitle>
                  <CardDescription>Visitors by device type</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                {q.isPending ? (
                  <LoadingRows rows={3} />
                ) : arr(d?.devices).length === 0 ? (
                  <EmptyState compact title="No device data yet" />
                ) : (
                  <BarList
                    color="bg-chart-2"
                    items={arr(d?.devices).map((s) => ({
                      key: s.device_type ?? "unknown",
                      label: (
                        <span className="inline-flex items-center gap-2">
                          <DeviceIcon type={s.device_type} className="size-4 text-muted-foreground" />
                          {titleCase(orUnknown(s.device_type))}
                        </span>
                      ),
                      value: s.visitors,
                      onClick: s.device_type ? () => addFilter({ key: "device_type", op: "eq", value: s.device_type }) : undefined,
                    }))}
                  />
                )}
              </CardContent>
            </Card>
          </div>

          <DataTable
            className="mt-4"
            title="Most viewed pages"
            description="Select a page to filter every report"
            exportName="top-pages"
            rows={d?.top_pages}
            loading={q.isPending}
            error={q.error}
            onRetry={() => q.refetch()}
            rowKey={(r) => r.path}
            initialSort={{ key: "pageviews", dir: "desc" }}
            onRowClick={(r) => addFilter({ key: "path", op: "eq", value: r.path })}
            rowLabel={(r) => `Filter by page ${r.path}`}
            columns={[
              { key: "path", header: "Page", cell: (r) => <span className="font-medium">{r.path}</span> },
              { key: "pageviews", header: "Pageviews", align: "right", bar: true, cell: (r) => fmtInt(r.pageviews) },
              { key: "visitors", header: "Visitors", align: "right", cell: (r) => fmtInt(r.visitors) },
            ]}
          />
        </>
      )}
    </div>
  );
}
