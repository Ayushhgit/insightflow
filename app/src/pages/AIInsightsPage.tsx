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
import { useTerms } from "@/hooks/useTerms";
import { useWorkspace } from "@/hooks/useWorkspace";
import { PageHeader, SectionTitle } from "@/components/common/PageHeader";
import { EmptyState, ErrorState, LoadingRows } from "@/components/common/StateViews";
import { SimpleBarChart } from "@/components/charts/SimpleBarChart";
import { CHART_COLORS, tooltipStyle } from "@/components/charts/palette";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/input";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { fmtChange, fmtCompact, fmtNum, fmtRelative, titleCase } from "@/lib/format";
import { cn, isNum } from "@/lib/utils";
import { rangeLabel } from "@/lib/dates";

const APP_EXAMPLES = [
  "Why did usage change compared with the previous period?",
  "Where are people getting frustrated?",
  "Which version crashes the most, and on which phones?",
  "On which screens do people leave the app?",
];
const EXAMPLES = [
  "Why did traffic change compared with the previous period?",
  "Where are visitors getting frustrated?",
  "Which pages are the slowest, and on which devices?",
  "Which forms do people give up on?",
];

const md: Components = {
  p: ({ children }) => <p className="mb-3 leading-relaxed last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="mb-2 list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="mb-2 list-decimal space-y-1 pl-5">{children}</ol>,
  h1: ({ children }) => <h3 className="mb-2 mt-4 text-[15px] font-semibold">{children}</h3>,
  h2: ({ children }) => <h3 className="mb-2 mt-4 text-[15px] font-semibold">{children}</h3>,
  h3: ({ children }) => <h4 className="mb-1.5 mt-3 text-[14px] font-semibold">{children}</h4>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  code: ({ children }) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[12px]">{children}</code>,
  a: ({ children, href }) => (
    <a href={href} className="text-primary underline-offset-2 hover:underline" target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="my-2 overflow-x-auto">
      <table className="w-full text-[13px]">{children}</table>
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
    <div className="rounded-md border p-4">
      <div className="mb-2 text-[13.5px] font-medium">{chart.title}</div>
      {chart.kind === "line" ? (
        <div style={{ height: 200 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey={chart.x} tickLine={false} axisLine={false} minTickGap={20} />
              <YAxis tickLine={false} axisLine={false} width={40} tickFormatter={(v: number) => fmtCompact(v)} />
              <Tooltip {...tooltipStyle} formatter={(v, n) => [fmtNum(Number(v), 2), n]} />
              {ys.map((y, i) => (
                <Line
                  key={y}
                  type="linear"
                  dataKey={y}
                  name={titleCase(y)}
                  stroke={CHART_COLORS[i % CHART_COLORS.length]}
                  strokeWidth={2}
                  dot={data.length <= 14 ? { r: 2.5, strokeWidth: 0, fill: CHART_COLORS[i % CHART_COLORS.length] } : false}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <SimpleBarChart
          data={data}
          xKey={chart.x}
          yKeys={ys.map((y) => ({ key: y, label: titleCase(y) }))}
          height={200}
          yFormat={(v) => fmtNum(v, 2)}
        />
      )}
    </div>
  );
}

function SubHeading({ children }: { children: ReactNode }) {
  return <div className="mb-2 text-[13.5px] font-semibold">{children}</div>;
}

function Answer({ q, a }: { q: string; a: AskResponse }) {
  const { href } = useWorkspace();
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-1 border-b px-5 py-4">
        <span className="min-w-0 flex-1 text-[16px] font-semibold leading-snug">{q}</span>
        <span className="inline-flex items-center gap-1.5 pt-0.5 text-[12.5px] text-muted-foreground">
          {a.mode === "llm" ? (
            <>
              <Bot className="size-3.5" /> Answered by AI{a.model ? ` (${a.model})` : ""}
            </>
          ) : (
            <>
              <ListChecks className="size-3.5" /> Answered by built-in rules
            </>
          )}
        </span>
      </div>
      <CardContent className="space-y-6 pt-5 text-[14.5px]">
        <div className="max-w-[72ch]">
          {a.answer_markdown ? (
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={md}>
              {a.answer_markdown}
            </ReactMarkdown>
          ) : (
            <p className="text-muted-foreground">No written answer came back. The numbers below are still from your data.</p>
          )}
        </div>

        {(a.facts ?? []).length > 0 && (
          <div>
            <SubHeading>The numbers behind this</SubHeading>
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-md border bg-border md:grid-cols-4">
              {a.facts.map((f, i) => (
                <div key={i} className="bg-card px-4 py-3">
                  <dt className="truncate text-[12.5px] text-muted-foreground" title={f.label}>
                    {f.label}
                  </dt>
                  <dd className="text-[17px] font-semibold">
                    {f.value === null || f.value === undefined ? "—" : typeof f.value === "number" ? fmtNum(f.value, 2) : String(f.value)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )}

        {(a.hypotheses ?? []).length > 0 && (
          <div className="rounded-md bg-warning/10 px-4 py-3">
            <div className="mb-1.5 flex items-center gap-1.5 text-[13.5px] font-semibold">
              <FlaskConical className="size-4 text-warning" /> Possible explanations, not yet checked
            </div>
            <ul className="list-disc space-y-1 pl-5 text-[14px]">
              {a.hypotheses.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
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
            <SubHeading>Sessions worth watching</SubHeading>
            <ul className="-mx-2">
              {a.sessions.map((s) => (
                <li key={s.session_id}>
                  <Link
                    to={href(`/sessions/${encodeURIComponent(s.session_id)}`)}
                    className="group flex items-center gap-3 rounded-md px-2 py-2 hover:bg-muted"
                  >
                    <PlayCircle className="size-4 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1 truncate text-[14px]">{s.reason || "Watch this session"}</span>
                    <span className="hidden shrink-0 font-mono text-[11.5px] text-muted-foreground sm:inline">{s.session_id.slice(0, 10)}</span>
                    <ArrowRight className="size-4 text-muted-foreground opacity-0 group-hover:opacity-100" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {(a.evidence ?? []).length > 0 && (
          <Collapsible>
            <CollapsibleTrigger className="group flex cursor-pointer items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground">
              <Wrench className="size-3.5" /> How this was worked out ({a.evidence.length} {a.evidence.length === 1 ? "lookup" : "lookups"})
              <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" />
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2 space-y-2">
              {a.evidence.map((e, i) => (
                <Collapsible key={i} className="rounded-md border">
                  <CollapsibleTrigger className="group flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left">
                    <span className="min-w-0 flex-1 truncate text-[13px]">{e.summary || e.tool}</span>
                    <code className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">{e.tool}</code>
                    <ChevronDown className="size-3.5 shrink-0 transition-transform group-data-[state=open]:rotate-180" />
                  </CollapsibleTrigger>
                  <CollapsibleContent className="border-t px-3 py-2">
                    <pre className="overflow-x-auto rounded bg-muted p-2 font-mono text-[11.5px]">{JSON.stringify(e.args, null, 2)}</pre>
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

const SEVERITY: Record<Insight["severity"], { icon: ReactNode; label: string; tone: string }> = {
  critical: { icon: <AlertOctagon className="size-[18px] text-destructive" />, label: "Needs attention", tone: "text-destructive" },
  warning: {
    icon: <AlertTriangle className="size-[18px] text-warning" />,
    label: "Worth a look",
    tone: "text-[color-mix(in_oklch,var(--warning)_70%,var(--foreground))]",
  },
  info: { icon: <Info className="size-[18px] text-chart-5" />, label: "For your information", tone: "text-muted-foreground" },
};

const isPctMetric = (m: string | null | undefined) => !!m && /(_pct|_rate)$/.test(m);

/** "rage_session_pct" → "Rage sessions"; the unit moves to the value. */
function metricLabel(m: string) {
  const base = m
    .replace(/_(pct|rate)$/, "")
    .replace(/_s$/, "")
    .replace(/_/g, " ");
  return base.charAt(0).toUpperCase() + base.slice(1);
}

function fmtMetricValue(m: string | null | undefined, v: number | null | undefined) {
  if (!isNum(v)) return "—";
  return isPctMetric(m) ? `${fmtNum(v, 1)}%` : fmtNum(v, 2);
}

function InsightRow({ i }: { i: Insight }) {
  const { href } = useWorkspace();
  const sev = SEVERITY[i.severity] ?? SEVERITY.info;
  const internal = i.link && i.link.startsWith("/");
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 px-5 py-4 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
      <span className="pt-0.5" aria-hidden>
        {sev.icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className={cn("text-[12.5px] font-medium", sev.tone)}>{sev.label}</div>
        <div className="text-[15px] font-semibold leading-snug">{i.title}</div>
        <p className="mt-1 max-w-[75ch] text-[14px] leading-relaxed text-muted-foreground">{i.description}</p>
        {(isNum(i.current) || isNum(i.previous)) && (
          <div className="mt-2 flex flex-wrap items-baseline gap-x-2 text-[13.5px]">
            {i.metric && <span className="text-muted-foreground">{metricLabel(i.metric)}:</span>}
            <span className="font-semibold">{fmtMetricValue(i.metric, i.current)}</span>
            {isNum(i.previous) && <span className="text-muted-foreground">from {fmtMetricValue(i.metric, i.previous)}</span>}
            {isNum(i.change_pct) && (
              <span className={cn("font-medium", i.change_pct < 0 ? "text-destructive" : "text-success")}>({fmtChange(i.change_pct)})</span>
            )}
          </div>
        )}
      </div>
      {i.link && (
        <Button
          asChild
          variant="outline"
          size="sm"
          className="col-start-2 mt-3 justify-self-start sm:col-start-3 sm:row-start-1 sm:mt-0 sm:self-start"
        >
          {internal ? (
            <Link to={href(i.link)}>Investigate</Link>
          ) : (
            <a href={i.link} target="_blank" rel="noreferrer">
              Open
            </a>
          )}
        </Button>
      )}
    </li>
  );
}

export default function AIInsightsPage() {
  const t = useTerms();
  const isApp = t.kind === "app";
  const { projectId, from, to, preset } = useWorkspace();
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
    const text = q.trim();
    if (text && !ask.isPending) ask.mutate(text);
  };

  const periodLabel = rangeLabel(preset, from, to);

  return (
    <div>
      <PageHeader title="Ask AI" description={`Ask about your ${t.site} in plain words. Every answer shows the numbers it used.`} scope="date" />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <Card className="self-start focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/15">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit(question);
            }}
          >
            <Textarea
              aria-label="Ask a question"
              className="min-h-28 resize-none border-0 bg-transparent px-5 pt-4 text-[17px] leading-relaxed focus-visible:outline-none focus-visible:ring-0"
              placeholder="What would you like to know? For example: why did signups drop on mobile?"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submit(question);
                }
              }}
            />
            <div className="flex flex-wrap items-center gap-3 border-t px-5 py-3">
              <span className="min-w-0 flex-1 text-[12.5px] text-muted-foreground">
                Uses data from {periodLabel === "Today" ? "today" : periodLabel.startsWith("Last") ? `the ${periodLabel.toLowerCase()}` : periodLabel}
                . Filters don't apply here. Enter to send, Shift+Enter for a new line.
              </span>
              <Button type="submit" loading={ask.isPending} disabled={!question.trim()}>
                <Send /> Ask
              </Button>
            </div>
          </form>
        </Card>

        <div>
          <div className="mb-1.5 text-[13.5px] font-semibold">Try asking</div>
          <ul className="-mx-2">
            {(isApp ? APP_EXAMPLES : EXAMPLES).map((ex) => (
              <li key={ex}>
                <button
                  type="button"
                  disabled={ask.isPending}
                  onClick={() => {
                    setQuestion(ex);
                    submit(ex);
                  }}
                  className="w-full cursor-pointer rounded-md px-2 py-1.5 text-left text-[14px] text-primary transition-colors hover:bg-accent disabled:opacity-50"
                >
                  {ex}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-6 space-y-4">
        {ask.isPending && (
          <Card className="p-5">
            <div className="mb-3 flex items-center gap-2 text-[14px]">
              <Sparkles className="size-4 animate-pulse text-primary" /> Looking into “{ask.variables}”
            </div>
            <LoadingRows rows={4} />
          </Card>
        )}
        {ask.isError && (
          <Card className="border-destructive/40 p-5 text-[14px]">
            <div className="font-semibold text-destructive">That question couldn't be answered</div>
            <div className="mt-1 text-[13.5px] text-muted-foreground">{errorMessage(ask.error)}</div>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => ask.variables && ask.mutate(ask.variables)}>
              <RefreshCw /> Try again
            </Button>
          </Card>
        )}
        {history.map((h) => (
          <Answer key={h.id} q={h.q} a={h.a} />
        ))}
      </div>

      <SectionTitle
        description={
          insightsQ.data?.generated_at
            ? `Changes we spotted automatically. Checked ${fmtRelative(insightsQ.data.generated_at)}.`
            : `Changes we spotted automatically in ${isApp ? "use, conversion, crashes" : "traffic, conversion, errors"} and speed.`
        }
        right={
          <Button variant="ghost" size="sm" onClick={() => insightsQ.refetch()} disabled={insightsQ.isFetching}>
            <RefreshCw className={cn(insightsQ.isFetching && "animate-spin")} /> Check again
          </Button>
        }
      >
        What changed
      </SectionTitle>
      {insightsQ.isPending ? (
        <Card className="p-5">
          <LoadingRows rows={4} />
        </Card>
      ) : insightsQ.isError ? (
        <Card>
          <ErrorState error={insightsQ.error} onRetry={() => insightsQ.refetch()} />
        </Card>
      ) : insights.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Sparkles />}
            title="Nothing unusual in this period"
            description={`You'll see a note here when ${isApp ? "use, conversion, crashes or start times" : "traffic, conversion, errors or page speed"} shift noticeably.`}
          />
        </Card>
      ) : (
        <Card>
          <ul className="divide-y">
            {insights.map((i) => (
              <InsightRow key={i.id} i={i} />
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
