import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowLeftToLine, ArrowRightToLine, LayoutDashboard, MoreHorizontal, Pencil, Plus, Settings2, Trash2 } from "lucide-react";
import { projectApi } from "@/api/endpoints";
import { errorMessage, isNotFound } from "@/api/client";
import type { BreakdownDimension, MetricKey, RetentionInterval, Widget, WidgetType } from "@/api/types";
import { useTerms } from "@/hooks/useTerms";
import { hasRole, useProject, useWorkspace } from "@/hooks/useWorkspace";
import { dimensionOptions, metricOptions, WidgetView, widgetSpan } from "@/features/dashboards/WidgetView";
import { EmptyState, ErrorState, LoadingRows } from "@/components/common/StateViews";
import { PageHeader } from "@/components/common/PageHeader";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormError } from "./auth/AuthLayout";
import { NameDialog } from "./DashboardsPage";
import { titleCase } from "@/lib/format";
import type { Terms } from "@/lib/terms";
import { cn, uid } from "@/lib/utils";

const TYPE_OPTIONS: { value: WidgetType; label: string; hint: string }[] = [
  { value: "metric", label: "Number", hint: "One figure and how it changed" },
  { value: "timeseries", label: "Trend", hint: "How a figure develops over time" },
  { value: "breakdown", label: "Top list", hint: "Top sources, places, devices…" },
  { value: "funnel", label: "Funnel", hint: "How many finish a saved funnel" },
  { value: "retention", label: "Retention", hint: "How many come back" },
  { value: "events", label: "Events", hint: "Top events, or one over time" },
];

function defaultTitle(type: WidgetType, config: Record<string, unknown>, t: Terms, funnelName?: string): string {
  switch (type) {
    case "metric":
    case "timeseries":
      return metricOptions(t).find((m) => m.value === config.metric)?.label ?? titleCase(String(config.metric ?? ""));
    case "breakdown":
      return `Top ${
        dimensionOptions(t)
          .find((d) => d.value === config.dimension)
          ?.label.toLowerCase() ?? "values"
      }`;
    case "funnel":
      return funnelName ?? "Funnel";
    case "retention":
      return `${titleCase(String(config.interval ?? "week"))}ly retention`;
    case "events":
      return config.event ? String(config.event) : "Top events";
  }
}

function WidgetDialog({
  open,
  onOpenChange,
  initial,
  onSave,
  pending,
  error,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  initial: Widget | null;
  onSave: (w: Widget) => void;
  pending: boolean;
  error: unknown;
}) {
  const project = useProject();
  const { href } = useWorkspace();
  const words = useTerms();
  const funnelsQ = useQuery({ queryKey: ["funnels", project.id], queryFn: () => projectApi.funnels(project.id), enabled: open });
  const [type, setType] = useState<WidgetType>("metric");
  const [title, setTitle] = useState("");
  const [metric, setMetric] = useState<MetricKey>("visitors");
  const [dimension, setDimension] = useState<BreakdownDimension>("channel");
  const [funnelId, setFunnelId] = useState<string>("");
  const [interval, setInterval] = useState<RetentionInterval>("week");
  const [event, setEvent] = useState("");

  useEffect(() => {
    if (!open) return;
    const c = initial?.config ?? {};
    setType(initial?.type ?? "metric");
    setTitle(initial?.title ?? "");
    setMetric((c.metric as MetricKey) ?? "visitors");
    setDimension((c.dimension as BreakdownDimension) ?? "channel");
    setFunnelId(typeof c.funnel_id === "string" ? c.funnel_id : "");
    setInterval((c.interval as RetentionInterval) ?? "week");
    setEvent(typeof c.event === "string" ? c.event : "");
  }, [open, initial]);

  const tsMetric = (["visitors", "sessions", "pageviews"] as MetricKey[]).includes(metric) ? metric : "visitors";
  const config: Record<string, unknown> =
    type === "metric"
      ? { metric }
      : type === "timeseries"
        ? { metric: tsMetric }
        : type === "breakdown"
          ? { dimension }
          : type === "funnel"
            ? { funnel_id: funnelId }
            : type === "retention"
              ? { interval }
              : event.trim()
                ? { event: event.trim() }
                : {};
  const funnelName = funnelsQ.data?.find((f) => f.id === funnelId)?.name;
  const valid = type !== "funnel" || !!funnelId;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{initial ? "Edit widget" : "Add widget"}</DialogTitle>
          <DialogDescription>Widgets show live data for the date range and filters chosen on the dashboard.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            onSave({ id: initial?.id ?? uid(), type, title: title.trim() || defaultTitle(type, config, words, funnelName), config });
          }}
        >
          <FormError message={error ? errorMessage(error) : null} />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {TYPE_OPTIONS.map((t) => (
              <button
                key={t.value}
                type="button"
                aria-pressed={type === t.value}
                onClick={() => setType(t.value)}
                className={cn(
                  "cursor-pointer rounded-md border px-3 py-2.5 text-left transition-colors",
                  type === t.value ? "border-primary bg-accent" : "hover:bg-muted",
                )}
              >
                <div className="text-[14px] font-medium">{t.label}</div>
                <div className="text-[12.5px] leading-snug text-muted-foreground">{t.hint}</div>
              </button>
            ))}
          </div>

          {(type === "metric" || type === "timeseries") && (
            <div className="space-y-1.5">
              <Label>Metric</Label>
              <SimpleSelect<MetricKey>
                ariaLabel="Metric"
                value={type === "timeseries" ? tsMetric : metric}
                onValueChange={setMetric}
                options={metricOptions(words).filter((m) => type !== "timeseries" || ["visitors", "sessions", "pageviews"].includes(m.value))}
              />
            </div>
          )}
          {type === "breakdown" && (
            <div className="space-y-1.5">
              <Label>List the top</Label>
              <SimpleSelect<BreakdownDimension>
                ariaLabel="List the top"
                value={dimension}
                onValueChange={setDimension}
                options={dimensionOptions(words)}
              />
            </div>
          )}
          {type === "funnel" && (
            <div className="space-y-1.5">
              <Label>Saved funnel</Label>
              {funnelsQ.isPending ? (
                <LoadingRows rows={1} />
              ) : (funnelsQ.data ?? []).length === 0 ? (
                <p className="text-[13px] text-muted-foreground">
                  No saved funnels yet.{" "}
                  <Link to={href("/funnels")} className="text-primary hover:underline">
                    Create one in Funnels
                  </Link>
                  .
                </p>
              ) : (
                <SimpleSelect
                  ariaLabel="Funnel"
                  value={funnelId || undefined}
                  placeholder="Select a funnel"
                  onValueChange={setFunnelId}
                  options={(funnelsQ.data ?? []).map((f) => ({ value: f.id, label: f.name }))}
                />
              )}
            </div>
          )}
          {type === "retention" && (
            <div className="space-y-1.5">
              <Label>Group {words.visitors} by</Label>
              <SimpleSelect<RetentionInterval>
                ariaLabel="Interval"
                value={interval}
                onValueChange={setInterval}
                options={[
                  { value: "day", label: `Day of first ${words.visit}` },
                  { value: "week", label: `Week of first ${words.visit}` },
                  { value: "month", label: `Month of first ${words.visit}` },
                ]}
              />
            </div>
          )}
          {type === "events" && (
            <div className="space-y-1.5">
              <Label htmlFor="w-event">Event name (optional)</Label>
              <Input id="w-event" placeholder="Leave empty to show top events" value={event} onChange={(e) => setEvent(e.target.value)} />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="w-title">Title</Label>
            <Input
              id="w-title"
              placeholder={defaultTitle(type, config, words, funnelName)}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={pending} disabled={!valid}>
              {initial ? "Save widget" : "Add widget"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function DashboardViewPage() {
  const { dashboardId = "" } = useParams();
  const project = useProject();
  const { href, orgRole } = useWorkspace();
  const canEdit = hasRole(orgRole, "member");
  const qc = useQueryClient();
  const key = ["dashboard", project.id, dashboardId];
  const q = useQuery({ queryKey: key, queryFn: () => projectApi.dashboard(project.id, dashboardId), enabled: !!dashboardId });
  const [dialog, setDialog] = useState<{ open: boolean; widget: Widget | null }>({ open: false, widget: null });
  const [renameOpen, setRenameOpen] = useState(false);

  const save = useMutation({
    mutationFn: (body: { name: string; widgets: Widget[] }) => projectApi.updateDashboard(project.id, dashboardId, body),
    onSuccess: (d) => {
      if (d) qc.setQueryData(key, d);
      else void qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: ["dashboards", project.id] });
      setDialog({ open: false, widget: null });
      setRenameOpen(false);
    },
  });

  const d = q.data;
  const widgets = d?.widgets ?? [];
  const commit = (next: Widget[], name = d?.name ?? "") => save.mutate({ name, widgets: next });
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= widgets.length) return;
    const n = [...widgets];
    [n[i], n[j]] = [n[j], n[i]];
    commit(n);
  };

  if (q.isPending) return <LoadingRows rows={10} />;
  if (q.isError || !d) {
    return (
      <div>
        <Link to={href("/dashboards")} className="mb-3 inline-flex items-center gap-1.5 text-[13.5px] text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> All dashboards
        </Link>
        <Card>
          {isNotFound(q.error) ? (
            <EmptyState title="This dashboard doesn't exist" description="It may have been deleted. Pick another from the list." />
          ) : (
            <ErrorState error={q.error} onRetry={() => q.refetch()} />
          )}
        </Card>
      </div>
    );
  }

  return (
    <div>
      <Link to={href("/dashboards")} className="mb-2 inline-flex items-center gap-1.5 text-[13.5px] text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> All dashboards
      </Link>
      <PageHeader
        title={d.name}
        description={save.isError ? <span className="text-destructive">{errorMessage(save.error)}</span> : undefined}
        actions={
          canEdit && (
            <>
              <Button variant="ghost" size="sm" onClick={() => setRenameOpen(true)}>
                <Pencil /> Rename
              </Button>
              <Button size="sm" onClick={() => setDialog({ open: true, widget: null })}>
                <Plus /> Add widget
              </Button>
            </>
          )
        }
      />

      {widgets.length === 0 ? (
        <Card>
          <EmptyState
            icon={<LayoutDashboard />}
            title="This dashboard is empty"
            description="Add the numbers and charts you check most often, and they'll all be on one page."
            action={
              canEdit && (
                <Button size="sm" onClick={() => setDialog({ open: true, widget: null })}>
                  <Plus /> Add widget
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {widgets.map((w, i) => (
            <Card key={w.id || i} className={cn("flex min-w-0 flex-col", widgetSpan(w))}>
              <CardHeader className="items-center">
                <CardTitle className="truncate">{w.title || titleCase(w.type)}</CardTitle>
                {canEdit && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="-my-1 shrink-0 text-muted-foreground"
                        aria-label={`Options for ${w.title || "widget"}`}
                      >
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setDialog({ open: true, widget: w })}>
                        <Settings2 /> Edit widget
                      </DropdownMenuItem>
                      <DropdownMenuItem disabled={i === 0 || save.isPending} onSelect={() => move(i, -1)}>
                        <ArrowLeftToLine /> Move earlier
                      </DropdownMenuItem>
                      <DropdownMenuItem disabled={i === widgets.length - 1 || save.isPending} onSelect={() => move(i, 1)}>
                        <ArrowRightToLine /> Move later
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive"
                        disabled={save.isPending}
                        onSelect={() => commit(widgets.filter((x) => x !== w))}
                      >
                        <Trash2 /> Remove
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </CardHeader>
              <CardContent className="min-w-0 flex-1">
                <WidgetView widget={w} />
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <WidgetDialog
        open={dialog.open}
        onOpenChange={(o) => setDialog((s) => ({ ...s, open: o }))}
        initial={dialog.widget}
        pending={save.isPending}
        error={save.error}
        onSave={(w) => {
          const exists = widgets.some((x) => x.id === w.id);
          commit(exists ? widgets.map((x) => (x.id === w.id ? w : x)) : [...widgets, w]);
        }}
      />
      <NameDialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        title="Rename dashboard"
        initial={d.name}
        submitLabel="Save"
        onSubmit={(n) => commit(widgets, n)}
        pending={save.isPending}
        error={save.error}
      />
    </div>
  );
}
