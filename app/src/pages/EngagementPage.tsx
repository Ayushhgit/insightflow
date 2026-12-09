import { Link } from "react-router-dom";
import { AlertTriangle, ArrowRight, MousePointer2, MousePointerClick, Undo2 } from "lucide-react";
import { analyticsApi } from "@/api/endpoints";
import type { ElementRow } from "@/api/types";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { useWorkspace } from "@/hooks/useWorkspace";
import { PageHeader } from "@/components/common/PageHeader";
import { KpiCard } from "@/components/common/KpiCard";
import { DataTable, type Column } from "@/components/common/DataTable";
import { EmptyState, ErrorState, LoadingChart } from "@/components/common/StateViews";
import { TimeseriesChart } from "@/components/charts/TimeseriesChart";
import { SimpleBarChart } from "@/components/charts/SimpleBarChart";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { fmtDuration, fmtInt, fmtNum, fmtPct } from "@/lib/format";
import { arr, cn } from "@/lib/utils";

const elementColumns: Column<ElementRow>[] = [
  {
    key: "selector",
    header: "Element",
    cell: (r) => (
      <div className="min-w-0 max-w-[340px]">
        <div className="truncate font-mono text-xs" title={r.selector}>
          {r.selector}
        </div>
        {r.text && <div className="truncate text-[11px] text-muted-foreground">“{r.text}”</div>}
      </div>
    ),
  },
  { key: "path", header: "Page", cell: (r) => <span className="font-mono text-xs">{r.path}</span> },
  { key: "count", header: "Count", align: "right", bar: true, cell: (r) => fmtInt(r.count) },
];

export default function EngagementPage() {
  const { href } = useWorkspace();
  const q = useScopedQuery("engagement", analyticsApi.engagement);
  const d = q.data;
  const f = d?.frustration;
  const share = (n: number | undefined, total: number | undefined) =>
    n !== undefined && total ? fmtPct((n / total) * 100) : "—";

  if (q.isError && !d) {
    return (
      <div>
        <PageHeader title="Engagement" />
        <Card>
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        </Card>
      </div>
    );
  }

  const frustration = [
    { label: "Rage clicks", value: f?.rage_clicks, icon: MousePointerClick, to: href("/sessions", { has_rage: "true" }), tone: "text-destructive" },
    { label: "Dead clicks", value: f?.dead_clicks, icon: MousePointer2, to: href("/sessions", { has_dead: "true" }), tone: "text-warning" },
    { label: "JS errors", value: f?.errors, icon: AlertTriangle, to: href("/sessions", { has_errors: "true" }), tone: "text-destructive" },
    { label: "Quick-backs", value: f?.quickbacks, icon: Undo2, to: href("/sessions", { event: "$quickback" }), tone: "text-chart-3" },
  ];

  return (
    <div>
      <PageHeader title="Engagement" description="How deeply visitors interact, and where they get frustrated." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <KpiCard label="Avg. engagement time" loading={q.isPending} value={fmtDuration(d?.avg_engagement_s)} />
        <KpiCard label="Avg. session duration" loading={q.isPending} value={fmtDuration(d?.avg_session_duration_s)} />
        <KpiCard label="Median session" loading={q.isPending} value={fmtDuration(d?.median_session_duration_s)} />
        <KpiCard label="Avg. scroll depth" loading={q.isPending} value={fmtPct(d?.avg_scroll_pct, 0)} />
        <KpiCard label="Interactions / session" loading={q.isPending} value={fmtNum(d?.interactions_per_session, 1)} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Engagement over time</CardTitle>
          </CardHeader>
          <CardContent>
            {q.isPending ? (
              <LoadingChart />
            ) : arr(d?.timeseries).length === 0 ? (
              <EmptyState title="No engagement data in this period" />
            ) : (
              <TimeseriesChart
                variant="line"
                data={arr(d?.timeseries) as unknown as Record<string, unknown>[]}
                yFormat={(v) => fmtDuration(v)}
                series={[
                  { key: "avg_engagement_s", label: "Avg. engagement", format: fmtDuration },
                  { key: "avg_session_duration_s", label: "Avg. session duration", format: fmtDuration },
                ]}
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Frustration signals</CardTitle>
              <CardDescription>
                {f ? `${fmtInt(f.total_sessions)} sessions in period` : "Signals captured by the tracker"}
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-2">
              {frustration.map((x) => (
                <Link
                  key={x.label}
                  to={x.to}
                  className="group rounded-md border p-3 transition-colors hover:border-primary/40 hover:bg-muted/40"
                >
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <x.icon className={cn("size-3.5", x.tone)} />
                      {x.label}
                    </span>
                    <ArrowRight className="size-3 opacity-0 transition-opacity group-hover:opacity-100" />
                  </div>
                  <div className="mt-1 text-lg font-semibold tabular">{q.isPending ? "…" : fmtInt(x.value)}</div>
                </Link>
              ))}
            </div>
            <dl className="mt-3 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Sessions with rage clicks</dt>
                <dd className="font-medium tabular">
                  {fmtInt(f?.sessions_with_rage)} <span className="text-muted-foreground">({share(f?.sessions_with_rage, f?.total_sessions)})</span>
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Sessions with errors</dt>
                <dd className="font-medium tabular">
                  {fmtInt(f?.sessions_with_errors)} <span className="text-muted-foreground">({share(f?.sessions_with_errors, f?.total_sessions)})</span>
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Scroll depth distribution</CardTitle>
              <CardDescription>Pageviews by maximum depth reached</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {q.isPending ? (
              <LoadingChart height={220} />
            ) : arr(d?.scroll_distribution).length === 0 ? (
              <EmptyState compact title="No scroll data" description="Scroll capture may be disabled in project settings." />
            ) : (
              <SimpleBarChart
                data={arr(d?.scroll_distribution) as unknown as Record<string, unknown>[]}
                xKey="bucket"
                yKey="pageviews"
                valueLabel="Pageviews"
                xFormat={(v) => `${v}%`}
              />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Session duration distribution</CardTitle>
              <CardDescription>Sessions per duration bucket</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {q.isPending ? (
              <LoadingChart height={220} />
            ) : arr(d?.duration_distribution).length === 0 ? (
              <EmptyState compact title="No sessions" />
            ) : (
              <SimpleBarChart
                data={arr(d?.duration_distribution) as unknown as Record<string, unknown>[]}
                xKey="bucket"
                yKey="sessions"
                valueLabel="Sessions"
                color="var(--chart-2)"
              />
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <DataTable
          title="Top rage-clicked elements"
          exportName="rage-elements"
          rows={d?.top_rage_elements}
          loading={q.isPending}
          rowKey={(r, i) => `${r.selector}-${r.path}-${i}`}
          initialSort={{ key: "count", dir: "desc" }}
          emptyTitle="No rage clicks"
          emptyDescription="Nobody repeatedly clicked an element in frustration."
          columns={elementColumns}
        />
        <DataTable
          title="Top dead-clicked elements"
          exportName="dead-elements"
          rows={d?.top_dead_elements}
          loading={q.isPending}
          rowKey={(r, i) => `${r.selector}-${r.path}-${i}`}
          initialSort={{ key: "count", dir: "desc" }}
          emptyTitle="No dead clicks"
          emptyDescription="All clicks produced a visible response."
          columns={elementColumns}
        />
      </div>

      <DataTable
        className="mt-4"
        title="Form analytics"
        description="Starts, submissions and abandonment per form"
        exportName="forms"
        rows={d?.forms}
        loading={q.isPending}
        rowKey={(r, i) => `${r.form}-${r.path}-${i}`}
        initialSort={{ key: "starts", dir: "desc" }}
        emptyTitle="No form interactions"
        emptyDescription="Forms appear here once visitors start filling them in."
        columns={[
          { key: "form", header: "Form", cell: (r) => <span className="font-mono text-xs">{r.form}</span> },
          { key: "path", header: "Page", cell: (r) => <span className="font-mono text-xs">{r.path}</span> },
          { key: "starts", header: "Starts", align: "right", bar: true, cell: (r) => fmtInt(r.starts) },
          { key: "submits", header: "Submits", align: "right", cell: (r) => fmtInt(r.submits) },
          { key: "abandons", header: "Abandons", align: "right", cell: (r) => fmtInt(r.abandons) },
          { key: "completion_rate", header: "Completion", align: "right", cell: (r) => fmtPct(r.completion_rate) },
        ]}
      />
    </div>
  );
}
