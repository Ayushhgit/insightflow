import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Target, Trash2, X } from "lucide-react";
import { analyticsApi, projectApi } from "@/api/endpoints";
import { errorMessage } from "@/api/client";
import type { EventDefinition } from "@/api/types";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { hasRole, useProject, useWorkspace } from "@/hooks/useWorkspace";
import { PageHeader } from "@/components/common/PageHeader";
import { DataTable } from "@/components/common/DataTable";
import { BarList } from "@/components/common/BarList";
import { KpiCard } from "@/components/common/KpiCard";
import { EmptyState, ErrorState, LoadingChart, LoadingRows } from "@/components/common/StateViews";
import { TimeseriesChart } from "@/components/charts/TimeseriesChart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { fmtCompact, fmtDateTime, fmtInt, fmtRelative } from "@/lib/format";

function EventDetail({ event, onClose }: { event: string; onClose: () => void }) {
  const { href } = useWorkspace();
  const q = useScopedQuery("event-detail", (s) => analyticsApi.event(s, event), [event]);
  const d = q.data;
  const [propKey, setPropKey] = useState<string | null>(null);
  const props = d?.properties ?? [];
  const activeKey = propKey ?? props[0]?.key ?? null;
  const activeProp = props.find((p) => p.key === activeKey);

  return (
    <Card className="mt-4">
      <CardHeader className="items-center">
        <div>
          <CardTitle className="font-mono">{event}</CardTitle>
          <CardDescription>Event detail for the selected period</CardDescription>
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close event detail">
          <X />
        </Button>
      </CardHeader>
      <CardContent>
        {q.isError && !d ? (
          <ErrorState error={q.error} onRetry={() => q.refetch()} compact />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 md:w-1/2">
              <KpiCard label="Total occurrences" loading={q.isPending} value={fmtInt(d?.total)} />
              <KpiCard label="Unique visitors" loading={q.isPending} value={fmtInt(d?.visitors)} />
            </div>
            <div className="mt-4 grid gap-4 lg:grid-cols-[1.5fr_1fr]">
              <div>
                <div className="mb-2 text-xs font-medium text-muted-foreground">Over time</div>
                {q.isPending ? (
                  <LoadingChart height={220} />
                ) : (d?.timeseries ?? []).length === 0 ? (
                  <EmptyState compact title="No occurrences in this period" />
                ) : (
                  <TimeseriesChart
                    height={220}
                    data={(d?.timeseries ?? []) as unknown as Record<string, unknown>[]}
                    series={[
                      { key: "count", label: "Count" },
                      { key: "visitors", label: "Visitors" },
                    ]}
                  />
                )}
              </div>
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Property breakdown</span>
                  {props.length > 0 && (
                    <SimpleSelect
                      ariaLabel="Property"
                      className="h-7 w-44 text-xs"
                      value={activeKey ?? undefined}
                      onValueChange={setPropKey}
                      options={props.map((p) => ({ value: p.key, label: p.key }))}
                    />
                  )}
                </div>
                {q.isPending ? (
                  <LoadingRows rows={5} />
                ) : !activeProp ? (
                  <EmptyState compact title="No properties" description="This event was sent without properties." />
                ) : (
                  <BarList
                    items={activeProp.values.slice(0, 12).map((v, i) => ({
                      key: `${i}`,
                      label: <span className="font-mono text-xs">{typeof v.value === "object" ? JSON.stringify(v.value) : String(v.value ?? "(empty)")}</span>,
                      value: v.count,
                    }))}
                  />
                )}
              </div>
            </div>
            <DataTable
              className="mt-4"
              title="Recent occurrences"
              exportName={`event-${event}-recent`}
              rows={d?.recent}
              loading={q.isPending}
              rowKey={(r, i) => `${r.session_id}-${i}`}
              columns={[
                { key: "timestamp", header: "Time", value: (r) => String(r.timestamp), cell: (r) => fmtDateTime(r.timestamp) },
                { key: "path", header: "Page", cell: (r) => <span className="font-mono text-xs">{r.path ?? "—"}</span> },
                { key: "visitor_id", header: "Visitor", cell: (r) => <span className="font-mono text-[11px]">{r.visitor_id}</span> },
                {
                  key: "props",
                  header: "Properties",
                  value: (r) => (r.props ? JSON.stringify(r.props) : ""),
                  cell: (r) => <span className="line-clamp-1 max-w-80 font-mono text-[11px] text-muted-foreground">{r.props ? JSON.stringify(r.props) : "—"}</span>,
                },
                {
                  key: "session_id",
                  header: "Session",
                  cell: (r) => (
                    <Link className="text-xs text-primary hover:underline" to={href(`/sessions/${encodeURIComponent(r.session_id)}`)}>
                      Open
                    </Link>
                  ),
                },
              ]}
            />
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Definitions({ eventNames }: { eventNames: string[] }) {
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
    <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <DataTable
        title="Event definitions"
        description="Name and describe events; mark the ones that count as conversions."
        exportName="event-definitions"
        rows={defsQ.data}
        loading={defsQ.isPending}
        error={defsQ.error}
        onRetry={() => defsQ.refetch()}
        rowKey={(r) => r.id}
        emptyTitle="No definitions yet"
        emptyDescription="Create one to label an event or mark it as a conversion."
        columns={[
          {
            key: "name",
            header: "Event",
            cell: (r) => (
              <div>
                <div className="font-mono text-xs">{r.name}</div>
                {r.display_name && <div className="text-[11px] text-muted-foreground">{r.display_name}</div>}
              </div>
            ),
          },
          { key: "description", header: "Description", cell: (r) => <span className="text-xs text-muted-foreground">{r.description || "—"}</span> },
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
                    <Button variant="ghost" size="icon-sm" aria-label={`Delete definition ${r.name}`}>
                      <Trash2 />
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete definition “{r.name}”?</AlertDialogTitle>
                      <AlertDialogDescription>Raw event data is kept; only the definition and its conversion flag are removed.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={() => remove.mutate(r.id)}>Delete</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              ) : null,
          },
        ]}
      />
      <Card>
        <CardHeader>
          <CardTitle>New definition</CardTitle>
        </CardHeader>
        <CardContent>
          {!canEdit ? (
            <p className="text-xs text-muted-foreground">Viewers can't create definitions.</p>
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
                <Label htmlFor="def-name">Event name</Label>
                <Input id="def-name" list="def-events" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="signup_completed" />
                <datalist id="def-events">
                  {eventNames.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
              </div>
              <div className="space-y-1">
                <Label htmlFor="def-display">Display name</Label>
                <Input id="def-display" value={form.display_name} onChange={(e) => setForm({ ...form, display_name: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="def-desc">Description</Label>
                <Textarea id="def-desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </div>
              <div className="flex items-center gap-2">
                <Switch id="def-conv" checked={form.is_conversion} onCheckedChange={(v) => setForm({ ...form, is_conversion: v })} />
                <Label htmlFor="def-conv">Counts as conversion</Label>
              </div>
              <Button type="submit" className="w-full" loading={create.isPending} disabled={!form.name.trim()}>
                <Plus /> Create definition
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function EventsPage() {
  const project = useProject();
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
  const set = (k: string, v: string | null) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      if (v === null) n.delete(k);
      else n.set(k, v);
      return n;
    });

  return (
    <div>
      <PageHeader title="Events" description="Auto-captured and custom events, their properties and definitions." />
      <Tabs value={tab} onValueChange={(v) => set("tab", v)}>
        <TabsList>
          <TabsTrigger value="events">All events</TabsTrigger>
          <TabsTrigger value="definitions">Definitions</TabsTrigger>
        </TabsList>
        <TabsContent value="events">
          <DataTable
            title="Events"
            exportName="events"
            rows={q.data?.events}
            loading={q.isPending}
            error={q.error}
            onRetry={() => q.refetch()}
            rowKey={(r) => r.event}
            selectedKey={selected}
            pageSize={25}
            initialSort={{ key: "count", dir: "desc" }}
            onRowClick={(r) => set("event", r.event)}
            rowLabel={(r) => `Show details for ${r.event}`}
            emptyTitle="No events in this period"
            columns={[
              {
                key: "event",
                header: "Event",
                cell: (r) => (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="font-mono text-xs">{r.event}</span>
                    {r.is_custom ? <Badge variant="secondary">custom</Badge> : <Badge variant="outline">auto</Badge>}
                    {conversions.has(r.event) && (
                      <Badge>
                        <Target /> conversion
                      </Badge>
                    )}
                  </span>
                ),
              },
              { key: "count", header: "Count", align: "right", bar: true, cell: (r) => fmtInt(r.count) },
              { key: "visitors", header: "Visitors", align: "right", cell: (r) => fmtCompact(r.visitors) },
              { key: "last_seen", header: "Last seen", align: "right", value: (r) => String(r.last_seen ?? ""), cell: (r) => fmtRelative(r.last_seen) },
            ]}
          />
          {selected && <EventDetail key={selected} event={selected} onClose={() => set("event", null)} />}
        </TabsContent>
        <TabsContent value="definitions">
          <Definitions eventNames={(q.data?.events ?? []).map((e) => e.event)} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
