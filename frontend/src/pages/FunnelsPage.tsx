import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, FolderOpen, Play, Plus, Save, Trash2, X } from "lucide-react";
import { analyticsApi, projectApi } from "@/api/endpoints";
import { errorMessage } from "@/api/client";
import type { FunnelBreakdown, FunnelRequest, FunnelResult, FunnelStep, Identity, SavedFunnel } from "@/api/types";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { hasRole, useProject, useWorkspace } from "@/hooks/useWorkspace";
import { PageHeader } from "@/components/common/PageHeader";
import { DataTable } from "@/components/common/DataTable";
import { KpiCard } from "@/components/common/KpiCard";
import { EmptyState, ErrorState, LoadingChart, LoadingRows } from "@/components/common/StateViews";
import { FunnelChart } from "@/components/charts/FunnelChart";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/ui/select";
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
import { fmtDuration, fmtInt, fmtPct, fmtRelative, titleCase } from "@/lib/format";
import { uid } from "@/lib/utils";

interface DraftStep extends FunnelStep {
  _id: string;
}

const newStep = (s?: Partial<FunnelStep>): DraftStep => ({ _id: uid(), event: s?.event ?? "", path: s?.path ?? "", label: s?.label ?? "" });

function cleanSteps(steps: DraftStep[]): FunnelStep[] {
  return steps
    .filter((s) => s.event.trim())
    .map((s) => {
      const out: FunnelStep = { event: s.event.trim() };
      if (s.path?.trim()) out.path = s.path.trim();
      if (s.label?.trim()) out.label = s.label.trim();
      return out;
    });
}

export default function FunnelsPage() {
  const project = useProject();
  const { from, to, orgRole } = useWorkspace();
  const qc = useQueryClient();
  const canSave = hasRole(orgRole, "member");

  const [steps, setSteps] = useState<DraftStep[]>([newStep({ event: "$pageview" }), newStep()]);
  const [windowDays, setWindowDays] = useState(7);
  const [breakdown, setBreakdown] = useState<FunnelBreakdown | "none">("none");
  const [identity, setIdentity] = useState<Identity>("visitor");
  const [name, setName] = useState("");
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [request, setRequest] = useState<Omit<FunnelRequest, "date_from" | "date_to"> | null>(null);

  const eventsQ = useScopedQuery("events", analyticsApi.events);
  const eventNames = useMemo(() => {
    const s = new Set<string>(["$pageview"]);
    for (const e of eventsQ.data?.events ?? []) s.add(e.event);
    return [...s];
  }, [eventsQ.data]);

  const resultQ = useQuery({
    queryKey: ["analytics", "funnel", project.id, from, to, request],
    queryFn: () => analyticsApi.computeFunnel({ ...request!, date_from: from, date_to: to }),
    enabled: !!request,
  });

  const savedKey = ["funnels", project.id];
  const savedQ = useQuery({ queryKey: savedKey, queryFn: () => projectApi.funnels(project.id) });

  const valid = cleanSteps(steps).length >= 2;
  const compute = () => {
    const clean = cleanSteps(steps);
    if (clean.length < 2) return;
    setRequest({
      project_id: project.id,
      steps: clean,
      window_days: windowDays,
      identity,
      ...(breakdown !== "none" ? { breakdown } : {}),
    });
  };

  const save = useMutation({
    mutationFn: (asNew: boolean) => {
      const body = { name: name.trim(), steps: cleanSteps(steps), window_days: windowDays };
      return !asNew && loadedId ? projectApi.updateFunnel(project.id, loadedId, body) : projectApi.createFunnel(project.id, body);
    },
    onSuccess: (f) => {
      if (f?.id) setLoadedId(f.id);
      void qc.invalidateQueries({ queryKey: savedKey });
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => projectApi.deleteFunnel(project.id, id),
    onSuccess: (_, id) => {
      if (id === loadedId) setLoadedId(null);
      void qc.invalidateQueries({ queryKey: savedKey });
    },
  });

  const load = (f: SavedFunnel) => {
    const st = (f.steps ?? []).map((s) => newStep(s));
    setSteps(st.length ? st : [newStep(), newStep()]);
    setWindowDays(f.window_days || 7);
    setName(f.name);
    setLoadedId(f.id);
    const clean = cleanSteps(st);
    if (clean.length >= 2) setRequest({ project_id: project.id, steps: clean, window_days: f.window_days || 7, identity, ...(breakdown !== "none" ? { breakdown } : {}) });
  };

  const move = (i: number, d: -1 | 1) =>
    setSteps((s) => {
      const j = i + d;
      if (j < 0 || j >= s.length) return s;
      const n = [...s];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
  const update = (i: number, patch: Partial<FunnelStep>) => setSteps((s) => s.map((x, idx) => (idx === i ? { ...x, ...patch } : x)));

  const r = resultQ.data;
  const lastStep = r?.steps?.[r.steps.length - 1];
  const stepCount = r?.steps?.length ?? 0;

  return (
    <div>
      <PageHeader title="Funnels" description="Measure how visitors progress through a sequence of events or pages." />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Funnel builder</CardTitle>
              <CardDescription>Use $pageview with a path to match pages; paths support a trailing * wildcard.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <datalist id="funnel-events">
              {eventNames.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            <ol className="space-y-2">
              {steps.map((s, i) => (
                <li key={s._id} className="grid grid-cols-[28px_1fr_auto] items-start gap-2 rounded-md border bg-muted/30 p-2">
                  <span className="mt-1 flex size-6 items-center justify-center rounded-full bg-primary/12 text-[11px] font-semibold text-primary">{i + 1}</span>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <Input aria-label={`Step ${i + 1} event`} list="funnel-events" placeholder="Event (e.g. $pageview)" value={s.event} onChange={(e) => update(i, { event: e.target.value })} />
                    <Input aria-label={`Step ${i + 1} path`} placeholder="Path (optional)" value={s.path ?? ""} onChange={(e) => update(i, { path: e.target.value })} className="font-mono text-xs" />
                    <Input aria-label={`Step ${i + 1} label`} placeholder="Label (optional)" value={s.label ?? ""} onChange={(e) => update(i, { label: e.target.value })} />
                  </div>
                  <div className="flex gap-0.5">
                    <Button variant="ghost" size="icon-sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move step up">
                      <ArrowUp />
                    </Button>
                    <Button variant="ghost" size="icon-sm" onClick={() => move(i, 1)} disabled={i === steps.length - 1} aria-label="Move step down">
                      <ArrowDown />
                    </Button>
                    <Button variant="ghost" size="icon-sm" onClick={() => setSteps((x) => x.filter((_, idx) => idx !== i))} disabled={steps.length <= 2} aria-label="Remove step">
                      <X />
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
            <Button variant="outline" size="sm" onClick={() => setSteps((s) => [...s, newStep()])} disabled={steps.length >= 10}>
              <Plus /> Add step
            </Button>
            <div className="grid gap-3 border-t pt-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="f-window">Conversion window (days)</Label>
                <Input id="f-window" type="number" min={1} max={90} value={windowDays} onChange={(e) => setWindowDays(Math.max(1, Math.min(90, Number(e.target.value) || 1)))} />
              </div>
              <div className="space-y-1">
                <Label>Breakdown</Label>
                <SimpleSelect<FunnelBreakdown | "none">
                  ariaLabel="Breakdown"
                  value={breakdown}
                  onValueChange={setBreakdown}
                  options={[
                    { value: "none", label: "No breakdown" },
                    { value: "device_type", label: "Device type" },
                    { value: "browser", label: "Browser" },
                    { value: "channel", label: "Channel" },
                    { value: "country", label: "Country" },
                  ]}
                />
              </div>
              <div className="space-y-1">
                <Label>Count by</Label>
                <SimpleSelect<Identity>
                  ariaLabel="Identity"
                  value={identity}
                  onValueChange={setIdentity}
                  options={[
                    { value: "visitor", label: "Visitors (device/browser)" },
                    { value: "user", label: "Identified users" },
                  ]}
                />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Uses the selected date range. Global filters are not part of the funnel API and are not applied here.
            </p>
            <div className="flex flex-wrap items-end gap-2 border-t pt-3">
              <Button onClick={compute} disabled={!valid} loading={resultQ.isFetching}>
                <Play /> Calculate funnel
              </Button>
              <div className="flex-1" />
              {canSave && (
                <>
                  <Input className="w-52" placeholder="Funnel name" aria-label="Funnel name" value={name} onChange={(e) => setName(e.target.value)} />
                  {loadedId && (
                    <Button variant="outline" onClick={() => save.mutate(false)} disabled={!name.trim() || !valid} loading={save.isPending && save.variables === false}>
                      <Save /> Update
                    </Button>
                  )}
                  <Button variant="outline" onClick={() => save.mutate(true)} disabled={!name.trim() || !valid} loading={save.isPending && save.variables === true}>
                    <Save /> {loadedId ? "Save as new" : "Save funnel"}
                  </Button>
                </>
              )}
            </div>
            <FormError message={save.isError ? errorMessage(save.error) : null} />
          </CardContent>
        </Card>

        <Card className="flex max-h-[640px] flex-col">
          <CardHeader>
            <CardTitle>Saved funnels</CardTitle>
          </CardHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
            {savedQ.isPending ? (
              <LoadingRows rows={4} className="px-2" />
            ) : savedQ.isError ? (
              <ErrorState error={savedQ.error} onRetry={() => savedQ.refetch()} compact />
            ) : (savedQ.data ?? []).length === 0 ? (
              <EmptyState compact title="No saved funnels" description="Build a funnel and save it to reuse it in dashboards." />
            ) : (
              <ul className="space-y-1">
                {(savedQ.data ?? []).map((f) => (
                  <li key={f.id} className={`group flex items-center gap-1 rounded-md px-2 py-1.5 hover:bg-muted ${f.id === loadedId ? "bg-accent" : ""}`}>
                    <button type="button" className="min-w-0 flex-1 cursor-pointer text-left" onClick={() => load(f)}>
                      <div className="truncate text-[13px] font-medium">{f.name}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {(f.steps ?? []).length} steps · {f.window_days}d window{f.updated_at || f.created_at ? ` · ${fmtRelative(f.updated_at ?? f.created_at)}` : ""}
                      </div>
                    </button>
                    <Button variant="ghost" size="icon-sm" onClick={() => load(f)} aria-label={`Load ${f.name}`}>
                      <FolderOpen />
                    </Button>
                    {canSave && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={`Delete ${f.name}`}>
                            <Trash2 />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Delete funnel “{f.name}”?</AlertDialogTitle>
                            <AlertDialogDescription>Dashboard widgets that use it will stop rendering.</AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction onClick={() => remove.mutate(f.id)}>Delete</AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>

      {/* Results */}
      {!request ? (
        <Card className="mt-4">
          <EmptyState title="Define at least two steps and calculate" description="Results use real events from the selected date range." />
        </Card>
      ) : resultQ.isPending ? (
        <Card className="mt-4 p-4">
          <LoadingChart height={280} />
        </Card>
      ) : resultQ.isError ? (
        <Card className="mt-4">
          <ErrorState error={resultQ.error} onRetry={() => resultQ.refetch()} />
        </Card>
      ) : r ? (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <KpiCard label={identity === "user" ? "Users entered" : "Visitors entered"} value={fmtInt(r.total_entered)} />
            <KpiCard label="Completed" value={fmtInt(lastStep?.count)} />
            <KpiCard label="Overall conversion" value={fmtPct(lastStep?.conversion_from_start)} />
            <KpiCard
              label="Median time to convert"
              value={fmtDuration((r.steps ?? []).reduce<number | null>((acc, s) => (s.median_time_from_prev_s === null || s.median_time_from_prev_s === undefined ? acc : (acc ?? 0) + s.median_time_from_prev_s), null))}
              hint="Sum of median step-to-step times"
            />
          </div>
          <Card className="mt-4">
            <CardHeader>
              <div>
                <CardTitle>Conversion by step</CardTitle>
                <CardDescription>Solid: reached the step · faded: dropped off before it · label: conversion from first step</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              {r.total_entered === 0 ? (
                <EmptyState compact title="Nobody entered this funnel in the period" description="Check the first step's event name and path." />
              ) : (
                <FunnelChart result={r} />
              )}
            </CardContent>
          </Card>
          <DataTable
            className="mt-4"
            title="Step details"
            exportName="funnel-steps"
            rows={r.steps}
            rowKey={(s) => String(s.index)}
            manualSort
            columns={[
              { key: "index", header: "#", value: (s) => s.index + 1 },
              { key: "label", header: "Step" },
              { key: "count", header: "Reached", align: "right", bar: true, cell: (s) => fmtInt(s.count) },
              ...(r.previous?.steps?.length
                ? [
                    {
                      key: "previous",
                      header: "Prev. period",
                      align: "right" as const,
                      value: (s: FunnelResult["steps"][number]) => r.previous?.steps?.[s.index]?.count ?? null,
                      cell: (s: FunnelResult["steps"][number]) => fmtInt(r.previous?.steps?.[s.index]?.count),
                    },
                  ]
                : []),
              { key: "conversion_from_start", header: "From start", align: "right", cell: (s) => fmtPct(s.conversion_from_start) },
              { key: "conversion_from_prev", header: "From previous", align: "right", cell: (s) => (s.index === 0 ? "—" : fmtPct(s.conversion_from_prev)) },
              { key: "dropoff", header: "Drop-off", align: "right", cell: (s) => (s.index === 0 ? "—" : fmtInt(s.dropoff)) },
              { key: "median_time_from_prev_s", header: "Median time", align: "right", cell: (s) => (s.index === 0 ? "—" : fmtDuration(s.median_time_from_prev_s)) },
            ]}
          />
          {request.breakdown && (
            <DataTable
              className="mt-4"
              title={`Breakdown by ${titleCase(request.breakdown)}`}
              exportName={`funnel-breakdown-${request.breakdown}`}
              rows={r.breakdown}
              rowKey={(b, i) => `${b.value}-${i}`}
              initialSort={{ key: "step0", dir: "desc" }}
              emptyTitle="No breakdown values"
              columns={[
                { key: "value", header: titleCase(request.breakdown), cell: (b) => b.value || "Unknown" },
                ...Array.from({ length: stepCount }).map((_, i) => ({
                  key: `step${i}`,
                  header: r.steps[i]?.label || `Step ${i + 1}`,
                  align: "right" as const,
                  value: (b: FunnelResult["breakdown"][number]) => b.counts?.[i] ?? null,
                  cell: (b: FunnelResult["breakdown"][number]) => fmtInt(b.counts?.[i]),
                })),
                { key: "conversion", header: "Conversion", align: "right", cell: (b) => fmtPct(b.conversion) },
              ]}
            />
          )}
        </>
      ) : null}
    </div>
  );
}
