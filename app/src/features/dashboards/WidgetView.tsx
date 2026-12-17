import { Link } from "react-router-dom";
import { analyticsApi } from "@/api/endpoints";
import { isNotFound } from "@/api/client";
import type { BreakdownDimension, MetricKey, RetentionInterval, Widget } from "@/api/types";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { useTerms } from "@/hooks/useTerms";
import { useWorkspace } from "@/hooks/useWorkspace";
import { BarList } from "@/components/common/BarList";
import { EmptyState, ErrorState, LoadingChart, LoadingRows, NotSupported } from "@/components/common/StateViews";
import { TimeseriesChart } from "@/components/charts/TimeseriesChart";
import { FunnelChart } from "@/components/charts/FunnelChart";
import { CohortGrid } from "@/components/charts/CohortGrid";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { languageLabel } from "@/lib/device";
import { channelLabel, countryName, eventLabel, fmtDuration, fmtInt, fmtPct, fmtRelative, orUnknown, titleCase } from "@/lib/format";
import type { Terms } from "@/lib/terms";
import { cn, isNum } from "@/lib/utils";

export const metricOptions = (t: Terms): { value: MetricKey; label: string }[] => [
  { value: "visitors", label: t.Visitors },
  { value: "sessions", label: "Sessions" },
  { value: "pageviews", label: t.Views },
  t.kind === "app" ? { value: "crash_free_pct", label: "Crash-free sessions" } : { value: "bounce_rate", label: "Bounce rate" },
  { value: "avg_engagement_s", label: t.kind === "app" ? "Avg. time in app" : "Avg. time engaged" },
  { value: "conversion_rate", label: "Conversion rate" },
];
export const dimensionOptions = (t: Terms): { value: BreakdownDimension; label: string }[] => [
  { value: "channel", label: "Traffic source" },
  { value: "path", label: t.Page },
  { value: "browser", label: t.kind === "app" ? "App version" : "Browser" },
  { value: "os", label: "Operating system" },
  { value: "os_version", label: "System version" },
  { value: "device_type", label: "Device" },
  { value: "model", label: "Device model" },
  { value: "country", label: "Country" },
  { value: "city", label: "City" },
  { value: "language", label: "Language" },
  { value: "network", label: "Network" },
];

function fmtMetric(m: MetricKey, v: number | null | undefined) {
  if (m === "bounce_rate" || m === "conversion_rate" || m === "crash_free_pct") return fmtPct(v);
  if (m === "avg_engagement_s") return fmtDuration(v);
  return fmtInt(v);
}

function MetricWidget({ metric }: { metric: MetricKey }) {
  const t = useTerms();
  const q = useScopedQuery("overview", (s) => analyticsApi.overview(s, true));
  if (q.isPending) return <LoadingRows rows={2} />;
  if (q.isError && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} compact />;
  const m = q.data?.metrics?.[metric];
  if (!m) return <NotSupported title={`Unknown metric “${metric}”`} />;
  const c = m.change_pct;
  const invert = metric === "bounce_rate";
  const good = isNum(c) && (invert ? c < 0 : c > 0);
  const bad = isNum(c) && (invert ? c > 0 : c < 0);
  return (
    <div>
      <div className="text-[34px] font-semibold leading-tight tracking-[-0.01em]">{fmtMetric(metric, m.value)}</div>
      {isNum(c) && (
        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[13px]">
          <span className={cn("inline-flex items-center font-medium", good && "text-success", bad && "text-destructive")}>
            {c >= 0 ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
            {Math.abs(c).toFixed(Math.abs(c) >= 100 ? 0 : 1)}%
          </span>
          <span className="text-muted-foreground">vs {fmtMetric(metric, m.previous)} in the previous period</span>
        </div>
      )}
      {metric === "conversion_rate" && m.value === null && (
        <p className="mt-1 text-[13px] text-muted-foreground">Choose a conversion event in the {t.site}'s settings to see this.</p>
      )}
    </div>
  );
}

function TimeseriesWidget({ metric }: { metric: "visitors" | "sessions" | "pageviews" }) {
  const t = useTerms();
  const q = useScopedQuery("overview", (s) => analyticsApi.overview(s, true));
  if (q.isPending) return <LoadingChart height={200} />;
  if (q.isError && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} compact />;
  const data = q.data?.timeseries ?? [];
  if (!data.length) return <EmptyState compact title="No data in this period" />;
  return (
    <TimeseriesChart
      height={200}
      toggle={false}
      interval={q.data?.interval}
      data={data as unknown as Record<string, unknown>[]}
      series={[{ key: metric, label: metricOptions(t).find((o) => o.value === metric)?.label ?? titleCase(metric) }]}
    />
  );
}

function BreakdownWidget({ dimension }: { dimension: BreakdownDimension }) {
  const words = useTerms();
  const isPath = dimension === "path";
  const traffic = useScopedQuery("traffic", analyticsApi.traffic, [], { enabled: !isPath });
  const pages = useScopedQuery("pages", analyticsApi.pages, [], { enabled: isPath });
  const q = isPath ? pages : traffic;
  if (q.isPending) return <LoadingRows rows={5} />;
  if (q.isError && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} compact />;
  let items: { key: string; label: React.ReactNode; value: number }[] = [];
  if (isPath) {
    items = (pages.data?.pages ?? []).map((p) => ({
      key: p.path,
      label: <span className="font-medium">{words.pageName(p.path)}</span>,
      value: p.pageviews,
    }));
  } else {
    const t = traffic.data;
    switch (dimension) {
      case "channel":
        items = (t?.channels ?? []).map((r) => ({ key: r.channel, label: channelLabel(r.channel), value: r.visitors }));
        break;
      case "device_type":
        items = (t?.devices ?? []).map((r) => ({ key: r.device_type, label: titleCase(orUnknown(r.device_type)), value: r.visitors }));
        break;
      case "browser":
        items = (t?.browsers ?? []).map((r) => ({ key: r.browser, label: orUnknown(r.browser), value: r.visitors }));
        break;
      case "os":
        items = (t?.os ?? []).map((r) => ({ key: r.os, label: orUnknown(r.os), value: r.visitors }));
        break;
      case "country":
        items = (t?.countries ?? []).map((r) => ({ key: r.country, label: countryName(r.country), value: r.visitors }));
        break;
      default:
        items = (t?.details[dimension] ?? []).map((r) => ({
          key: r.value,
          label: dimension === "language" ? languageLabel(r.value) : r.value,
          value: r.visitors,
        }));
        break;
    }
  }
  items = [...items].sort((a, b) => b.value - a.value).slice(0, 8);
  if (!items.length) return <EmptyState compact title="No data in this period" />;
  return (
    <>
      <BarList items={items.map((i, idx) => ({ ...i, key: `${i.key}-${idx}` }))} />
      <div className="mt-2 text-right text-[12px] text-muted-foreground">{isPath ? words.Views : words.Visitors}</div>
    </>
  );
}

function FunnelWidget({ funnelId }: { funnelId: string | undefined }) {
  const t = useTerms();
  const { href } = useWorkspace();
  const q = useScopedQuery("saved-funnel", (s) => analyticsApi.savedFunnel(s, funnelId!), [funnelId], { enabled: !!funnelId });
  if (!funnelId) return <NotSupported title="No funnel selected" description="Edit this widget and choose a saved funnel." />;
  if (q.isPending) return <LoadingChart height={200} />;
  if (q.isError && !q.data)
    return isNotFound(q.error) ? (
      <EmptyState
        compact
        title="Funnel not found"
        description={
          <Link className="text-primary hover:underline" to={href("/funnels")}>
            The saved funnel may have been deleted.
          </Link>
        }
      />
    ) : (
      <ErrorState error={q.error} onRetry={() => q.refetch()} compact />
    );
  if (!q.data || q.data.total_entered === 0) return <EmptyState compact title="Nobody entered this funnel in the period" />;
  return <FunnelChart result={q.data} height={220} noun={t.visitors} />;
}

function RetentionWidget({ interval }: { interval: RetentionInterval }) {
  const q = useScopedQuery("retention", (s) => analyticsApi.retention(s, { interval, identity: "visitor", periods: 8 }), [interval, "visitor", 8]);
  if (q.isPending) return <LoadingRows rows={5} />;
  if (q.isError && !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} compact />;
  if (!q.data?.cohorts?.length) return <EmptyState compact title="No cohorts in this period" />;
  return <CohortGrid data={q.data} />;
}

function EventsWidget({ event }: { event?: string }) {
  const t = useTerms();
  const list = useScopedQuery("events", analyticsApi.events, [], { enabled: !event });
  const detail = useScopedQuery("event-detail", (s) => analyticsApi.event(s, event!), [event], { enabled: !!event });
  if (event) {
    if (detail.isPending) return <LoadingChart height={200} />;
    if (detail.isError && !detail.data) return <ErrorState error={detail.error} onRetry={() => detail.refetch()} compact />;
    const ts = detail.data?.timeseries ?? [];
    return (
      <div>
        <div className="mb-3 text-[13px] text-muted-foreground">
          <span className="text-[22px] font-semibold text-foreground">{fmtInt(detail.data?.total)}</span> times, by {fmtInt(detail.data?.visitors)}{" "}
          {detail.data?.visitors === 1 ? t.visitor : t.visitors}
        </div>
        {ts.length ? (
          <TimeseriesChart
            height={170}
            toggle={false}
            data={ts as unknown as Record<string, unknown>[]}
            series={[{ key: "count", label: eventLabel(event, t.kind) }]}
          />
        ) : (
          <EmptyState compact title="No occurrences" />
        )}
      </div>
    );
  }
  if (list.isPending) return <LoadingRows rows={5} />;
  if (list.isError && !list.data) return <ErrorState error={list.error} onRetry={() => list.refetch()} compact />;
  const rows = [...(list.data?.events ?? [])].sort((a, b) => b.count - a.count).slice(0, 8);
  if (!rows.length) return <EmptyState compact title="No events in this period" />;
  return (
    <BarList
      items={rows.map((r) => ({
        key: r.event,
        label: eventLabel(r.event, t.kind),
        value: r.count,
        secondary: fmtRelative(r.last_seen),
      }))}
    />
  );
}

export function WidgetView({ widget }: { widget: Widget }) {
  const c = widget.config ?? {};
  switch (widget.type) {
    case "metric":
      return <MetricWidget metric={(c.metric as MetricKey) ?? "visitors"} />;
    case "timeseries":
      return <TimeseriesWidget metric={(c.metric as "visitors" | "sessions" | "pageviews") ?? "visitors"} />;
    case "breakdown":
      return <BreakdownWidget dimension={(c.dimension as BreakdownDimension) ?? "channel"} />;
    case "funnel":
      return <FunnelWidget funnelId={typeof c.funnel_id === "string" ? c.funnel_id : undefined} />;
    case "retention":
      return <RetentionWidget interval={(c.interval as RetentionInterval) ?? "week"} />;
    case "events":
      return <EventsWidget event={typeof c.event === "string" && c.event ? c.event : undefined} />;
    default:
      return (
        <NotSupported
          title={`Unsupported widget type “${String(widget.type)}”`}
          description="This widget type isn't supported by this version of the dashboard."
        />
      );
  }
}

export function widgetSpan(w: Widget) {
  return w.type === "metric"
    ? "md:col-span-1"
    : w.type === "retention" || w.type === "funnel" || w.type === "timeseries"
      ? "md:col-span-2"
      : "md:col-span-1";
}
