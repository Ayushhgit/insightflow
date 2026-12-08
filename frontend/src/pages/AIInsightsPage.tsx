import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  Bot,
  ChevronDown,
  FlaskConical,
  Info,
  Lightbulb,
  ListChecks,
  PlayCircle,
  RefreshCw,
  Send,
  Sparkles,
  Wrench,
} from "lucide-react";
import { aiApi } from "@/api/endpoints";
import { errorMessage } from "@/api/client";
import type { AskResponse, Insight } from "@/api/types";
import { useWorkspace } from "@/hooks/useWorkspace";
import { PageHeader, SectionTitle } from "@/components/common/PageHeader";
import { EmptyState, ErrorState, LoadingRows } from "@/components/common/StateViews";
import { SimpleBarChart } from "@/components/charts/SimpleBarChart";
import { CHART_COLORS, tooltipStyle } from "@/components/charts/palette";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/input";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { fmtChange, fmtCompact, fmtNum, fmtRelative, titleCase } from "@/lib/format";
import { cn, isNum } from "@/lib/utils";

const EXAMPLES = [
  "Why did traffic change compared with the previous period?",
  "Is conversion dropping anywhere, and on which devices?",
  "Which pages have the highest form or checkout abandonment?",
  "Where are visitors most frustrated (rage or dead clicks)?",
  "Did JavaScript errors spike recently? Which ones matter most?",
  "Which pages are the slowest, and for which devices?",
  "How is retention changing for new visitors?",
];

const md: Components = {
  p: ({ children }) => <p className="mb-2 leading-relaxed last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="mb-2 list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="mb-2 list-decimal space-y-1 pl-5">{children}</ol>,
  h1: ({ children }) => <h3 className="mb-2 mt-3 text-sm font-semibold">{children}</h3>,
  h2: ({ children }) => <h3 className="mb-2 mt-3 text-sm font-semibold">{children}</h3>,
  h3: ({ children }) => <h4 className="mb-1.5 mt-3 text-[13px] font-semibold">{children}</h4>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  code: ({ children }) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[12px]">{children}</code>,
  a: ({ children, href }) => (
    <a href={href} className="text-primary underline-offset-2 hover:underline" target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="my-2 overflow-x-auto">
      <table className="w-full text-xs">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border-b px-2 py-1 text-left font-medium text-muted-foreground">{children}</th>,
  td: ({ children }) => <td className="border-b px-2 py-1">{children}</td>,
  blockquote: ({ children }) => <blockquote className="my-2 border-l-2 pl-3 text-muted-foreground">{children}</blockquote>,
};

function AnswerChart({ chart }: { chart: AskResponse["charts"][number] }) {
  const ys = (Array.isArray(chart.y) ? chart.y : [chart.y]).filter(Boolean);
  const data = Array.isArray(chart.data) ? chart.data : [];
  if (!data.length || !ys.length) return <EmptyState compact title={chart.title || "Chart"} description="The chart had no data points." />;
  return (
    <div className="rounded-md border p-3">
      <div className="mb-2 text-xs font-medium">{chart.title}</div>
      {chart.kind === "line" ? (
        <div style={{ height: 200 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              <XAxis dataKey={chart.x} tickLine={false} axisLine={false} minTickGap={20} />
              <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={(v: number) => fmtCompact(v)} />
              <Tooltip {...tooltipStyle} formatter={(v, n) => [fmtNum(Number(v), 2), n]} />
              {ys.map((y, i) => (
                <Line key={y} type="monotone" dataKey={y} name={titleCase(y)} stroke={CHART_COLORS[i % CHART_COLORS.length]} strokeWidth={1.75} dot={false} isAnimationActive={false} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <SimpleBarChart data={data} xKey={chart.x} yKeys={ys.map((y) => ({ key: y, label: titleCase(y) }))} height={200} yFormat={(v) => fmtNum(v, 2)} />
      )}
    </div>
  );
}

function Answer({ q, a }: { q: string; a: AskResponse }) {
  const { href } = useWorkspace();
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-4 py-2.5">
        <Sparkles className="size-4 text-primary" />
        <span className="min-w-0 flex-1 text-[13px] font-medium">{q}</span>
        {a.mode === "llm" ? (
          <Badge>
            <Bot /> LLM{a.model ? ` · ${a.model}` : ""}
          </Badge>
        ) : (
          <Badge variant="secondary">
            <ListChecks /> Rules engine
          </Badge>
        )}
      </div>
      <CardContent className="space-y-4 pt-4 text-[13px]">
        {a.answer_markdown ? <ReactMarkdown remarkPlugins={[remarkGfm]} components={md}>{a.answer_markdown}</ReactMarkdown> : <p className="text-muted-foreground">No narrative answer was returned.</p>}

        {(a.facts ?? []).length > 0 && (
          <div>
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Facts (from your data)</div>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              {a.facts.map((f, i) => (
                <div key={i} className="rounded-md border px-3 py-2">
                  <div className="truncate text-[11px] text-muted-foreground">{f.label}</div>
                  <div className="text-sm font-semibold tabular">{f.value === null || f.value === undefined ? "—" : typeof f.value === "number" ? fmtNum(f.value, 2) : String(f.value)}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {(a.hypotheses ?? []).length > 0 && (
          <div className="rounded-md border border-warning/40 bg-warning/8 p-3">
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-warning">
              <FlaskConical className="size-3.5" /> Hypotheses — not verified
            </div>
            <ul className="list-disc space-y-1 pl-5 text-[13px]">
              {a.hypotheses.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
            <p className="mt-1.5 text-[11px] text-muted-foreground">Possible explanations to investigate. They are not conclusions drawn from verified data.</p>
          </div>
        )}

        {(a.charts ?? []).length > 0 && (
          <div className="grid gap-3 lg:grid-cols-2">
            {a.charts.map((c, i) => (
              <AnswerChart key={i} chart={c} />
            ))}
          </div>
        )}

        {(a.sessions ?? []).length > 0 && (
          <div>
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Sessions to watch</div>
            <ul className="space-y-1">
              {a.sessions.map((s) => (
                <li key={s.session_id}>
                  <Link to={href(`/sessions/${encodeURIComponent(s.session_id)}`)} className="group flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted">
                    <PlayCircle className="size-4 text-primary" />
                    <span className="truncate font-mono text-[11px]">{s.session_id}</span>
                    <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{s.reason}</span>
                    <ArrowRight className="size-3.5 opacity-0 group-hover:opacity-100" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {(a.evidence ?? []).length > 0 && (
          <Collapsible>
            <CollapsibleTrigger className="group flex w-full cursor-pointer items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground">
              <Wrench className="size-3.5" /> Evidence · {a.evidence.length} tool call{a.evidence.length === 1 ? "" : "s"}
              <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" />
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2 space-y-2">
              {a.evidence.map((e, i) => (
                <Collapsible key={i} className="rounded-md border">
                  <CollapsibleTrigger className="group flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left">
                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">{e.tool}</code>
                    <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{e.summary}</span>
                    <ChevronDown className="size-3.5 shrink-0 transition-transform group-data-[state=open]:rotate-180" />
                  </CollapsibleTrigger>
                  <CollapsibleContent className="border-t px-3 py-2">
                    <div className="mb-1 text-xs">{e.summary}</div>
                    <pre className="overflow-x-auto rounded bg-muted p-2 font-mono text-[11px]">{JSON.stringify(e.args, null, 2)}</pre>
                  </CollapsibleContent>
                </Collapsible>
              ))}
            </CollapsibleContent>
          </Collapsible>
        )}
      </CardContent>
    </Card>
  );
}

const SEVERITY: Record<Insight["severity"], { icon: ReactNode; ring: string; badge: "destructive" | "warning" | "secondary"; label: string }> = {
  critical: { icon: <AlertOctagon className="size-4 text-destructive" />, ring: "border-l-destructive", badge: "destructive", label: "Critical" },
  warning: { icon: <AlertTriangle className="size-4 text-warning" />, ring: "border-l-warning", badge: "warning", label: "Warning" },
  info: { icon: <Info className="size-4 text-chart-3" />, ring: "border-l-chart-3", badge: "secondary", label: "Info" },
};

function InsightCard({ i }: { i: Insight }) {
  const { href } = useWorkspace();
  const sev = SEVERITY[i.severity] ?? SEVERITY.info;
  const internal = i.link && i.link.startsWith("/");
  return (
    <Card className={cn("flex flex-col border-l-[3px] p-4", sev.ring)}>
      <div className="flex items-start gap-2">
        {sev.icon}
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold leading-snug">{i.title}</div>
          <div className="mt-0.5 flex flex-wrap gap-1">
            <Badge variant={sev.badge}>{sev.label}</Badge>
            <Badge variant="outline">{titleCase(i.kind)}</Badge>
          </div>
        </div>
      </div>
      <p className="mt-2 flex-1 text-xs leading-relaxed text-muted-foreground">{i.description}</p>
      {(isNum(i.current) || isNum(i.previous)) && (
        <div className="mt-3 flex items-baseline gap-2 text-xs tabular">
          {i.metric && <span className="text-muted-foreground">{titleCase(i.metric)}</span>}
          <span className="font-semibold">{fmtNum(i.current, 2)}</span>
          {isNum(i.previous) && <span className="text-muted-foreground">vs {fmtNum(i.previous, 2)}</span>}
          {isNum(i.change_pct) && (
            <span className={cn("ml-auto font-medium", i.change_pct < 0 ? "text-destructive" : "text-success")}>{fmtChange(i.change_pct)}</span>
          )}
        </div>
      )}
      {i.link && (
        <Button asChild variant="outline" size="sm" className="mt-3 self-start">
          {internal ? (
            <Link to={href(i.link)}>
              Investigate <ArrowRight />
            </Link>
          ) : (
            <a href={i.link} target="_blank" rel="noreferrer">
              Open <ArrowRight />
            </a>
          )}
        </Button>
      )}
    </Card>
  );
}

export default function AIInsightsPage() {
  const { projectId, from, to } = useWorkspace();
  const [question, setQuestion] = useState("");
  const [history, setHistory] = useState<{ id: number; q: string; a: AskResponse }[]>([]);

  const ask = useMutation({
    mutationFn: (q: string) => aiApi.ask({ project_id: projectId!, question: q, date_from: from, date_to: to }),
    onSuccess: (a, q) => {
      setHistory((h) => [{ id: Date.now(), q, a }, ...h]);
      setQuestion("");
    },
  });

  const insightsQ = useQuery({
    queryKey: ["ai-insights", projectId, from, to],
    queryFn: () => aiApi.insights(projectId!, from, to),
    enabled: !!projectId,
  });
  const insights = [...(insightsQ.data?.insights ?? [])].sort((a, b) => {
    const rank = { critical: 0, warning: 1, info: 2 } as const;
    return (rank[a.severity] ?? 3) - (rank[b.severity] ?? 3);
  });

  const submit = (q: string) => {
    const t = q.trim();
    if (t && !ask.isPending) ask.mutate(t);
  };

  return (
    <div>
      <PageHeader title="AI Insights" description="Ask questions about your analytics in plain language. Answers cite the data they used." />

      <Card>
        <CardContent className="pt-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit(question);
            }}
          >
            <div className="relative">
              <Textarea
                aria-label="Ask a question"
                className="min-h-20 resize-none pr-28 text-[14px]"
                placeholder="e.g. Why did signups drop on mobile last week?"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    submit(question);
                  }
                }}
              />
              <Button type="submit" className="absolute bottom-2 right-2" loading={ask.isPending} disabled={!question.trim()}>
                <Send /> Ask
              </Button>
            </div>
          </form>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                disabled={ask.isPending}
                onClick={() => {
                  setQuestion(ex);
                  submit(ex);
                }}
                className="cursor-pointer rounded-full border bg-card px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground disabled:opacity-50"
              >
                <Lightbulb className="mr-1 inline size-3" />
                {ex}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            Answers use the selected date range ({from} → {to}). Filters are not applied to AI questions.
          </p>
        </CardContent>
      </Card>

      <div className="mt-4 space-y-4">
        {ask.isPending && (
          <Card className="p-4">
            <div className="mb-3 flex items-center gap-2 text-[13px]">
              <Sparkles className="size-4 animate-pulse text-primary" /> Analyzing “{ask.variables}”…
            </div>
            <LoadingRows rows={4} />
          </Card>
        )}
        {ask.isError && (
          <Card className="border-destructive/40 p-4 text-[13px]">
            <div className="font-medium text-destructive">The question couldn't be answered</div>
            <div className="mt-1 text-xs text-muted-foreground">{errorMessage(ask.error)}</div>
            <Button variant="outline" size="sm" className="mt-2" onClick={() => ask.variables && ask.mutate(ask.variables)}>
              <RefreshCw /> Retry
            </Button>
          </Card>
        )}
        {history.map((h) => (
          <Answer key={h.id} q={h.q} a={h.a} />
        ))}
      </div>

      <SectionTitle
        right={
          <Button variant="ghost" size="sm" onClick={() => insightsQ.refetch()} disabled={insightsQ.isFetching}>
            <RefreshCw className={cn(insightsQ.isFetching && "animate-spin")} /> Refresh
          </Button>
        }
      >
        Automatic insights
      </SectionTitle>
      {insightsQ.data?.generated_at && <p className="-mt-1 mb-2 text-[11px] text-muted-foreground">Generated {fmtRelative(insightsQ.data.generated_at)}</p>}
      {insightsQ.isPending ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Card key={i} className="p-4">
              <LoadingRows rows={3} />
            </Card>
          ))}
        </div>
      ) : insightsQ.isError ? (
        <Card>
          <ErrorState error={insightsQ.error} onRetry={() => insightsQ.refetch()} />
        </Card>
      ) : insights.length === 0 ? (
        <Card>
          <EmptyState icon={<Sparkles />} title="Nothing unusual detected" description="No anomalies were found in this period. Insights appear when traffic, conversion, errors or speed shift notably." />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {insights.map((i) => (
            <InsightCard key={i.id} i={i} />
          ))}
        </div>
      )}
      <div className="h-4" />
    </div>
  );
}
