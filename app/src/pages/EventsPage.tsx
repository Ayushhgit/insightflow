import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Target, Trash2, X } from "lucide-react";
import { analyticsApi, projectApi } from "@/api/endpoints";
import { errorMessage } from "@/api/client";
import type { EventDefinition, EventListRow } from "@/api/types";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { useTerms } from "@/hooks/useTerms";
import { hasRole, useProject, useWorkspace } from "@/hooks/useWorkspace";
import { PageHeader } from "@/components/common/PageHeader";
import { DataTable } from "@/components/common/DataTable";
import { BarList } from "@/components/common/BarList";
import { KpiStrip } from "@/components/common/KpiCard";
import { EmptyState, ErrorState, LoadingChart, LoadingRows } from "@/components/common/StateViews";
import { TimeseriesChart } from "@/components/charts/TimeseriesChart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SimpleSelect } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { FormError } from "./auth/AuthLayout";
import { eventTitle, fmtCompact, fmtDateTime, fmtInt, fmtRelative, isBuiltinEvent, titleCase, visitorLabel } from "@/lib/format";

function propValue(v: unknown): string {
  if (v === null || v === undefined || v === "") return "(empty)";
  if (typeof v === "object")
    return Array.isArray(v)
      ? v.map(propValue).join(", ")
      : Object.entries(v as Record<string, unknown>)
          .map(([k, x]) => `${k}: ${propValue(x)}`)
          .join(", ");
  return String(v);
}

/** Event properties as readable key/value pairs instead of JSON. */
function PropList({ props, max = 4 }: { props: Record<string, unknown> | null; max?: number }) {
  const entries = Object.entries(props ?? {});
  if (!entries.length) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-[13px]">
      {entries.slice(0, max).map(([k, v]) => (
        <span key={k} className="max-w-64 truncate">
          <span className="text-muted-foreground">{titleCase(k)}</span> {propValue(v)}
        </span>
      ))}
      {entries.length > max && <span className="text-muted-foreground">+{entries.length - max} more</span>}
    </span>
  );
}

function EventDetail({ event, onClose }: { event: string; onClose: () => void }) {
  const { href } = useWorkspace();
  const t = useTerms();
  const q = useScopedQuery("event-detail", (s) => analyticsApi.event(s, event), [event]);
  const d = q.data;
  const [propKey, setPropKey] = useState<string | null>(null);
  const props = d?.properties ?? [];
  const activeKey = propKey ?? props[0]?.key ?? null;
  const activeProp = props.find((p) => p.key === activeKey);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [event]);

  return (
    <section ref={ref} className="mb-10 scroll-mt-6 rounded-lg bg-accent/40 p-4 ring-1 ring-primary/25 sm:p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[19px] font-semibold leading-snug">{eventTitle(event, t.kind)}</h2>
          <p className="text-[13.5px] text-muted-foreground">
            {isBuiltinEvent(event) ? (
              "Tracked automatically"
            ) : (
              <>
                Sent by your {t.site} as <code className="font-mono text-[12.5px]">{event}</code>
              </>
            )}
          </p>
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close event details">
          <X />
        </Button>
      </div>
      {q.isError && !d ? (
        <Card>
          <ErrorState error={q.error} onRetry={() => q.refetch()} compact />
        </Card>
      ) : (
        <>
          <KpiStrip
            size="sm"
            loading={q.isPending}
            items={[
              { key: "total", label: "Times it happened", value: fmtInt(d?.total) },
              { key: "visitors", label: `${t.Visitors} who did it`, value: fmtInt(d?.visitors) },
            ]}
          />
          <Card className="mt-4">
            <div className="grid gap-8 p-5 lg:grid-cols-[1.5fr_1fr]">
              <div>
                <h3 className="mb-3 text-[14px] font-semibold">Over time</h3>
                {q.isPending ? (
                  <LoadingChart height={220} />
                ) : (d?.timeseries ?? []).length === 0 ? (
                  <EmptyState compact title="It didn't happen in this period" />
                ) : (
                  <TimeseriesChart
                    height={220}
                    data={(d?.timeseries ?? []) as unknown as Record<string, unknown>[]}
                    series={[
                      { key: "count", label: "Times" },
                      { key: "visitors", label: t.Visitors },
                    ]}
                  />
                )}
              </div>
              <div>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-[14px] font-semibold">Details sent with it</h3>
                  {props.length > 1 && (
                    <SimpleSelect
                      ariaLabel="Detail"
                      className="w-44"
                      value={activeKey ?? undefined}
                      onValueChange={setPropKey}
                      options={props.map((p) => ({ value: p.key, label: titleCase(p.key) }))}
                    />
                  )}
                </div>
                {props.length === 1 && <p className="mb-1 text-[13px] text-muted-foreground">{titleCase(props[0].key)}</p>}
                {q.isPending ? (
                  <LoadingRows rows={5} />
                ) : !activeProp ? (
                  <p className="text-[13.5px] text-muted-foreground">No extra details are sent with this event.</p>
                ) : (
                  <BarList
                    items={activeProp.values.slice(0, 10).map((v, i) => ({
                      key: `${i}`,
                      label: propValue(v.value),
                      value: v.count,
                    }))}
                  />
                )}
              </div>
            </div>
          </Card>
          <DataTable
            className="mt-4"
            title="Latest occurrences"
            exportName={`event-${event}-recent`}
            rows={d?.recent}
            loading={q.isPending}
            rowKey={(r, i) => `${r.session_id}-${i}`}
            columns={[
              {
                key: "timestamp",
                header: "When",
                value: (r) => String(r.timestamp),
                cell: (r) => <span className="whitespace-nowrap">{fmtDateTime(r.timestamp)}</span>,
              },
              { key: "path", header: t.Page, cell: (r) => <span className="font-medium">{r.path ? t.pageName(r.path) : "—"}</span> },
              {
                key: "visitor_id",
                header: t.Visitor,
                value: (r) => r.visitor_id,
                cell: (r) => <span className="whitespace-nowrap">{visitorLabel(r.visitor_id, null, t.kind)}</span>,
              },
              {
                key: "props",
                header: "Details",
                value: (r) => (r.props ? JSON.stringify(r.props) : ""),
                cell: (r) => <PropList props={r.props} />,
              },
              {
                key: "session_id",
                header: "",
                sortable: false,
                cell: (r) => (
                  <Link
                    className="whitespace-nowrap text-[13px] font-medium text-primary hover:underline"
                    to={href(`/sessions/${encodeURIComponent(r.session_id)}`)}
                  >
                    Open {t.visit}
                  </Link>
                ),
              },
            ]}
          />
        </>
      )}
    </section>
  );
}

function Definitions({ eventNames }: { eventNames: string[] }) {
  const t = useTerms();
  const project = useProject();
  const { orgRole } = useWorkspace();
  const qc = useQueryClient();
  const canEdit = hasRole(orgRole, "member");
  const key = ["event-definitions", project.id];
  const defsQ = useQuery({ queryKey: key, queryFn: () => projectApi.eventDefinitions(project.id) });
  const [form, setForm] = useState({ name: "", display_name: "", description: "", is_conversion: false });

  const create = useMutation({
    mutationFn: () =>
      projectApi.createEventDefinition(project.id, {
        name: form.name.trim(),
        display_name: form.display_name.trim() || undefined,
        description: form.description.trim() || undefined,
        is_conversion: form.is_conversion,
      }),
    onSuccess: () => {
      setForm({ name: "", display_name: "", description: "", is_conversion: false });
      void qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: ["analytics"] });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => projectApi.deleteEventDefinition(project.id, id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: key }),
  });
  // The contract has no PATCH for definitions: toggling = delete + recreate.
  const toggle = useMutation({
    mutationFn: async (d: EventDefinition) => {
      await projectApi.deleteEventDefinition(project.id, d.id);
      const body = {
        name: d.name,
        display_name: d.display_name ?? undefined,
        description: d.description ?? undefined,
        is_conversion: !d.is_conversion,
      };
      try {
        return await projectApi.createEventDefinition(project.id, body);
      } catch (e) {
        await projectApi.createEventDefinition(project.id, { ...body, is_conversion: d.is_conversion }).catch(() => undefined);
        throw e;
      }
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: key });
      void qc.invalidateQueries({ queryKey: ["analytics"] });
    },
  });

  const mutationError = create.error ?? remove.error ?? toggle.error;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[1fr_340px]">
      <DataTable
        title="Named events"
        description="Give events a readable name and choose which ones count as conversions."
        exportName="event-definitions"
        rows={defsQ.data}
        loading={defsQ.isPending}
        error={defsQ.error}
        onRetry={() => defsQ.refetch()}
        rowKey={(r) => r.id}
        emptyTitle="No named events yet"
        emptyDescription="Add one on the right to rename an event or count it as a conversion."
        columns={[
          {
            key: "name",
            header: "Event",
            cell: (r) => (
              <div>
                <div className="font-medium">{r.display_name || eventTitle(r.name, t.kind)}</div>
                <code className="font-mono text-[12px] text-muted-foreground">{r.name}</code>
              </div>
            ),
          },
          {
            key: "description",
            header: "Description",
            cell: (r) => <span className="text-[13px] text-muted-foreground">{r.description || "—"}</span>,
          },
          {
            key: "is_conversion",
            header: "Conversion",
            value: (r) => (r.is_conversion ? "yes" : "no"),
            cell: (r) => (
              <Switch
                checked={r.is_conversion}
                disabled={!canEdit || toggle.isPending}
                onCheckedChange={() => toggle.mutate(r)}
                aria-label={`Mark ${r.name} as conversion`}
              />
            ),
          },
          {
            key: "actions",
            header: "",
            sortable: false,
            value: () => "",
            cell: (r) =>
              canEdit ? (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`Remove name for ${r.name}`}>
                      <Trash2 />
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Remove the name for “{r.name}”?</AlertDialogTitle>
                      <AlertDialogDescription>
                        The events themselves are kept. Only the name, description and conversion setting are removed.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={() => remove.mutate(r.id)}>Remove</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              ) : null,
          },
        ]}
      />
      <Card>
        <CardHeader>
          <CardTitle>Name an event</CardTitle>
        </CardHeader>
        <CardContent>
          {!canEdit ? (
            <p className="text-[13.5px] text-muted-foreground">Ask an admin or member to name events; viewers can't change them.</p>
          ) : (
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (form.name.trim()) create.mutate();
              }}
            >
              <FormError message={mutationError ? errorMessage(mutationError) : null} />
              <div className="space-y-1">
                <Label htmlFor="def-name">Event</Label>
                <Input
                  id="def-name"
                  list="def-events"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="signup_completed"
                />
                <datalist id="def-events">
                  {eventNames.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
              </div>
              <div className="space-y-1">
                <Label htmlFor="def-display">Readable name</Label>
                <Input
                  id="def-display"
                  value={form.display_name}
                  placeholder="Signed up"
                  onChange={(e) => setForm({ ...form, display_name: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="def-desc">Description</Label>
                <Textarea id="def-desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </div>
              <div className="flex items-center gap-2">
                <Switch id="def-conv" checked={form.is_conversion} onCheckedChange={(v) => setForm({ ...form, is_conversion: v })} />
                <Label htmlFor="def-conv">Count it as a conversion</Label>
              </div>
              <Button type="submit" className="w-full" loading={create.isPending} disabled={!form.name.trim()}>
                <Plus /> Save name
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

const NOISE = new Set(["$mousemove", "$engagement"]);

function EventTable({
  title,
  description,
  rows,
  loading,
  error,
  onRetry,
  selected,
  onSelect,
  conversions,
  emptyTitle,
  emptyDescription,
  exportName,
}: {
  title: string;
  description: string;
  rows: EventListRow[] | undefined;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  selected: string | null;
  onSelect: (e: string) => void;
  conversions: Set<string>;
  emptyTitle: string;
  emptyDescription: string;
  exportName: string;
}) {
  const t = useTerms();
  return (
    <DataTable
      title={title}
      description={description}
      exportName={exportName}
      rows={rows}
      loading={loading}
      error={error}
      onRetry={onRetry}
      rowKey={(r) => r.event}
      selectedKey={selected}
      pageSize={15}
      initialSort={{ key: "count", dir: "desc" }}
      onRowClick={(r) => onSelect(r.event)}
      rowLabel={(r) => `Show details for ${eventTitle(r.event, t.kind)}`}
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      columns={[
        {
          key: "event",
          header: "Event",
          value: (r) => eventTitle(r.event, t.kind),
          cell: (r) => (
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-medium">{eventTitle(r.event, t.kind)}</span>
              {r.is_custom && eventTitle(r.event, t.kind) !== r.event && (
                <code className="font-mono text-[12px] text-muted-foreground max-sm:hidden">{r.event}</code>
              )}
              {conversions.has(r.event) && (
                <Badge variant="success">
                  <Target /> Conversion
                </Badge>
              )}
            </span>
          ),
        },
        { key: "count", header: "Times", align: "right", bar: true, cell: (r) => fmtInt(r.count) },
        { key: "visitors", header: t.Visitors, align: "right", cell: (r) => fmtCompact(r.visitors) },
        {
          key: "last_seen",
          header: "Last seen",
          align: "right",
          className: "max-sm:hidden",
          value: (r) => String(r.last_seen ?? ""),
          cell: (r) => <span className="whitespace-nowrap text-muted-foreground">{fmtRelative(r.last_seen)}</span>,
        },
      ]}
    />
  );
}

export default function EventsPage() {
  const project = useProject();
  const t = useTerms();
  const isApp = t.kind === "app";
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "definitions" ? "definitions" : "events";
  const selected = params.get("event");
  const q = useScopedQuery("events", analyticsApi.events);
  const defsQ = useQuery({ queryKey: ["event-definitions", project.id], queryFn: () => projectApi.eventDefinitions(project.id) });
  const conversions = useMemo(() => {
    const s = new Set<string>(project.settings?.conversion_events ?? []);
    for (const d of defsQ.data ?? []) if (d.is_conversion) s.add(d.name);
    return s;
  }, [defsQ.data, project.settings]);
  const all = q.data?.events;
  const custom = useMemo(() => all?.filter((e) => e.is_custom), [all]);
  const automatic = useMemo(() => all?.filter((e) => !e.is_custom && !NOISE.has(e.event)), [all]);
  const set = (k: string, v: string | null) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      if (v === null) n.delete(k);
      else n.set(k, v);
      return n;
    });

  return (
    <div>
      <PageHeader
        title="Events"
        description={`What ${t.visitors} do ${isApp ? "in your app" : "on your site"}: actions your ${t.site} reports, and ones tracked automatically.`}
      />
      <Tabs value={tab} onValueChange={(v) => set("tab", v)}>
        <TabsList>
          <TabsTrigger value="events">Activity</TabsTrigger>
          <TabsTrigger value="definitions">Names and conversions</TabsTrigger>
        </TabsList>
        <TabsContent value="events" className="mt-5">
          {selected && <EventDetail key={selected} event={selected} onClose={() => set("event", null)} />}
          <EventTable
            title="Your events"
            description={`Sent by your ${t.site}'s code, e.g. InsightFlow.track("signup_completed")`}
            exportName="custom-events"
            rows={custom}
            loading={q.isPending}
            error={q.error}
            onRetry={() => q.refetch()}
            selected={selected}
            onSelect={(e) => set("event", e)}
            conversions={conversions}
            emptyTitle={`Your ${t.site} hasn't sent any events yet`}
            emptyDescription={'Call InsightFlow.track("event_name") when something important happens, like a signup or a purchase.'}
          />
          <div className="h-4" />
          <EventTable
            title="Tracked automatically"
            description={
              isApp
                ? "Taps, errors, screens and app starts, captured without any code"
                : "Clicks, forms, errors and page activity, captured without any code"
            }
            exportName="automatic-events"
            rows={automatic}
            loading={q.isPending}
            error={q.error}
            onRetry={() => q.refetch()}
            selected={selected}
            onSelect={(e) => set("event", e)}
            conversions={conversions}
            emptyTitle="No activity in this period"
            emptyDescription="Try a longer date range or remove filters."
          />
        </TabsContent>
        <TabsContent value="definitions" className="mt-5">
          <Definitions eventNames={(q.data?.events ?? []).map((e) => e.event)} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
