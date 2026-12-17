import { useMemo, useState } from "react";
import { ArrowRight, X } from "lucide-react";
import { analyticsApi } from "@/api/endpoints";
import type { JourneysResponse } from "@/api/types";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { useTerms } from "@/hooks/useTerms";
import { PageHeader, SectionTitle } from "@/components/common/PageHeader";
import { DataTable } from "@/components/common/DataTable";
import { BarList } from "@/components/common/BarList";
import { EmptyState, ErrorState, LoadingChart } from "@/components/common/StateViews";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { fmtInt, plural } from "@/lib/format";
import type { Terms } from "@/lib/terms";
import { arr, cn } from "@/lib/utils";

const ORDINAL = ["First", "Second", "Third", "Fourth", "Fifth"];

const pageName = (p: string, words: Terms) => (words.kind === "web" && p === "/" ? "Home page" : words.pageName(p));

interface FlowNode {
  id: number;
  step: number;
  page: string;
  value: number;
  y: number;
  h: number;
}
interface FlowLink {
  source: number;
  target: number;
  value: number;
  sy: number;
  ty: number;
  w: number;
}

/**
 * Step-by-step flow: one column per step, a block per page sized by how many sessions were on it at that step,
 * ribbons for the moves between them. Built by hand so page names stay readable instead of squeezed into a Sankey.
 */
function layoutFlow(s: JourneysResponse["sankey"] | undefined) {
  const raw = arr(s?.nodes);
  const nodes: FlowNode[] = raw.map((n, id) => {
    const m = /^(\d+)\.\s(.*)$/.exec(String(n?.name ?? ""));
    return { id, step: m ? Number(m[1]) - 1 : 0, page: m ? m[2] : String(n?.name ?? ""), value: 0, y: 0, h: 0 };
  });
  const links = arr(s?.links).filter(
    (l) =>
      Number.isInteger(l?.source) &&
      Number.isInteger(l?.target) &&
      nodes[l.source] &&
      nodes[l.target] &&
      l.value > 0 &&
      nodes[l.target].step > nodes[l.source].step,
  );
  const inSum = new Map<number, number>();
  const outSum = new Map<number, number>();
  for (const l of links) {
    outSum.set(l.source, (outSum.get(l.source) ?? 0) + l.value);
    inSum.set(l.target, (inSum.get(l.target) ?? 0) + l.value);
  }
  const used = nodes.filter((n) => inSum.has(n.id) || outSum.has(n.id));
  for (const n of used) n.value = Math.max(inSum.get(n.id) ?? 0, outSum.get(n.id) ?? 0);
  const steps = used.length ? Math.max(...used.map((n) => n.step)) + 1 : 0;
  const columns = Array.from({ length: steps }, (_, i) =>
    used.filter((n) => n.step === i).sort((a, b) => (a.page === "Other" ? 1 : b.page === "Other" ? -1 : b.value - a.value)),
  );
  const maxTotal = Math.max(1, ...columns.map((c) => c.reduce((a, n) => a + n.value, 0)));
  const unit = Math.min(48, 320 / maxTotal);
  const GAP = 10;
  const MIN_H = 40;
  let height = 0;
  for (const col of columns) {
    let y = 0;
    for (const n of col) {
      n.y = y;
      n.h = Math.max(MIN_H, n.value * unit);
      y += n.h + GAP;
    }
    height = Math.max(height, y - GAP);
  }
  // Ribbons: stack each node's outgoing/incoming flows, centered on the node.
  const byId = new Map(used.map((n) => [n.id, n]));
  const outOff = new Map<number, number>();
  const inOff = new Map<number, number>();
  for (const n of used) {
    outOff.set(n.id, n.y + (n.h - (outSum.get(n.id) ?? 0) * unit * 0.5) / 2);
    inOff.set(n.id, n.y + (n.h - (inSum.get(n.id) ?? 0) * unit * 0.5) / 2);
  }
  const sorted = [...links].sort((a, b) => byId.get(a.target)!.y - byId.get(b.target)!.y || byId.get(a.source)!.y - byId.get(b.source)!.y);
  const flow: FlowLink[] = sorted.map((l) => {
    // Ribbons are drawn thinner than the blocks they join so the blocks stay legible.
    const w = Math.max(1, l.value * unit * 0.5);
    const sy = outOff.get(l.source)!;
    outOff.set(l.source, sy + w);
    const ty = inOff.get(l.target)!;
    inOff.set(l.target, ty + w);
    return { source: l.source, target: l.target, value: l.value, sy, ty, w };
  });
  return { columns, links: flow, byId, steps, height: Math.max(height, MIN_H) };
}

function JourneyFlow({
  sankey,
  focus,
  onFocus,
}: {
  sankey: JourneysResponse["sankey"] | undefined;
  focus: string | null;
  onFocus: (p: string) => void;
}) {
  const words = useTerms();
  const flow = useMemo(() => layoutFlow(sankey), [sankey]);
  const [hover, setHover] = useState<number | null>(null);
  if (!flow.links.length) return null;
  const W = 1000;
  const n = flow.steps;
  const gap = n > 1 ? 110 : 0;
  const colW = (W - gap * (n - 1)) / n;
  const x = (step: number) => step * (colW + gap);
  const pct = (v: number) => `${(v / W) * 100}%`;
  const active = (l: FlowLink) => hover === null || l.source === hover || l.target === hover;

  return (
    <div className="overflow-x-auto p-px">
      <div style={{ minWidth: Math.max(560, n * 190) }}>
        <div className="relative mb-2 h-5">
          {Array.from({ length: n }).map((_, i) => (
            <div key={i} className="absolute text-[12.5px] text-muted-foreground" style={{ left: pct(x(i)), width: pct(colW) }}>
              {ORDINAL[i] ? `${ORDINAL[i]} ${words.page}` : `${words.Page} ${i + 1}`}
            </div>
          ))}
        </div>
        <div className="relative" style={{ height: flow.height }}>
          <svg className="absolute inset-0 h-full w-full" viewBox={`0 0 ${W} ${flow.height}`} preserveAspectRatio="none" aria-hidden>
            {flow.links.map((l, i) => {
              const s = flow.byId.get(l.source)!;
              const t = flow.byId.get(l.target)!;
              const x0 = x(s.step) + colW;
              const x1 = x(t.step);
              const mx = (x0 + x1) / 2;
              const d = `M${x0},${l.sy} C${mx},${l.sy} ${mx},${l.ty} ${x1},${l.ty} L${x1},${l.ty + l.w} C${mx},${l.ty + l.w} ${mx},${l.sy + l.w} ${x0},${l.sy + l.w} Z`;
              const other = s.page === "Other" || t.page === "Other";
              return (
                <path
                  key={i}
                  d={d}
                  fill={other ? "var(--muted-foreground)" : "var(--primary)"}
                  fillOpacity={active(l) ? (hover === null ? 0.14 : 0.3) : 0.04}
                  className="transition-[fill-opacity] duration-150"
                >
                  <title>{`${pageName(s.page, words)} → ${pageName(t.page, words)}: ${plural(l.value, "session")}`}</title>
                </path>
              );
            })}
          </svg>
          {flow.columns.flat().map((node) => {
            const isFocus = focus !== null && node.page === focus;
            const dim =
              hover !== null &&
              hover !== node.id &&
              !flow.links.some((l) => (l.source === hover && l.target === node.id) || (l.target === hover && l.source === node.id));
            return (
              <button
                key={node.id}
                type="button"
                disabled={node.page === "Other"}
                onMouseEnter={() => setHover(node.id)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(node.id)}
                onBlur={() => setHover(null)}
                onClick={() => onFocus(node.page)}
                title={
                  node.page === "Other"
                    ? `Less common ${words.pages}, grouped`
                    : `${words.pageName(node.page)}: ${plural(node.value, "session")}. Select to see what happens around this ${words.page}.`
                }
                className={cn(
                  "absolute flex flex-col justify-center overflow-hidden rounded-md border-l-[3px] bg-card px-2.5 text-left shadow-[0_0_0_1px_var(--border)] transition-opacity",
                  node.page === "Other" ? "cursor-default border-l-muted-foreground/40" : "cursor-pointer border-l-primary hover:bg-accent/50",
                  isFocus && "bg-accent shadow-[0_0_0_1.5px_var(--primary)]",
                  dim && "opacity-45",
                )}
                style={{ left: pct(x(node.step)), width: pct(colW), top: node.y, height: node.h }}
              >
                <span className={cn("truncate text-[13.5px] font-medium leading-tight", node.page === "Other" && "text-muted-foreground")}>
                  {node.page === "Other" ? `Other ${words.pages}` : pageName(node.page, words)}
                </span>
                <span className="text-[12px] leading-tight text-muted-foreground tabular">{plural(node.value, "session")}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function PathTrail({ path, onFocus }: { path: string[]; onFocus: (p: string) => void }) {
  const words = useTerms();
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
      {path.map((p, i) => (
        <span key={i} className="inline-flex items-center gap-1.5">
          {i > 0 && <ArrowRight className="size-3.5 text-muted-foreground/70" aria-hidden />}
          <button
            type="button"
            className="cursor-pointer font-medium decoration-primary/40 underline-offset-4 hover:text-primary hover:underline"
            onClick={(e) => {
              e.stopPropagation();
              onFocus(p);
            }}
            title={`See what happens around ${words.pageName(p)}`}
          >
            {pageName(p, words)}
          </button>
        </span>
      ))}
    </span>
  );
}

export default function JourneysPage() {
  const t = useTerms();
  const isApp = t.kind === "app";
  const [steps, setSteps] = useState(4);
  const [focus, setFocus] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const q = useScopedQuery("journeys", (s) => analyticsApi.journeys(s, { steps, page: focus ?? undefined }), [steps, focus]);
  const d = q.data;
  const pageOptions = useMemo(() => {
    const set = new Set<string>();
    d?.entries?.forEach((e) => set.add(e.path));
    d?.exits?.forEach((e) => set.add(e.path));
    d?.top_paths?.forEach((p) => p.path?.forEach((x) => set.add(x)));
    return [...set].filter((p) => p && !p.startsWith("("));
  }, [d]);
  const focusOn = (p: string) => {
    setDraft(t.pageName(p));
    setFocus(p);
    requestAnimationFrame(() => document.getElementById("around-page")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const hasFlow = arr(d?.sankey?.links).length > 0;

  return (
    <div>
      <PageHeader
        title="Journeys"
        description={`The routes ${t.visitors} take through your ${t.site}, from the ${t.page} they ${isApp ? "start" : "land"} on.`}
      />

      {q.isError && !d ? (
        <Card>
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader className="flex-wrap items-center">
              <div>
                <CardTitle>
                  How {t.visitors} move between {t.pages}
                </CardTitle>
                <CardDescription>Hover a {t.page} to trace its routes; select it to see what happens before and after it</CardDescription>
              </div>
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
                <span id="steps-label">{t.Pages} shown</span>
                <div role="radiogroup" aria-labelledby="steps-label" className="inline-flex rounded-md bg-secondary p-0.5">
                  {[2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={steps === n}
                      onClick={() => setSteps(n)}
                      className={cn(
                        "h-8 min-w-8 cursor-pointer rounded-[6px] px-2.5 text-[13px] font-medium tabular transition-colors",
                        steps === n ? "bg-card text-foreground shadow-sm" : "hover:text-foreground",
                      )}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {q.isPending ? (
                <LoadingChart height={320} />
              ) : !hasFlow ? (
                <EmptyState
                  title={`No ${t.visits} moved between ${t.pages} yet`}
                  description={`Routes appear once ${t.visitors} view at least two ${t.pages} in one ${t.visit}.`}
                />
              ) : (
                <JourneyFlow sankey={d?.sankey} focus={focus} onFocus={focusOn} />
              )}
            </CardContent>
          </Card>

          <section id="around-page" className="scroll-mt-6">
            <SectionTitle
              description={`Pick a ${t.page} to see where ${t.visitors} were just before it and where they went next.`}
              right={
                <form
                  className="flex items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    setFocus(t.pagePath(draft.trim(), pageOptions) || null);
                  }}
                >
                  <Input
                    aria-label={`${t.Page} to look around`}
                    list="journey-pages"
                    className="w-56"
                    placeholder={isApp ? "Checkout" : "/pricing"}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                  />
                  <datalist id="journey-pages">
                    {pageOptions.map((p) => (
                      <option key={p} value={t.pageName(p)} />
                    ))}
                  </datalist>
                  <Button type="submit" variant="outline" disabled={!draft.trim()}>
                    Show
                  </Button>
                  {focus && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Clear ${t.page}`}
                      onClick={() => {
                        setFocus(null);
                        setDraft("");
                      }}
                    >
                      <X />
                    </Button>
                  )}
                </form>
              }
            >
              {focus ? <>Around {pageName(focus, t)}</> : `Around a ${t.page}`}
            </SectionTitle>
            {!focus ? (
              <div className="rounded-lg border border-dashed px-5 py-6 text-[14px] text-muted-foreground">
                {pageOptions.length ? (
                  <>
                    Try{" "}
                    {pageOptions.slice(0, 4).map((p, i) => (
                      <span key={p}>
                        {i > 0 && (i === Math.min(4, pageOptions.length) - 1 ? " or " : ", ")}
                        <button type="button" className="cursor-pointer font-medium text-primary hover:underline" onClick={() => focusOn(p)}>
                          {pageName(p, t)}
                        </button>
                      </span>
                    ))}
                    , or select any {t.page} in the flow above.
                  </>
                ) : (
                  `Select any ${t.page} in the flow above.`
                )}
              </div>
            ) : q.isPending ? (
              <Card className="p-5">
                <LoadingChart height={160} />
              </Card>
            ) : !d?.page || (!d.page.previous.length && !d.page.next.length) ? (
              <Card>
                <EmptyState
                  compact
                  title={`Nobody ${isApp ? "saw" : "visited"} ${isApp ? t.pagePhrase(focus) : pageName(focus, t)} in this period`}
                  description={`Check the ${isApp ? "name" : "address"}, or choose a longer date range.`}
                />
              </Card>
            ) : (
              <Card>
                <div className="grid md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
                  <div className="p-5">
                    <h3 className="mb-2 text-[14px] font-semibold">Came from</h3>
                    <BarList
                      color="bg-muted-foreground/60"
                      items={d.page.previous.map((p) => ({
                        key: p.path,
                        label:
                          p.path === "(entrance)" ? (
                            <span className="text-muted-foreground">{isApp ? "Started here" : "Landed here first"}</span>
                          ) : (
                            pageName(p.path, t)
                          ),
                        value: p.count,
                        onClick: p.path.startsWith("(") ? undefined : () => focusOn(p.path),
                      }))}
                    />
                  </div>
                  <div className="flex items-center justify-center border-y px-5 py-4 md:border-x md:border-y-0">
                    <div className="text-center">
                      <ArrowRight className="mx-auto mb-2 hidden size-5 text-muted-foreground md:block" aria-hidden />
                      <div className="max-w-44 break-words text-[15px] font-semibold">{pageName(d.page.path, t)}</div>
                      <div className="mt-1 text-[13px] text-muted-foreground">{plural(d.page.exit_count, t.visit)} ended here</div>
                      <ArrowRight className="mx-auto mt-2 hidden size-5 text-muted-foreground md:block" aria-hidden />
                    </div>
                  </div>
                  <div className="p-5">
                    <h3 className="mb-2 text-[14px] font-semibold">Went to next</h3>
                    <BarList
                      items={d.page.next.map((p) => ({
                        key: p.path,
                        label: p.path === "(exit)" ? <span className="text-muted-foreground">Left the {t.site}</span> : pageName(p.path, t),
                        value: p.count,
                        onClick: p.path.startsWith("(") ? undefined : () => focusOn(p.path),
                      }))}
                    />
                  </div>
                </div>
              </Card>
            )}
          </section>

          <DataTable
            className="mt-10"
            title="Most common routes"
            description={`Sequences of up to ${steps} ${t.pages} in one ${t.visit}. Select a ${t.page} to look around it.`}
            exportName="top-paths"
            rows={d?.top_paths}
            loading={q.isPending}
            rowKey={(r, i) => `${(r.path ?? []).join(">")}-${i}`}
            initialSort={{ key: "sessions", dir: "desc" }}
            pageSize={10}
            emptyTitle="No routes in this period"
            columns={[
              {
                key: "path",
                header: "Route",
                value: (r) => (r.path ?? []).join(" > "),
                cell: (r) => <PathTrail path={r.path ?? []} onFocus={focusOn} />,
              },
              { key: "steps", header: t.Pages, align: "right", value: (r) => (r.path ?? []).length, cell: (r) => fmtInt((r.path ?? []).length) },
              { key: "sessions", header: "Sessions", align: "right", bar: true, cell: (r) => fmtInt(r.sessions) },
            ]}
          />
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <DataTable
              title={`Where ${t.visits} start`}
              description={isApp ? "First screen people see" : "Landing pages"}
              exportName="journey-entries"
              rows={d?.entries}
              loading={q.isPending}
              rowKey={(r) => r.path}
              initialSort={{ key: "sessions", dir: "desc" }}
              onRowClick={(r) => focusOn(r.path)}
              rowLabel={(r) => `Look around ${t.pageName(r.path)}`}
              columns={[
                { key: "path", header: t.Page, cell: (r) => <span className="font-medium">{pageName(r.path, t)}</span> },
                { key: "sessions", header: "Sessions", align: "right", bar: true, cell: (r) => fmtInt(r.sessions) },
              ]}
            />
            <DataTable
              title={`Where ${t.visits} end`}
              description={`Last ${t.page} before leaving`}
              exportName="journey-exits"
              rows={d?.exits}
              loading={q.isPending}
              rowKey={(r) => r.path}
              initialSort={{ key: "sessions", dir: "desc" }}
              onRowClick={(r) => focusOn(r.path)}
              rowLabel={(r) => `Look around ${t.pageName(r.path)}`}
              columns={[
                { key: "path", header: t.Page, cell: (r) => <span className="font-medium">{pageName(r.path, t)}</span> },
                { key: "sessions", header: "Sessions", align: "right", bar: true, cell: (r) => fmtInt(r.sessions) },
              ]}
            />
          </div>
        </>
      )}
    </div>
  );
}
