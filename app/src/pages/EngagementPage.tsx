import { Link } from "react-router-dom";
import { AlertTriangle, CalendarDays, ChevronRight, MousePointer2, MousePointerClick, Undo2 } from "lucide-react";
import { analyticsApi } from "@/api/endpoints";
import type { ElementRow } from "@/api/types";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { useTerms } from "@/hooks/useTerms";
import { useWorkspace } from "@/hooks/useWorkspace";
import { PageHeader } from "@/components/common/PageHeader";
import { KpiStrip } from "@/components/common/KpiCard";
import { DataTable, type Column } from "@/components/common/DataTable";
import { EmptyState, ErrorState, LoadingChart } from "@/components/common/StateViews";
import { TimeseriesChart } from "@/components/charts/TimeseriesChart";
import { SimpleBarChart } from "@/components/charts/SimpleBarChart";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { fmtDuration, fmtInt, fmtNum, fmtPct } from "@/lib/format";
import type { Terms } from "@/lib/terms";
import { arr, cn } from "@/lib/utils";

const elementColumns = (t: Terms): Column<ElementRow>[] => [
  {
    key: "selector",
    header: "Element",
    value: (r) => r.text || r.selector,
    cell: (r) => (
      <div className="min-w-0 max-w-[320px]">
        <div className="truncate font-medium" title={r.text || r.selector}>
          {r.text ? `“${r.text}”` : r.selector}
        </div>
        {r.text && (
          <div className="truncate font-mono text-[11.5px] text-muted-foreground" title={r.selector}>
            {r.selector}
          </div>
        )}
      </div>
    ),
  },
  { key: "path", header: t.Page, cell: (r) => <span className="text-muted-foreground">{t.pageName(r.path)}</span> },
  { key: "count", header: t.Clicks, align: "right", bar: true, cell: (r) => fmtInt(r.count) },
];

export default function EngagementPage() {
  const { href } = useWorkspace();
  const t = useTerms();
  const isApp = t.kind === "app";
  const q = useScopedQuery("engagement", analyticsApi.engagement);
  const d = q.data;
  const f = d?.frustration;
  const share = (n: number | undefined, total: number | undefined) => (n !== undefined && total ? fmtPct((n / total) * 100) : "—");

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

  const daysWithData = arr(d?.timeseries).filter((r) => r.avg_engagement_s !== null || r.avg_session_duration_s !== null).length;

  const frustration = [
    {
      label: `Rage ${t.clicks}`,
      explain: `Rapid repeated ${t.clicks} on the same spot`,
      value: f?.rage_clicks,
      icon: MousePointerClick,
      to: href("/sessions", { has_rage: "true" }),
      tone: "text-destructive",
    },
    {
      label: `Dead ${t.clicks}`,
      explain: `${t.Clicks} that changed nothing on the ${t.page}`,
      value: f?.dead_clicks,
      icon: MousePointer2,
      to: href("/sessions", { has_dead: "true" }),
      tone: "text-warning",
    },
    {
      label: isApp ? "Errors and crashes" : "JavaScript errors",
      explain: isApp ? "Things that went wrong while someone used the app" : "Scripts that crashed while someone was on the page",
      value: f?.errors,
      icon: AlertTriangle,
      to: href("/sessions", { has_errors: "true" }),
      tone: "text-destructive",
    },
    {
      label: "Quick backs",
      explain: `Left a ${t.page} within seconds and went back`,
      value: f?.quickbacks,
      icon: Undo2,
      to: href("/sessions", { event: "$quickback" }),
      tone: "text-chart-5",
    },
    // The app SDKs report dead taps and quick backs only on some platforms: a zero would claim there are none.
  ].filter((x) => !isApp || !(x.label.startsWith("Dead") || x.label.startsWith("Quick")) || !!x.value);

  const showDead = !isApp || arr(d?.top_dead_elements).length > 0;

  return (
    <div>
      <PageHeader
        title="Engagement"
        description={
          isApp
            ? "How much time people spend in your app, and where they get stuck."
            : "How much attention visitors give your pages, and where they get stuck."
        }
      />
      <KpiStrip
        loading={q.isPending}
        size="sm"
        items={[
          isApp
            ? {
                key: "eng",
                label: "Avg. time in app",
                value: fmtDuration(d?.avg_engagement_s),
                hint: "Time the app was open on the screen, per session",
              }
            : { key: "eng", label: "Avg. time engaged", value: fmtDuration(d?.avg_engagement_s), hint: "Time the page was visible and in use" },
          {
            key: "dur",
            label: `Avg. ${t.visit} length`,
            value: fmtDuration(d?.avg_session_duration_s),
            hint: isApp ? "Without the time the app was in the background" : undefined,
          },
          {
            key: "med",
            label: `Typical ${t.visit} length`,
            value: fmtDuration(d?.median_session_duration_s),
            hint: `Median: half of ${t.visits} are shorter`,
          },
          ...(isApp ? [] : [{ key: "scroll", label: "Avg. scroll depth", value: fmtPct(d?.avg_scroll_pct, 0) }]),
          {
            key: "int",
            label: `${isApp ? "Taps" : "Interactions"} per ${t.visit}`,
            value: fmtNum(d?.interactions_per_session, 1),
            hint: isApp ? undefined : "Clicks, form inputs and other actions",
          },
        ]}
      />

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.5fr_1fr] [&>*]:min-w-0">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>{isApp ? "Time in the app" : "Time on site"}</CardTitle>
              <CardDescription>
                Average time {isApp ? "in the app" : "engaged"} and {t.visit} length per day
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {q.isPending ? (
              <LoadingChart />
            ) : daysWithData === 0 ? (
              <EmptyState title="No engagement data in this period" />
            ) : daysWithData < 2 ? (
              <EmptyState
                icon={<CalendarDays />}
                title={`A trend needs at least two days of ${t.visits}`}
                description={`So far there is one day: ${t.visitors} ${isApp ? "spent" : "were engaged for"} ${fmtDuration(d?.avg_engagement_s)} on average, in ${t.visits} lasting ${fmtDuration(d?.avg_session_duration_s)}.`}
              />
            ) : (
              <TimeseriesChart
                variant="line"
                data={arr(d?.timeseries) as unknown as Record<string, unknown>[]}
                yFormat={(v) => fmtDuration(v)}
                series={[
                  { key: "avg_engagement_s", label: isApp ? "Time in app" : "Time engaged", format: fmtDuration },
                  { key: "avg_session_duration_s", label: isApp ? "Session length" : "Visit length", format: fmtDuration },
                ]}
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Signs of frustration</CardTitle>
              <CardDescription>
                {f
                  ? `Across ${fmtInt(f.total_sessions)} ${f.total_sessions === 1 ? t.visit : t.visits}. Select one to watch those sessions.`
                  : "Select one to watch those sessions."}
              </CardDescription>
            </div>
          </CardHeader>
          <ul className="border-t">
            {frustration.map((x) => (
              <li key={x.label} className="border-b last:border-b-0">
                <Link to={x.to} className="group flex items-center gap-3 px-5 py-3 transition-colors hover:bg-muted/60">
                  <x.icon className={cn("size-[18px] shrink-0", x.tone)} strokeWidth={1.75} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium">{x.label}</span>
                    <span className="block truncate text-[12.5px] text-muted-foreground">{x.explain}</span>
                  </span>
                  <span className="text-[18px] font-semibold tabular">{q.isPending ? "…" : fmtInt(x.value)}</span>
                  <ChevronRight className="size-4 text-muted-foreground opacity-50 transition-opacity group-hover:opacity-100" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
          {f && (
            <p className="border-t px-5 py-3 text-[13px] text-muted-foreground">
              {share(f.sessions_with_rage, f.total_sessions)} of {t.visits} had a rage {t.click}, {share(f.sessions_with_errors, f.total_sessions)}{" "}
              hit an error.
            </p>
          )}
        </Card>
      </div>

      <div className={cn("mt-4 grid gap-4 [&>*]:min-w-0", !isApp && "lg:grid-cols-2")}>
        {!isApp && (
          <Card>
            <CardHeader>
              <div>
                <CardTitle>How far people scroll</CardTitle>
                <CardDescription>Pageviews by the deepest point reached on the page</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              {q.isPending ? (
                <LoadingChart height={220} />
              ) : arr(d?.scroll_distribution).length === 0 ? (
                <EmptyState compact title="No scroll data" description="Scroll tracking may be turned off in site settings." />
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
        )}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>How long {t.visits} last</CardTitle>
              <CardDescription>Number of {t.visits} by length</CardDescription>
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

      <div className={cn("mt-4 grid gap-4 [&>*]:min-w-0", showDead && "lg:grid-cols-2")}>
        <DataTable
          title={`Most rage-${t.clicked}`}
          description={`Elements people ${t.clicked} over and over`}
          exportName="rage-elements"
          rows={d?.top_rage_elements}
          loading={q.isPending}
          rowKey={(r, i) => `${r.selector}-${r.path}-${i}`}
          initialSort={{ key: "count", dir: "desc" }}
          emptyTitle={`No rage ${t.clicks}`}
          emptyDescription={`Nobody repeatedly ${t.clicked} an element in frustration.`}
          columns={elementColumns(t)}
        />
        {showDead && (
          <DataTable
            title={`Most dead-${t.clicked}`}
            description={`Elements people ${t.clicked} that did nothing`}
            exportName="dead-elements"
            rows={d?.top_dead_elements}
            loading={q.isPending}
            rowKey={(r, i) => `${r.selector}-${r.path}-${i}`}
            initialSort={{ key: "count", dir: "desc" }}
            emptyTitle="No dead clicks"
            emptyDescription="All clicks produced a visible response."
            columns={elementColumns(t)}
          />
        )}
      </div>

      {(!isApp || arr(d?.forms).length > 0) && (
        <DataTable
          className="mt-4"
          title="Forms"
          description="How many people start each form, and how many finish it"
          exportName="forms"
          rows={d?.forms}
          loading={q.isPending}
          rowKey={(r, i) => `${r.form}-${r.path}-${i}`}
          initialSort={{ key: "starts", dir: "desc" }}
          emptyTitle="No form interactions"
          emptyDescription={`Forms appear here once ${t.visitors} start filling them in.`}
          columns={[
            { key: "form", header: "Form", cell: (r) => <span className="font-medium">{r.form}</span> },
            { key: "path", header: t.Page, cell: (r) => <span className="text-muted-foreground">{t.pageName(r.path)}</span> },
            { key: "starts", header: "Started", align: "right", bar: true, cell: (r) => fmtInt(r.starts) },
            { key: "submits", header: "Submitted", align: "right", cell: (r) => fmtInt(r.submits) },
            { key: "abandons", header: "Gave up", align: "right", cell: (r) => fmtInt(r.abandons) },
            { key: "completion_rate", header: "Completion", align: "right", cell: (r) => fmtPct(r.completion_rate) },
          ]}
        />
      )}
    </div>
  );
}
