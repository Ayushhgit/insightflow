import { useState } from "react";
import { Download, Info } from "lucide-react";
import { analyticsApi } from "@/api/endpoints";
import type { Identity, RetentionInterval } from "@/api/types";
import { CohortGrid } from "@/components/charts/CohortGrid";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { PageHeader } from "@/components/common/PageHeader";
import { KpiCard } from "@/components/common/KpiCard";
import { EmptyState, ErrorState, LoadingRows } from "@/components/common/StateViews";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { downloadCsv } from "@/lib/csv";
import { fmtPct } from "@/lib/format";

export default function RetentionPage() {
  const [interval, setInterval] = useState<RetentionInterval>("week");
  const [identity, setIdentity] = useState<Identity>("visitor");
  const [periods, setPeriods] = useState(8);
  const [mode, setMode] = useState<"pct" | "count">("pct");
  const q = useScopedQuery("retention", (s) => analyticsApi.retention(s, { interval, identity, periods }), [interval, identity, periods]);
  const d = q.data;

  const exportCsv = () => {
    if (!d) return;
    const n = Math.max(0, ...d.cohorts.map((c) => c.values?.length ?? 0));
    downloadCsv(
      `retention-${d.interval}-${d.identity}`,
      ["cohort", "size", ...Array.from({ length: n }).map((_, k) => `${d.interval}_${k}`)],
      d.cohorts.map((c) => [c.cohort, c.size, ...Array.from({ length: n }).map((_, k) => c.values?.[k] ?? "")]),
    );
  };

  return (
    <div>
      <PageHeader title="Retention" description="How many people come back after their first visit, grouped into cohorts." />
      <Card className="mb-4">
        <CardContent className="flex flex-wrap items-end gap-4 pt-4">
          <div className="space-y-1">
            <Label>Interval</Label>
            <SimpleSelect<RetentionInterval>
              ariaLabel="Interval"
              className="w-32"
              value={interval}
              onValueChange={setInterval}
              options={[
                { value: "day", label: "Daily" },
                { value: "week", label: "Weekly" },
                { value: "month", label: "Monthly" },
              ]}
            />
          </div>
          <div className="space-y-1">
            <Label>Periods</Label>
            <SimpleSelect
              ariaLabel="Periods"
              className="w-24"
              value={String(periods)}
              onValueChange={(v) => setPeriods(Number(v))}
              options={[4, 6, 8, 10, 12].map((n) => ({ value: String(n), label: String(n) }))}
            />
          </div>
          <div className="space-y-1">
            <Label>Identity</Label>
            <Tabs value={identity} onValueChange={(v) => setIdentity(v as Identity)}>
              <TabsList>
                <TabsTrigger value="visitor">Visitors</TabsTrigger>
                <TabsTrigger value="user">Authenticated users</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
          <div className="flex max-w-md items-start gap-2 rounded-md bg-muted/60 px-3 py-2 text-[11px] text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            {identity === "visitor"
              ? "Visitors are anonymous browser/device identifiers. The same person on two devices counts twice, and clearing cookies creates a new visitor."
              : "Authenticated users are people identified via identify()/user_id. Only sessions with a user ID are included, so cohorts are smaller but cross-device."}
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-3 gap-3 md:w-2/3">
        <KpiCard label={`Day 1 retention`} loading={q.isPending} value={fmtPct(d?.summary?.d1)} />
        <KpiCard label={`Day 7 retention`} loading={q.isPending} value={fmtPct(d?.summary?.d7)} />
        <KpiCard label={`Day 30 retention`} loading={q.isPending} value={fmtPct(d?.summary?.d30)} />
      </div>

      <Card className="mt-4">
        <CardHeader className="items-center">
          <div>
            <CardTitle>Cohort table</CardTitle>
            <CardDescription>
              Each row is a cohort of {identity === "user" ? "users" : "visitors"} first seen in that {interval}; cells show how many were active k {interval}s later.
            </CardDescription>
          </div>
          <div className="flex items-center gap-1">
            <Tabs value={mode} onValueChange={(v) => setMode(v as "pct" | "count")}>
              <TabsList>
                <TabsTrigger value="pct">%</TabsTrigger>
                <TabsTrigger value="count">Count</TabsTrigger>
              </TabsList>
            </Tabs>
            <Button variant="ghost" size="sm" onClick={exportCsv} disabled={!d?.cohorts?.length}>
              <Download /> CSV
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {q.isPending ? (
            <LoadingRows rows={8} />
          ) : q.isError && !d ? (
            <ErrorState error={q.error} onRetry={() => q.refetch()} />
          ) : !d || (d.cohorts ?? []).length === 0 ? (
            <EmptyState
              title="No cohorts in this period"
              description={identity === "user" ? "No identified users were seen. Call identify() in the SDK to attribute sessions to users." : "Widen the date range to build cohorts."}
            />
          ) : (
            <CohortGrid data={d} mode={mode} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
