import { useState, type ReactNode } from "react";
import { Download } from "lucide-react";
import { analyticsApi } from "@/api/endpoints";
import type { Identity, RetentionInterval } from "@/api/types";
import { CohortGrid } from "@/components/charts/CohortGrid";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { useTerms } from "@/hooks/useTerms";
import { PageHeader } from "@/components/common/PageHeader";
import { KpiStrip } from "@/components/common/KpiCard";
import { EmptyState, ErrorState, LoadingRows } from "@/components/common/StateViews";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SimpleSelect } from "@/components/ui/select";
import { downloadCsv } from "@/lib/csv";
import { fmtPct } from "@/lib/format";
import { cn } from "@/lib/utils";

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[13px] text-muted-foreground">{label}</span>
      <div role="radiogroup" aria-label={label} className="inline-flex rounded-md bg-secondary p-0.5">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              "h-8 cursor-pointer rounded-[6px] px-3 text-[13px] font-medium transition-colors",
              value === o.value ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const UNIT: Record<RetentionInterval, [string, string]> = { day: ["day", "days"], week: ["week", "weeks"], month: ["month", "months"] };

export default function RetentionPage() {
  const t = useTerms();
  const isApp = t.kind === "app";
  const [interval, setInterval] = useState<RetentionInterval>("week");
  const [identity, setIdentity] = useState<Identity>("visitor");
  const [periods, setPeriods] = useState(8);
  const [mode, setMode] = useState<"pct" | "count">("pct");
  const q = useScopedQuery("retention", (s) => analyticsApi.retention(s, { interval, identity, periods }), [interval, identity, periods]);
  const d = q.data;
  const [one, many] = UNIT[interval];
  const who = identity === "user" ? "signed-in users" : t.visitors;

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
      <PageHeader
        title="Retention"
        description={`Of the people who first ${isApp ? "opened the app" : "visited"} at a given time, how many came back later.`}
      />

      <div className="mb-5 flex flex-wrap items-center gap-x-6 gap-y-3">
        <Segmented<RetentionInterval>
          label="Group by"
          value={interval}
          onChange={setInterval}
          options={[
            { value: "day", label: "Day" },
            { value: "week", label: "Week" },
            { value: "month", label: "Month" },
          ]}
        />
        <Segmented<Identity>
          label="Count"
          value={identity}
          onChange={setIdentity}
          options={[
            { value: "visitor", label: isApp ? "All users" : "Visitors" },
            { value: "user", label: "Signed-in users" },
          ]}
        />
        <div className="flex items-center gap-2">
          <span className="text-[13px] text-muted-foreground">Show</span>
          <SimpleSelect
            ariaLabel="Periods shown"
            className="w-32"
            value={String(periods)}
            onValueChange={(v) => setPeriods(Number(v))}
            options={[4, 6, 8, 10, 12].map((n) => ({ value: String(n), label: `${n} ${many}` }))}
          />
        </div>
      </div>

      <KpiStrip
        size="sm"
        loading={q.isPending}
        items={(
          [
            ["d1", "Back after 1 day", d?.summary?.d1],
            ["d7", "Back after 7 days", d?.summary?.d7],
            ["d30", "Back after 30 days", d?.summary?.d30],
          ] as const
        ).map(([key, label, v]) => ({
          key,
          label,
          value: fmtPct(v),
          note: d && (v === null || v === undefined) ? "Not enough history in this date range yet" : undefined,
        }))}
      />
      <p className="mt-2 text-[13px] text-muted-foreground">
        {identity === "user"
          ? `Only ${t.visits} where your ${t.site} identified the person (identify()${isApp ? "" : " or user ID"}) are counted, so groups are smaller but follow people across devices.`
          : isApp
            ? "Users are counted per install: the same person on two devices counts twice, and installing the app again starts a new user."
            : "Visitors are counted per browser: the same person on two devices counts twice, and clearing cookies starts a new visitor."}
      </p>

      <Card className="mt-8">
        <CardHeader className="flex-wrap items-center">
          <div>
            <CardTitle>Return rate by first {one}</CardTitle>
            <CardDescription>
              Each row is everyone first seen in that {one}. Read across to see the share who came back 1, 2, 3… {many} later.
            </CardDescription>
          </div>
          <div className="flex items-center gap-1">
            <Segmented
              label="Show as"
              value={mode}
              onChange={setMode}
              options={[
                { value: "pct", label: "Percent" },
                { value: "count", label: "People" },
              ]}
            />
            <Button variant="ghost" size="sm" onClick={exportCsv} disabled={!d?.cohorts?.length}>
              <Download /> Export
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
              title={`No ${who} to group in this period`}
              description={
                identity === "user"
                  ? `Nobody was identified yet. Call ${isApp ? "InsightFlow.identify()" : "identify() in the tracking snippet"} when people sign in.`
                  : `Choose a longer date range so there are ${many} to compare.`
              }
            />
          ) : (
            <CohortGrid data={d} mode={mode} />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
