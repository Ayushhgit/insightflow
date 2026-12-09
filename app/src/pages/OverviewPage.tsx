import { Link } from "react-router-dom";
import { analyticsApi } from "@/api/endpoints";
import type { MetricValue, OverviewResponse } from "@/api/types";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { useWorkspace } from "@/hooks/useWorkspace";
import { PageHeader } from "@/components/common/PageHeader";
import { KpiCard } from "@/components/common/KpiCard";
import { DataTable } from "@/components/common/DataTable";
import { BarList } from "@/components/common/BarList";
import { DeviceIcon } from "@/components/common/DeviceIcon";
import { EmptyState, ErrorState, LoadingChart, LoadingRows } from "@/components/common/StateViews";
import { TimeseriesChart } from "@/components/charts/TimeseriesChart";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { arr } from "@/lib/utils";
import { channelLabel, fmtCompact, fmtDuration, fmtInt, fmtNum, fmtPct, orUnknown, titleCase } from "@/lib/format";

type MetricKey = keyof OverviewResponse["metrics"];

const KPIS: { key: MetricKey; label: string; fmt: (v: number | null) => string; invert?: boolean }[] = [
  { key: "visitors", label: "Visitors", fmt: fmtInt },
  { key: "sessions", label: "Sessions", fmt: fmtInt },
  { key: "pageviews", label: "Pageviews", fmt: fmtInt },
  { key: "avg_engagement_s", label: "Avg. engagement", fmt: fmtDuration },
  { key: "pages_per_session", label: "Pages / session", fmt: (v) => fmtNum(v, 2) },
  { key: "bounce_rate", label: "Bounce rate", fmt: (v) => fmtPct(v), invert: true },
  { key: "returning_pct", label: "Returning visitors", fmt: (v) => fmtPct(v) },
  { key: "conversion_rate", label: "Conversion rate", fmt: (v) => fmtPct(v, 2) },
];

export default function OverviewPage() {
  const { href, addFilter } = useWorkspace();
  const q = useScopedQuery("overview", (s) => analyticsApi.overview(s, true));
  const d = q.data;

  return (
    <div>
      <PageHeader title="Overview" description="Traffic and engagement at a glance, compared with the previous period." />

      {q.isError && !d ? (
        <Card>
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {KPIS.map((k) => {
              const m: MetricValue | undefined = d?.metrics?.[k.key];
              const unconfigured = k.key === "conversion_rate" && d && (m?.value === null || m?.value === undefined);
              return unconfigured ? (
                <Card key={k.key} className="px-4 py-3">
                  <div className="text-xs font-medium text-muted-foreground">{k.label}</div>
                  <div className="mt-1.5 text-xs text-muted-foreground">
                    No conversion events configured.{" "}
                    <Link className="text-primary hover:underline" to={href("/settings", { tab: "project" })}>
                      Set up
                    </Link>
                  </div>
                </Card>
              ) : (
                <KpiCard
                  key={k.key}
                  label={k.label}
                  loading={q.isPending}
                  value={k.fmt(m?.value ?? null)}
                  change={m?.change_pct ?? null}
                  previous={k.fmt(m?.previous ?? null)}
                  invert={k.invert}
                />
              );
            })}
          </div>

          <Card className="mt-4">
            <CardHeader>
              <div>
                <CardTitle>Traffic over time</CardTitle>
                <CardDescription>{d?.interval === "hour" ? "Hourly" : "Daily"} buckets (UTC)</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              {q.isPending ? (
                <LoadingChart height={260} />
              ) : arr(d?.timeseries).length === 0 ? (
                <EmptyState title="No traffic recorded in this period" description="Once the tracker sends events they appear here." />
              ) : (
                <TimeseriesChart
                  data={arr(d?.timeseries) as unknown as Record<string, unknown>[]}
                  interval={d?.interval}
                  series={[
                    { key: "visitors", label: "Visitors" },
                    { key: "sessions", label: "Sessions" },
                    { key: "pageviews", label: "Pageviews" },
                  ]}
                />
              )}
            </CardContent>
          </Card>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <div>
                  <CardTitle>Traffic sources</CardTitle>
                  <CardDescription>Visitors by channel — click to filter</CardDescription>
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
                      secondary: `${fmtCompact(s.sessions)} sessions`,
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
                  <CardDescription>Visitors by device type — click to filter</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                {q.isPending ? (
                  <LoadingRows rows={3} />
                ) : arr(d?.devices).length === 0 ? (
                  <EmptyState compact title="No device data yet" />
                ) : (
                  <BarList
                    color="bg-chart-2/20"
                    items={arr(d?.devices).map((s) => ({
                      key: s.device_type ?? "unknown",
                      label: (
                        <span className="inline-flex items-center gap-2">
                          <DeviceIcon type={s.device_type} className="size-3.5 text-muted-foreground" />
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
            title="Top pages"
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
              { key: "path", header: "Page", cell: (r) => <span className="font-mono text-xs">{r.path}</span> },
              { key: "pageviews", header: "Pageviews", align: "right", bar: true, cell: (r) => fmtInt(r.pageviews) },
              { key: "visitors", header: "Visitors", align: "right", cell: (r) => fmtInt(r.visitors) },
            ]}
          />
        </>
      )}
    </div>
  );
}
