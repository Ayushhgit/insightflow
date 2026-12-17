import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowRight, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { analyticsApi, projectApi } from "@/api/endpoints";
import { errorMessage } from "@/api/client";
import type { FunnelBreakdown, FunnelRequest, FunnelResult, FunnelStep, Identity, SavedFunnel } from "@/api/types";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { useTerms } from "@/hooks/useTerms";
import { hasRole, useProject, useWorkspace } from "@/hooks/useWorkspace";
import { PageHeader, SectionTitle } from "@/components/common/PageHeader";
import { DataTable } from "@/components/common/DataTable";
import { KpiStrip } from "@/components/common/KpiCard";
import { EmptyState, ErrorState, LoadingChart, LoadingRows } from "@/components/common/StateViews";
import { FunnelChart, biggestDrop } from "@/components/charts/FunnelChart";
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
import { channelLabel, countryName, eventTitle, fmtDuration, fmtInt, fmtPct, fmtRelative, plural, titleCase } from "@/lib/format";
import type { Terms } from "@/lib/terms";
import { arr, cn, uid } from "@/lib/utils";

const PAGEVIEW = "$pageview";
/** Built-in events that make no sense as a funnel step (pages are picked as pages). */
const HIDDEN_EVENTS = new Set([PAGEVIEW, "$pageleave", "$mousemove", "$engagement", "$performance", "$web_vitals", "$app_background"]);

type StepKind = "page" | "event";
interface DraftStep {
  _id: string;
  kind: StepKind;
  /** Page path (kind=page) or event name (kind=event). */
  target: string;
  /** Optional page an event must happen on. */
  onPage: string;
  /** Name the person gave the step, kept only when it differs from the automatic one. */
  customLabel: string;
}

const pageName = (p: string, t: Terms) => (t.kind === "web" && p === "/" ? "Home page" : t.pageName(p));

function autoLabel(s: Pick<DraftStep, "kind" | "target" | "onPage">, t: Terms) {
  if (s.kind === "page") return s.target ? `${t.kind === "app" ? "Saw" : "Visited"} ${t.pagePhrase(s.target.trim())}` : "";
  if (!s.target) return "";
  return eventTitle(s.target, t.kind) + (s.onPage ? ` on ${t.kind === "app" ? t.pagePhrase(s.onPage.trim()) : pageName(s.onPage, t)}` : "");
}

const newStep = (s: Partial<DraftStep> = {}): DraftStep => ({ _id: uid(), kind: "page", target: "", onPage: "", customLabel: "", ...s });

function fromSaved(s: FunnelStep, t: Terms): DraftStep {
  const d =
    s.event === PAGEVIEW ? newStep({ kind: "page", target: s.path ?? "" }) : newStep({ kind: "event", target: s.event, onPage: s.path ?? "" });
  const legacyAuto = s.event === PAGEVIEW && s.path ? `Viewed ${s.path}` : null;
  if (s.label && s.label !== autoLabel(d, t) && s.label !== legacyAuto) d.customLabel = s.label;
  return d;
}

function toRequestSteps(steps: DraftStep[], t: Terms): FunnelStep[] {
  return steps
    .filter((s) => s.target.trim())
    .map((s) => {
      const label = s.customLabel.trim() || autoLabel(s, t);
      if (s.kind === "page") return { event: PAGEVIEW, path: s.target.trim(), label };
      const out: FunnelStep = { event: s.target.trim(), label };
      if (s.onPage.trim()) out.path = s.onPage.trim();
      return out;
    });
}

const breakdownLabels = (t: Terms): Record<FunnelBreakdown, string> => ({
  device_type: "Device",
  browser: t.kind === "app" ? "App version" : "Browser",
  channel: "Traffic source",
  country: "Country",
});

function breakdownValue(b: FunnelBreakdown, v: string) {
  if (!v) return "Unknown";
  if (b === "channel") return channelLabel(v);
  if (b === "country") return countryName(v);
  if (b === "device_type") return titleCase(v);
  return v;
}

function StepRow({
  step,
  index,
  count,
  pages,
  events,
  onChange,
  onMove,
  onRemove,
}: {
  step: DraftStep;
  index: number;
  count: number;
  pages: string[];
  events: string[];
  onChange: (patch: Partial<DraftStep>) => void;
  onMove: (d: -1 | 1) => void;
  onRemove: () => void;
}) {
  const t = useTerms();
  const isApp = t.kind === "app";
  const listId = `funnel-pages-${step._id}`;
  return (
    <li className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-start gap-3 py-3 first:pt-0 last:pb-0">
      <span className="mt-1.5 flex size-7 items-center justify-center rounded-full bg-secondary text-[13px] font-semibold tabular">{index + 1}</span>
      <div className="grid gap-2 sm:grid-cols-[180px_minmax(0,1fr)]">
        <SimpleSelect<StepKind>
          ariaLabel={`Step ${index + 1} type`}
          value={step.kind}
          onValueChange={(kind) => onChange({ kind, target: "", onPage: "" })}
          options={[
            { value: "page", label: isApp ? "Saw a screen" : "Visited a page" },
            { value: "event", label: "Did an action" },
          ]}
        />
        {step.kind === "page" ? (
          <div>
            <Input
              aria-label={`Step ${index + 1} ${t.page}`}
              list={listId}
              placeholder={`Choose or type a ${t.page}, e.g. ${isApp ? "Checkout" : "/pricing"}`}
              value={step.target && t.pageName(step.target)}
              onChange={(e) => onChange({ target: t.pagePath(e.target.value, pages) })}
            />
            <datalist id={listId}>
              {pages.map((p) => (
                <option key={p} value={t.pageName(p)}>
                  {pageName(p, t)}
                </option>
              ))}
            </datalist>
          </div>
        ) : events.length ? (
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <SimpleSelect
              ariaLabel={`Step ${index + 1} action`}
              placeholder="Choose an action"
              value={step.target || undefined}
              onValueChange={(target) => onChange({ target })}
              options={events.map((e) => ({ value: e, label: eventTitle(e, t.kind) }))}
            />
            <div>
              <Input
                aria-label={`Step ${index + 1} on ${t.page}`}
                list={listId}
                placeholder={`On any ${t.page}`}
                value={step.onPage && t.pageName(step.onPage)}
                onChange={(e) => onChange({ onPage: t.pagePath(e.target.value, pages) })}
              />
              <datalist id={listId}>
                {pages.map((p) => (
                  <option key={p} value={t.pageName(p)} />
                ))}
              </datalist>
            </div>
          </div>
        ) : (
          <Input
            aria-label={`Step ${index + 1} action`}
            placeholder={`Event name sent by your ${t.site}, e.g. signup_completed`}
            value={step.target}
            onChange={(e) => onChange({ target: e.target.value })}
          />
        )}
        {step.customLabel && (
          <div className="flex items-center gap-2 text-[13px] text-muted-foreground sm:col-span-2">
            Shown as <span className="font-medium text-foreground">{step.customLabel}</span>
            <button type="button" className="cursor-pointer text-primary hover:underline" onClick={() => onChange({ customLabel: "" })}>
              Use automatic name
            </button>
          </div>
        )}
      </div>
      <div className="flex">
        <Button variant="ghost" size="icon-sm" onClick={() => onMove(-1)} disabled={index === 0} aria-label={`Move step ${index + 1} up`}>
          <ArrowUp />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={() => onMove(1)} disabled={index === count - 1} aria-label={`Move step ${index + 1} down`}>
          <ArrowDown />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={onRemove} disabled={count <= 2} aria-label={`Remove step ${index + 1}`}>
          <X />
        </Button>
      </div>
    </li>
  );
}

interface Suggestion {
  key: string;
  title: string;
  detail: string;
  steps: DraftStep[];
}

function Summary({ r, noun }: { r: FunnelResult; noun: string }) {
  const steps = r.steps ?? [];
  const first = steps[0];
  const last = steps[steps.length - 1];
  if (!first || !last) return null;
  const worst = biggestDrop(steps);
  const w = worst !== null ? steps[worst] : null;
  const wp = worst !== null ? steps[worst - 1] : null;
  const strong = (s: string) => <span className="font-semibold">{s}</span>;
  return (
    <p className="max-w-[64ch] text-[18px] leading-[1.5] text-foreground/90">
      {strong(fmtInt(last.count))} of {fmtInt(r.total_entered)} {noun} ({fmtPct(last.conversion_from_start, 0)}) made it through all {steps.length}{" "}
      steps, from “{first.label}” to “{last.label}”.
      {w && wp && wp.count > w.count && steps.length > 2 && (
        <>
          {" "}
          The biggest drop is between {wp.label} and {w.label}, where {fmtPct(((wp.count - w.count) / wp.count) * 100, 0)} left.
        </>
      )}
    </p>
  );
}

export default function FunnelsPage() {
  const project = useProject();
  const t = useTerms();
  const isApp = t.kind === "app";
  const BREAKDOWN_LABEL = breakdownLabels(t);
  const { from, to, orgRole, filters } = useWorkspace();
  const qc = useQueryClient();
  const canSave = hasRole(orgRole, "member");

  const [steps, setSteps] = useState<DraftStep[]>([newStep(), newStep()]);
  const [windowDays, setWindowDays] = useState(7);
  const [breakdown, setBreakdown] = useState<FunnelBreakdown | "none">("none");
  const [identity, setIdentity] = useState<Identity>("visitor");
  const [name, setName] = useState("");
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [request, setRequest] = useState<Omit<FunnelRequest, "date_from" | "date_to"> | null>(null);

  const eventsQ = useScopedQuery("events", analyticsApi.events);
  const pagesQ = useScopedQuery("pages", analyticsApi.pages);
  const journeysQ = useScopedQuery("journeys", (s) => analyticsApi.journeys(s, { steps: 5 }), [5]);

  const pages = useMemo(
    () =>
      arr(pagesQ.data?.pages)
        .map((p) => p.path)
        .filter(Boolean),
    [pagesQ.data],
  );
  const events = useMemo(
    () =>
      arr(eventsQ.data?.events)
        .map((e) => e.event)
        .filter((e) => !HIDDEN_EVENTS.has(e)),
    [eventsQ.data],
  );
  const conversions = project.settings?.conversion_events ?? [];

  const suggestions = useMemo<Suggestion[]>(() => {
    const out: Suggestion[] = [];
    const paths = arr(journeysQ.data?.top_paths).filter((p) => (p.path ?? []).length >= 2);
    for (const p of paths.slice(0, 2)) {
      out.push({
        key: `path-${p.path.join(">")}`,
        title: p.path.map((x) => pageName(x, t)).join("  →  "),
        detail: `The most common route through your ${t.site}: ${plural(p.sessions, "session")} took it`,
        steps: p.path.map((x) => newStep({ kind: "page", target: x })),
      });
    }
    const entry = arr(journeysQ.data?.entries)[0]?.path;
    const goal = conversions.find((c) => events.includes(c)) ?? conversions[0];
    if (entry && goal) {
      out.unshift({
        key: `goal-${goal}`,
        title: `${pageName(entry, t)}  →  ${eventTitle(goal, t.kind)}`,
        detail: isApp ? "From the screen most people start on to your conversion goal" : "From your top landing page to your conversion goal",
        steps: [newStep({ kind: "page", target: entry }), newStep({ kind: "event", target: goal })],
      });
    }
    return out.slice(0, 3);
  }, [journeysQ.data, conversions, events, t, isApp]);

  const resultQ = useQuery({
    queryKey: ["analytics", "funnel", project.id, from, to, request],
    queryFn: () => analyticsApi.computeFunnel({ ...request!, date_from: from, date_to: to }),
    enabled: !!request,
  });

  const savedKey = ["funnels", project.id];
  const savedQ = useQuery({ queryKey: savedKey, queryFn: () => projectApi.funnels(project.id) });

  const reqSteps = toRequestSteps(steps, t);
  const valid = reqSteps.length >= 2;
  const run = (st: DraftStep[] = steps, opts: { breakdown?: FunnelBreakdown | "none"; identity?: Identity; window?: number } = {}) => {
    const clean = toRequestSteps(st, t);
    if (clean.length < 2) return;
    const b = opts.breakdown ?? breakdown;
    setRequest({
      project_id: project.id,
      steps: clean,
      window_days: opts.window ?? windowDays,
      identity: opts.identity ?? identity,
      ...(b !== "none" ? { breakdown: b } : {}),
    });
  };

  const save = useMutation({
    mutationFn: (asNew: boolean) => {
      const body = { name: name.trim(), steps: reqSteps, window_days: windowDays };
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
    const st = (f.steps ?? []).map((s) => fromSaved(s, t));
    const next = st.length >= 2 ? st : [...st, ...Array.from({ length: 2 - st.length }, () => newStep())];
    setSteps(next);
    setWindowDays(f.window_days || 7);
    setName(f.name);
    setLoadedId(f.id);
    run(next, { window: f.window_days || 7 });
  };

  const applySuggestion = (s: Suggestion) => {
    const st = s.steps.map((x) => ({ ...x, _id: uid() }));
    setSteps(st);
    setLoadedId(null);
    setName("");
    run(st);
  };

  const move = (i: number, d: -1 | 1) =>
    setSteps((s) => {
      const j = i + d;
      if (j < 0 || j >= s.length) return s;
      const n = [...s];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
  const update = (i: number, patch: Partial<DraftStep>) => setSteps((s) => s.map((x, idx) => (idx === i ? { ...x, ...patch } : x)));

  const r = resultQ.data;
  const lastStep = r?.steps?.[r.steps.length - 1];
  const noun = (request?.identity ?? identity) === "user" ? "signed-in users" : t.visitors;
  const totalMedian = (r?.steps ?? []).reduce<number | null>(
    (acc, s) => (s.median_time_from_prev_s === null || s.median_time_from_prev_s === undefined ? acc : (acc ?? 0) + s.median_time_from_prev_s),
    null,
  );
  const saved = savedQ.data ?? [];

  return (
    <div>
      <PageHeader
        title="Funnels"
        description={
          <>
            Pick the steps people take toward a goal and see where they drop off.
            {filters.length > 0 && ` Your filters don't apply here; funnels always count every ${t.visit} in the date range.`}
          </>
        }
        scope="date"
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Steps</CardTitle>
              <CardDescription>In order. People must do each step after the one before it.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <ol className="divide-y">
              {steps.map((s, i) => (
                <StepRow
                  key={s._id}
                  step={s}
                  index={i}
                  count={steps.length}
                  pages={pages}
                  events={events}
                  onChange={(p) => update(i, p)}
                  onMove={(d) => move(i, d)}
                  onRemove={() => setSteps((x) => x.filter((_, idx) => idx !== i))}
                />
              ))}
            </ol>
            <Button
              variant="ghost"
              size="sm"
              className="mt-2 -ml-2 text-primary"
              onClick={() => setSteps((s) => [...s, newStep()])}
              disabled={steps.length >= 10}
            >
              <Plus /> Add a step
            </Button>

            <div className="mt-4 grid gap-4 border-t pt-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="f-window">Time allowed to finish</Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="f-window"
                    type="number"
                    min={1}
                    max={90}
                    className="w-20"
                    value={windowDays}
                    onChange={(e) => setWindowDays(Math.max(1, Math.min(90, Number(e.target.value) || 1)))}
                  />
                  <span className="text-[13.5px] text-muted-foreground">{windowDays === 1 ? "day" : "days"}</span>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Split results by</Label>
                <SimpleSelect<FunnelBreakdown | "none">
                  ariaLabel="Split results by"
                  value={breakdown}
                  onValueChange={setBreakdown}
                  options={[
                    { value: "none", label: "Don't split" },
                    ...(Object.keys(BREAKDOWN_LABEL) as FunnelBreakdown[]).map((k) => ({ value: k, label: BREAKDOWN_LABEL[k] })),
                  ]}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Count</Label>
                <SimpleSelect<Identity>
                  ariaLabel="Count"
                  value={identity}
                  onValueChange={setIdentity}
                  options={[
                    { value: "visitor", label: isApp ? "Users (per install)" : "Visitors (per browser)" },
                    { value: "user", label: "Signed-in users" },
                  ]}
                />
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              <Button onClick={() => run()} disabled={!valid} loading={resultQ.isFetching}>
                Show funnel
              </Button>
              {!valid && <span className="text-[13px] text-muted-foreground">Fill in at least two steps.</span>}
              <div className="flex-1" />
              {canSave && (
                <form
                  className="flex flex-wrap items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (name.trim() && valid) save.mutate(!loadedId);
                  }}
                >
                  <Input
                    className="w-52"
                    placeholder="Name this funnel"
                    aria-label="Funnel name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                  {loadedId && (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => save.mutate(true)}
                      disabled={!name.trim() || !valid}
                      loading={save.isPending && save.variables === true}
                    >
                      Save as new
                    </Button>
                  )}
                  <Button type="submit" variant="outline" disabled={!name.trim() || !valid} loading={save.isPending && save.variables === !loadedId}>
                    {loadedId ? "Save changes" : "Save funnel"}
                  </Button>
                </form>
              )}
            </div>
            {save.isSuccess && !save.isPending && <p className="mt-2 text-[13px] text-success">Saved. You can add it to a dashboard.</p>}
            <div className="mt-2">
              <FormError message={save.isError ? errorMessage(save.error) : null} />
            </div>
          </CardContent>
        </Card>

        <Card className="flex max-h-[640px] flex-col self-start">
          <CardHeader>
            <div>
              <CardTitle>Saved funnels</CardTitle>
              <CardDescription>Open one to see it for the current dates</CardDescription>
            </div>
          </CardHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-3">
            {savedQ.isPending ? (
              <LoadingRows rows={4} className="px-2" />
            ) : savedQ.isError ? (
              <ErrorState error={savedQ.error} onRetry={() => savedQ.refetch()} compact />
            ) : saved.length === 0 ? (
              <p className="px-2.5 pb-2 text-[13.5px] text-muted-foreground">
                Nothing saved yet. Name a funnel and save it to reuse it here and on dashboards.
              </p>
            ) : (
              <ul className="space-y-0.5">
                {saved.map((f) => (
                  <li
                    key={f.id}
                    className={cn("group flex items-center gap-1 rounded-md pr-1 hover:bg-muted", f.id === loadedId && "bg-accent hover:bg-accent")}
                  >
                    <button
                      type="button"
                      className="min-w-0 flex-1 cursor-pointer px-2.5 py-2 text-left"
                      onClick={() => load(f)}
                      aria-label={`Open funnel ${f.name}`}
                    >
                      <div className="truncate text-[14px] font-medium">{f.name}</div>
                      <div className="text-[12.5px] text-muted-foreground">
                        {plural((f.steps ?? []).length, "step")}
                        {f.updated_at || f.created_at ? `, edited ${fmtRelative(f.updated_at ?? f.created_at)}` : ""}
                      </div>
                    </button>
                    {canSave && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button variant="ghost" size="icon-sm" className="opacity-60 group-hover:opacity-100" aria-label={`Delete ${f.name}`}>
                            <Trash2 />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Delete the funnel “{f.name}”?</AlertDialogTitle>
                            <AlertDialogDescription>
                              Dashboard widgets that show it will stop working. Your data isn't affected.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Keep it</AlertDialogCancel>
                            <AlertDialogAction onClick={() => remove.mutate(f.id)}>Delete funnel</AlertDialogAction>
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

      {!request ? (
        <section className="mt-10">
          <SectionTitle
            description={`Built from the routes real ${t.visitors} took in this period. Pick one to see it as a funnel, then adjust the steps.`}
          >
            Start from a common route
          </SectionTitle>
          {journeysQ.isPending ? (
            <LoadingRows rows={3} />
          ) : suggestions.length === 0 ? (
            <Card>
              <EmptyState
                title={isApp ? "No sessions with several screens yet" : "No multi-page visits yet"}
                description={`Once ${t.visitors} move between ${t.pages}, suggested funnels appear here. You can still build one above.`}
              />
            </Card>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {suggestions.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => applySuggestion(s)}
                  className="group cursor-pointer rounded-lg border bg-card px-5 py-4 text-left transition-colors hover:border-primary/50 hover:bg-accent/40"
                >
                  <div className="text-[14.5px] font-semibold leading-snug">{s.title}</div>
                  <div className="mt-1 text-[13px] text-muted-foreground">{s.detail}</div>
                  <div className="mt-3 inline-flex items-center gap-1 text-[13px] font-medium text-primary">
                    Show this funnel <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      ) : resultQ.isPending ? (
        <Card className="mt-6 p-5">
          <LoadingChart height={260} />
        </Card>
      ) : resultQ.isError ? (
        <Card className="mt-6">
          <ErrorState error={resultQ.error} onRetry={() => resultQ.refetch()} />
        </Card>
      ) : r ? (
        <section className="mt-10">
          {r.total_entered === 0 ? (
            <Card>
              <EmptyState
                title="Nobody did the first step in this period"
                description={`Check the first step's ${t.page} or action, or choose a longer date range.`}
              />
            </Card>
          ) : (
            <>
              <Summary r={r} noun={noun} />
              <KpiStrip
                className="mt-5"
                size="sm"
                items={[
                  { key: "entered", label: "Started", value: fmtInt(r.total_entered) },
                  { key: "done", label: "Finished", value: fmtInt(lastStep?.count) },
                  { key: "conv", label: "Finish rate", value: fmtPct(lastStep?.conversion_from_start, 1) },
                  { key: "time", label: "Typical time to finish", value: fmtDuration(totalMedian), hint: "Sum of the median time between steps" },
                ]}
              />
              <Card className="mt-4">
                <CardHeader>
                  <div>
                    <CardTitle>Step by step</CardTitle>
                    <CardDescription>Bars are measured against everyone who started</CardDescription>
                  </div>
                </CardHeader>
                <CardContent>
                  <FunnelChart result={r} noun={noun} />
                </CardContent>
              </Card>
            </>
          )}

          {request.breakdown && r.total_entered > 0 && (
            <DataTable
              className="mt-4"
              title={`Split by ${BREAKDOWN_LABEL[request.breakdown].toLowerCase()}`}
              exportName={`funnel-breakdown-${request.breakdown}`}
              rows={r.breakdown}
              rowKey={(b, i) => `${b.value}-${i}`}
              initialSort={{ key: "step0", dir: "desc" }}
              emptyTitle="Nothing to split"
              columns={[
                {
                  key: "value",
                  header: BREAKDOWN_LABEL[request.breakdown],
                  cell: (b) => <span className="font-medium">{breakdownValue(request.breakdown!, b.value)}</span>,
                },
                ...(r.steps ?? []).map((st, i) => ({
                  key: `step${i}`,
                  header: `${i + 1}. ${st.label}`,
                  align: "right" as const,
                  value: (b: FunnelResult["breakdown"][number]) => b.counts?.[i] ?? null,
                  cell: (b: FunnelResult["breakdown"][number]) => fmtInt(b.counts?.[i]),
                })),
                {
                  key: "conversion",
                  header: "Finished",
                  align: "right",
                  cell: (b) => <span className="font-semibold">{fmtPct(b.conversion, 0)}</span>,
                },
              ]}
            />
          )}

          {r.total_entered > 0 && (
            <DataTable
              className="mt-4"
              title="Numbers by step"
              exportName="funnel-steps"
              rows={r.steps}
              rowKey={(s) => String(s.index)}
              manualSort
              columns={[
                {
                  key: "label",
                  header: "Step",
                  value: (s) => s.label,
                  cell: (s) => <span className="font-medium">{`${s.index + 1}. ${s.label}`}</span>,
                },
                { key: "count", header: noun === t.visitors ? t.Visitors : "Users", align: "right", cell: (s) => fmtInt(s.count) },
                ...(r.previous?.steps?.length
                  ? [
                      {
                        key: "previous",
                        header: "Previous period",
                        align: "right" as const,
                        value: (s: FunnelResult["steps"][number]) => r.previous?.steps?.[s.index]?.count ?? null,
                        cell: (s: FunnelResult["steps"][number]) => fmtInt(r.previous?.steps?.[s.index]?.count),
                      },
                    ]
                  : []),
                {
                  key: "conversion_from_prev",
                  header: "Kept from previous step",
                  align: "right",
                  cell: (s) => (s.index === 0 ? "—" : fmtPct(s.conversion_from_prev, 0)),
                },
                { key: "conversion_from_start", header: "Kept from start", align: "right", cell: (s) => fmtPct(s.conversion_from_start, 0) },
                {
                  key: "median_time_from_prev_s",
                  header: "Typical time from previous",
                  align: "right",
                  cell: (s) => (s.index === 0 ? "—" : fmtDuration(s.median_time_from_prev_s)),
                },
              ]}
            />
          )}
        </section>
      ) : null}
    </div>
  );
}
