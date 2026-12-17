import { useState } from "react";
import { CalendarDays } from "lucide-react";
import type { AppHealth } from "@/api/types";
import { KpiStrip } from "@/components/common/KpiCard";
import { DataTable, type Column } from "@/components/common/DataTable";
import { EmptyState, LoadingChart } from "@/components/common/StateViews";
import { TimeseriesChart } from "@/components/charts/TimeseriesChart";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fmtInt, fmtMs, fmtPct, plural } from "@/lib/format";
import { cn, isNum } from "@/lib/utils";

type Row = AppHealth["by_version"][number];
type Metric = "start" | "crashes";

/** Google Play flags an app when more than about 1% of its users see a crash. */
const stability = (v: number | null) =>
  v === null ? "" : v >= 99 ? "text-success" : v >= 97 ? "text-[color-mix(in_oklch,var(--warning)_80%,var(--foreground))]" : "text-destructive";
/** Google counts a cold start of five seconds or more as slow. */
const speed = (v: number | null) =>
  v === null ? "" : v < 2000 ? "text-success" : v < 5000 ? "text-[color-mix(in_oklch,var(--warning)_80%,var(--foreground))]" : "text-destructive";

const seconds = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}s` : `${Math.round(v)}ms`);

const columns = (name: string, unknown: string): Column<Row>[] => [
  { key: "value", header: name, cell: (r) => <span className="font-medium">{r.value || unknown}</span> },
  { key: "sessions", header: "Sessions", align: "right", bar: true, cell: (r) => fmtInt(r.sessions) },
  {
    key: "crash_free_pct",
    header: "Crash-free",
    align: "right",
    cell: (r) => <span className={cn("font-medium", stability(r.crash_free_pct))}>{fmtPct(r.crash_free_pct)}</span>,
  },
  { key: "errors", header: "Errors", align: "right", cell: (r) => fmtInt(r.errors) },
  {
    key: "start_p50",
    header: "Typical start",
    align: "right",
    cell: (r) => <span className={cn("font-medium", speed(r.start_p50))}>{fmtMs(r.start_p50)}</span>,
  },
  { key: "start_p90", header: "Slow start", align: "right", className: "hidden sm:table-cell", cell: (r) => fmtMs(r.start_p90) },
];

/** Does the app crash, and how long do people wait for it to open: overall, over time, by version and by phone. */
export function AppHealthReport({ d, loading }: { d: AppHealth | null | undefined; loading: boolean }) {
  const [metric, setMetric] = useState<Metric>("start");
  const key = metric === "start" ? "start_p50" : "crash_free_pct";
  const days = (d?.timeseries ?? []).filter((r) => isNum(r[key])).length;

  return (
    <>
      <KpiStrip
        loading={loading}
        size="sm"
        items={[
          { key: "free", label: "Crash-free sessions", value: fmtPct(d?.crash_free_pct), hint: "Sessions in which the app did not crash" },
          { key: "users", label: "Crash-free users", value: fmtPct(d?.crash_free_users_pct), hint: "People who saw no crash at all" },
          { key: "crashes", label: "Crashes", value: fmtInt(d?.crashes), hint: d ? `${plural(d.errors, "error")} in total, including the ones that did not end the app` : undefined },
          { key: "p50", label: "Typical start", value: fmtMs(d?.start_p50), hint: "Median time from launch to the first screen" },
          { key: "p90", label: "Slow start", value: fmtMs(d?.start_p90), hint: "One start in ten takes longer than this" },
        ]}
      />

      <Card className="mt-4 min-w-0">
        <CardHeader className="flex-wrap items-center">
          <div>
            <CardTitle>{metric === "start" ? "How fast the app opens" : "Crash-free sessions over time"}</CardTitle>
            <CardDescription>
              {metric === "start"
                ? "From launch to the first screen. Under 2 seconds feels quick, over 5 is slow."
                : "Share of sessions without a crash. Good apps stay above 99%."}
            </CardDescription>
          </div>
          <Tabs value={metric} onValueChange={(v) => setMetric(v as Metric)}>
            <TabsList>
              <TabsTrigger value="start">Start time</TabsTrigger>
              <TabsTrigger value="crashes">Crashes</TabsTrigger>
            </TabsList>
          </Tabs>
        </CardHeader>
        <CardContent>
          {loading ? (
            <LoadingChart />
          ) : days === 0 ? (
            <EmptyState title={metric === "start" ? "No start times in this period" : "No sessions in this period"} />
          ) : days < 2 ? (
            <EmptyState
              icon={<CalendarDays />}
              title="A trend needs at least two days"
              description={`So far there is one day, ${metric === "start" ? `with a typical start of ${fmtMs(d?.start_p50)}` : `with ${fmtPct(d?.crash_free_pct)} of sessions crash-free`}.`}
            />
          ) : (
            <TimeseriesChart
              variant="line"
              toggle={false}
              yWidth={48}
              data={(d?.timeseries ?? []) as unknown as Record<string, unknown>[]}
              yFormat={(v) => (metric === "start" ? seconds(v) : `${Math.round(v)}%`)}
              series={
                metric === "start"
                  ? [
                      { key: "start_p50", label: "Typical start", format: fmtMs },
                      { key: "start_p90", label: "Slow start", format: fmtMs },
                    ]
                  : [{ key: "crash_free_pct", label: "Crash-free sessions", format: (v) => fmtPct(v) }]
              }
            />
          )}
        </CardContent>
      </Card>

      <div className="mt-4 grid items-start gap-4 2xl:grid-cols-2 [&>*]:min-w-0">
        <DataTable
          title="By app version"
          description="Compare a release with the ones before it"
          exportName="health-by-version"
          rows={d?.by_version}
          loading={loading}
          rowKey={(r) => r.value}
          initialSort={{ key: "sessions", dir: "desc" }}
          pageSize={10}
          columns={columns("Version", "Unknown")}
        />
        <DataTable
          title="By device model"
          description="Crashes that only some phones have"
          exportName="health-by-model"
          rows={d?.by_model}
          loading={loading}
          rowKey={(r) => r.value}
          initialSort={{ key: "sessions", dir: "desc" }}
          pageSize={10}
          columns={columns("Model", "Unknown")}
        />
      </div>
    </>
  );
}
