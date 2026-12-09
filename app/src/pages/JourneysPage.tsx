import { useMemo, useState } from "react";
import { ResponsiveContainer, Sankey, Tooltip, type SankeyLinkProps, type SankeyNodeProps } from "recharts";
import { ArrowRight, LogIn, LogOut, Search, X } from "lucide-react";
import { analyticsApi } from "@/api/endpoints";
import type { JourneysResponse } from "@/api/types";
import { useScopedQuery } from "@/hooks/useScopedQuery";
import { PageHeader } from "@/components/common/PageHeader";
import { DataTable } from "@/components/common/DataTable";
import { BarList } from "@/components/common/BarList";
import { EmptyState, ErrorState, LoadingChart } from "@/components/common/StateViews";
import { CHART_COLORS, tooltipStyle } from "@/components/charts/palette";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SimpleSelect } from "@/components/ui/select";
import { fmtInt } from "@/lib/format";

/** Drop invalid/self/cyclic links — Sankey layouts require a DAG. */
function sanitize(s: JourneysResponse["sankey"] | undefined) {
  const nodes = (s?.nodes ?? []).map((n) => ({ name: String(n?.name ?? "") }));
  const n = nodes.length;
  const adj: Set<number>[] = Array.from({ length: n }, () => new Set());
  const reaches = (from: number, to: number) => {
    const seen = new Set<number>();
    const stack = [from];
    while (stack.length) {
      const x = stack.pop()!;
      if (x === to) return true;
      if (seen.has(x)) continue;
      seen.add(x);
      adj[x].forEach((y) => stack.push(y));
    }
    return false;
  };
  let dropped = 0;
  const links: { source: number; target: number; value: number }[] = [];
  const sorted = [...(s?.links ?? [])].sort((a, b) => (b?.value ?? 0) - (a?.value ?? 0));
  for (const l of sorted) {
    const { source, target, value } = l ?? {};
    if (!Number.isInteger(source) || !Number.isInteger(target) || source < 0 || target < 0 || source >= n || target >= n || !(value > 0)) {
      dropped++;
      continue;
    }
    if (source === target || reaches(target, source)) {
      dropped++;
      continue;
    }
    adj[source].add(target);
    links.push({ source, target, value });
  }
  // Keep only nodes referenced by links (Sankey can't lay out isolated nodes nicely).
  const used = new Set<number>();
  links.forEach((l) => {
    used.add(l.source);
    used.add(l.target);
  });
  const remap = new Map<number, number>();
  const outNodes: { name: string }[] = [];
  nodes.forEach((node, i) => {
    if (used.has(i)) {
      remap.set(i, outNodes.length);
      outNodes.push(node);
    }
  });
  return {
    data: { nodes: outNodes, links: links.map((l) => ({ ...l, source: remap.get(l.source)!, target: remap.get(l.target)! })) },
    dropped,
  };
}

function SankeyNodeShape(props: SankeyNodeProps) {
  const { x, y, width, height, index, payload } = props;
  const color = CHART_COLORS[index % CHART_COLORS.length];
  const name = String(payload?.name ?? "");
  const label = name.length > 28 ? `${name.slice(0, 27)}…` : name;
  const containerWidth = (props as unknown as { containerWidth?: number }).containerWidth ?? 0;
  const right = containerWidth ? x + width + 6 + label.length * 6 > containerWidth : false;
  return (
    <g>
      <rect x={x} y={y} width={width} height={Math.max(height, 1)} fill={color} rx={2} />
      {height > 8 && (
        <text
          x={right ? x - 6 : x + width + 6}
          y={y + height / 2}
          textAnchor={right ? "end" : "start"}
          dominantBaseline="middle"
          className="fill-foreground font-mono"
          fontSize={11}
        >
          {label}
          <tspan className="fill-muted-foreground" dx={6}>
            {fmtInt(Number(payload?.value ?? 0))}
          </tspan>
        </text>
      )}
    </g>
  );
}

function SankeyLinkShape(props: SankeyLinkProps) {
  const { sourceX, targetX, sourceY, targetY, sourceControlX, targetControlX, linkWidth } = props;
  return (
    <path
      d={`M${sourceX},${sourceY} C${sourceControlX},${sourceY} ${targetControlX},${targetY} ${targetX},${targetY}`}
      fill="none"
      stroke="var(--chart-1)"
      strokeOpacity={0.22}
      strokeWidth={Math.max(1, linkWidth)}
      className="transition-[stroke-opacity] hover:[stroke-opacity:0.45]"
    />
  );
}

export default function JourneysPage() {
  const [steps, setSteps] = useState(4);
  const [focus, setFocus] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const q = useScopedQuery("journeys", (s) => analyticsApi.journeys(s, { steps, page: focus ?? undefined }), [steps, focus]);
  const d = q.data;
  const sankey = useMemo(() => sanitize(d?.sankey), [d]);
  const pageOptions = useMemo(() => {
    const set = new Set<string>();
    d?.entries?.forEach((e) => set.add(e.path));
    d?.exits?.forEach((e) => set.add(e.path));
    d?.top_paths?.forEach((p) => p.path?.forEach((x) => set.add(x)));
    return [...set].filter((p) => p && !p.startsWith("("));
  }, [d]);
  const sankeyHeight = Math.min(720, Math.max(320, sankey.data.nodes.length * 26));

  return (
    <div>
      <PageHeader title="User journeys" description="The paths visitors take through your site, step by step from entry." />
      <Card className="mb-4">
        <CardContent className="flex flex-wrap items-end gap-4 pt-4">
          <div className="space-y-1">
            <Label>Steps</Label>
            <SimpleSelect
              ariaLabel="Steps"
              className="w-24"
              value={String(steps)}
              onValueChange={(v) => setSteps(Number(v))}
              options={[2, 3, 4, 5].map((n) => ({ value: String(n), label: String(n) }))}
            />
          </div>
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              setFocus(draft.trim() || null);
            }}
          >
            <div className="space-y-1">
              <Label htmlFor="focus-page">Focus on page</Label>
              <div className="relative">
                <Search className="absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input id="focus-page" list="journey-pages" className="w-64 pl-7 font-mono text-xs" placeholder="/pricing" value={draft} onChange={(e) => setDraft(e.target.value)} />
              </div>
              <datalist id="journey-pages">
                {pageOptions.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>
            <Button type="submit" variant="outline">
              Analyze page
            </Button>
            {focus && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setFocus(null);
                  setDraft("");
                }}
              >
                <X /> Clear focus
              </Button>
            )}
          </form>
        </CardContent>
      </Card>

      {q.isError && !d ? (
        <Card>
          <ErrorState error={q.error} onRetry={() => q.refetch()} />
        </Card>
      ) : (
        <>
          {focus && (
            <Card className="mb-4">
              <CardHeader>
                <div>
                  <CardTitle>
                    Around <span className="font-mono">{focus}</span>
                  </CardTitle>
                  <CardDescription>Where visitors came from before this page and where they went next</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                {q.isPending ? (
                  <LoadingChart height={160} />
                ) : !d?.page ? (
                  <EmptyState compact title="No visits to this page in the period" />
                ) : (
                  <div className="grid gap-4 md:grid-cols-[1fr_auto_1fr]">
                    <div>
                      <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                        <LogIn className="size-3.5" /> Previous page
                      </div>
                      {d.page.previous.length ? (
                        <BarList items={d.page.previous.map((p) => ({ key: p.path, label: <span className="font-mono text-xs">{p.path === "(entrance)" ? "Entered site here" : p.path}</span>, value: p.count }))} />
                      ) : (
                        <EmptyState compact title="No data" />
                      )}
                    </div>
                    <div className="hidden items-center md:flex">
                      <div className="flex flex-col items-center gap-1 rounded-lg border bg-accent px-3 py-2 text-center">
                        <span className="font-mono text-xs font-medium">{d.page.path}</span>
                        <ArrowRight className="size-4 text-primary" />
                        <span className="text-[11px] text-muted-foreground">
                          <LogOut className="mr-1 inline size-3" />
                          {fmtInt(d.page.exit_count)} exits
                        </span>
                      </div>
                    </div>
                    <div>
                      <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                        <ArrowRight className="size-3.5" /> Next page
                      </div>
                      {d.page.next.length ? (
                        <BarList color="bg-chart-2/20" items={d.page.next.map((p) => ({ key: p.path, label: <span className="font-mono text-xs">{p.path === "(exit)" ? "Left the site" : p.path}</span>, value: p.count }))} />
                      ) : (
                        <EmptyState compact title="No data" />
                      )}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <div>
                <CardTitle>Flow</CardTitle>
                <CardDescription>Sessions flowing between pages across the first {steps} steps</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              {q.isPending ? (
                <LoadingChart height={360} />
              ) : sankey.data.links.length === 0 ? (
                <EmptyState title="Not enough navigation to draw a flow" description="Journeys need sessions with at least two pageviews." />
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <div style={{ height: sankeyHeight, minWidth: 640 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <Sankey
                          data={sankey.data}
                          nodePadding={14}
                          nodeWidth={8}
                          margin={{ top: 8, right: 160, bottom: 8, left: 8 }}
                          node={SankeyNodeShape}
                          link={SankeyLinkShape}
                          iterations={48}
                        >
                          <Tooltip {...tooltipStyle} formatter={(v) => fmtInt(Number(v))} />
                        </Sankey>
                      </ResponsiveContainer>
                    </div>
                  </div>
                  {sankey.dropped > 0 && (
                    <p className="mt-2 text-[11px] text-muted-foreground">{sankey.dropped} looping or invalid link(s) omitted from the diagram.</p>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          <DataTable
            className="mt-4"
            title="Top paths"
            exportName="top-paths"
            rows={d?.top_paths}
            loading={q.isPending}
            rowKey={(r, i) => `${(r.path ?? []).join(">")}-${i}`}
            initialSort={{ key: "sessions", dir: "desc" }}
            pageSize={15}
            columns={[
              {
                key: "path",
                header: "Path",
                value: (r) => (r.path ?? []).join(" > "),
                cell: (r) => (
                  <span className="flex flex-wrap items-center gap-1 font-mono text-[11px]">
                    {(r.path ?? []).map((p, i) => (
                      <span key={i} className="inline-flex items-center gap-1">
                        {i > 0 && <ArrowRight className="size-3 text-muted-foreground" />}
                        <button
                          type="button"
                          className="cursor-pointer rounded bg-muted px-1.5 py-0.5 hover:bg-accent"
                          onClick={() => {
                            setDraft(p);
                            setFocus(p);
                          }}
                          title="Focus on this page"
                        >
                          {p}
                        </button>
                      </span>
                    ))}
                  </span>
                ),
              },
              { key: "sessions", header: "Sessions", align: "right", bar: true, cell: (r) => fmtInt(r.sessions) },
            ]}
          />
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <DataTable
              title="Entry pages"
              exportName="journey-entries"
              rows={d?.entries}
              loading={q.isPending}
              rowKey={(r) => r.path}
              initialSort={{ key: "sessions", dir: "desc" }}
              onRowClick={(r) => {
                setDraft(r.path);
                setFocus(r.path);
              }}
              columns={[
                { key: "path", header: "Page", cell: (r) => <span className="font-mono text-xs">{r.path}</span> },
                { key: "sessions", header: "Sessions", align: "right", bar: true, cell: (r) => fmtInt(r.sessions) },
              ]}
            />
            <DataTable
              title="Exit pages"
              exportName="journey-exits"
              rows={d?.exits}
              loading={q.isPending}
              rowKey={(r) => r.path}
              initialSort={{ key: "sessions", dir: "desc" }}
              onRowClick={(r) => {
                setDraft(r.path);
                setFocus(r.path);
              }}
              columns={[
                { key: "path", header: "Page", cell: (r) => <span className="font-mono text-xs">{r.path}</span> },
                { key: "sessions", header: "Sessions", align: "right", bar: true, cell: (r) => fmtInt(r.sessions) },
              ]}
            />
          </div>
        </>
      )}
    </div>
  );
}
