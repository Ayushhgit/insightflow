import { useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronRight,
  Clock,
  FileText,
  Globe2,
  Link2,
  MousePointer2,
  MousePointerClick,
  Package,
  Sparkle,
  Users,
  VideoOff,
  Zap,
} from "lucide-react";
import { analyticsApi } from "@/api/endpoints";
import { isNotFound } from "@/api/client";
import type { Session, SessionEvent } from "@/api/types";
import { useTerms } from "@/hooks/useTerms";
import { useWorkspace } from "@/hooks/useWorkspace";
import { MARKER_STYLE, markerLabel, ReplayPlayer, type MarkerKind, type ReplayMarker, type ReplayPlayerHandle } from "@/features/replay/ReplayPlayer";
import { EmptyState, ErrorState, LoadingRows } from "@/components/common/StateViews";
import { DeviceIcon } from "@/components/common/DeviceIcon";
import { deviceLine, SignalBadges } from "./SessionsPage";
import { VisitorDetails } from "@/features/sessions/VisitorDetails";
import { shortPlace } from "@/features/sessions/labels";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { DataTable } from "@/components/common/DataTable";
import {
  channelLabel,
  eventLabel as builtinEventLabel,
  fmtClock,
  fmtDateTime,
  fmtDuration,
  fmtInt,
  fmtMs,
  isBuiltinEvent,
  plural,
  toMs,
  visitorLabel,
} from "@/lib/format";
import type { Terms } from "@/lib/terms";
import { cn } from "@/lib/utils";

function markerKind(event: string): MarkerKind | null {
  switch (event) {
    case "$pageview":
      return "pageview";
    case "$click":
      return "click";
    case "$rageclick":
      return "rage";
    case "$deadclick":
      return "dead";
    case "$exception":
    case "$resource_error":
      return "error";
    default:
      return event.startsWith("$") ? null : "custom";
  }
}

const NOISY = new Set(["$mousemove", "$scroll", "$engagement", "$web_vitals", "$performance", "$pageleave"]);

const isCrash = (e: SessionEvent) => e.event === "$exception" && !!e.props?.fatal;

/** Time spent on each page or screen, by the id of its view event. */
function timesSpent(events: SessionEvent[]): Map<string, number> {
  const out = new Map<string, number>();
  let open: { id: string; path: string | null; at: number } | null = null;
  let last = 0;
  for (const e of events) {
    const at = toMs(e.timestamp);
    if (at !== null) last = Math.max(last, at);
    if (at === null || (e.event !== "$pageview" && e.event !== "$pageleave")) continue;
    if (open && (e.event === "$pageview" || e.path === open.path)) {
      const told = e.event === "$pageleave" ? e.props?.duration_ms : undefined;
      out.set(open.id, typeof told === "number" ? told : at - open.at);
      open = null;
    }
    if (e.event === "$pageview") open = { id: e.uuid, path: e.path, at };
  }
  if (open) out.set(open.id, last - open.at);
  return out;
}

function str(v: unknown): string | null {
  return typeof v === "string" && v ? v : typeof v === "number" ? String(v) : null;
}

function propValue(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** One-line description of what an event was about (page, element text, error message…). */
function eventDetail(e: SessionEvent, t: Terms): string {
  const p = e.props ?? {};
  switch (e.event) {
    case "$pageview":
    case "$pageleave":
      return e.path ? t.pageName(e.path) : (e.url ?? "");
    case "$app_open": {
      const took = typeof p.start_ms === "number" ? `Ready after ${fmtMs(p.start_ms)}` : p.cold === false ? "Came back to it" : null;
      return [took, str(p.link)].filter(Boolean).join(", ");
    }
    case "$app_background":
      return "";
    case "$click":
    case "$rageclick":
    case "$deadclick":
      return str(p.text) ? `“${str(p.text)}”` : (str(p.selector) ?? "");
    case "$exception":
      return str(p.message) ?? "Exception";
    case "$resource_error":
      return str(p.url) ?? str(p.src) ?? "Resource failed";
    default: {
      const keys = Object.keys(p);
      if (!keys.length) return e.path ? t.pageName(e.path) : "";
      return keys
        .slice(0, 3)
        .map((k) => `${k}: ${propValue(p[k])}`)
        .join(", ");
    }
  }
}

function EventIcon({ kind, className }: { kind: MarkerKind | null; className?: string }) {
  const style = kind ? { color: MARKER_STYLE[kind].color } : undefined;
  const cls = cn("size-4 shrink-0", className);
  switch (kind) {
    case "pageview":
      return <FileText className={cls} style={style} />;
    case "click":
      return <MousePointer2 className={cls} style={style} />;
    case "rage":
      return <MousePointerClick className={cls} style={style} />;
    case "dead":
      return <MousePointer2 className={cls} style={style} />;
    case "error":
      return <AlertTriangle className={cls} style={style} />;
    case "custom":
      return <Sparkle className={cls} style={style} />;
    default:
      return <Zap className={cn(cls, "text-muted-foreground")} />;
  }
}

function Fact({ icon: Icon, children, title }: { icon: React.ComponentType<{ className?: string }>; children: React.ReactNode; title?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5" title={title}>
      <Icon className="size-4 text-muted-foreground" />
      {children}
    </span>
  );
}

/** The visit's context in one line of plain facts. */
function Summary({ s, t }: { s: Session; t: Terms }) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[14px] text-foreground/85">
      <Fact icon={Clock} title="Duration">
        {fmtDuration(s.duration_s)}
        {s.engaged_s !== null && s.engaged_s !== undefined && <span className="text-muted-foreground">({fmtDuration(s.engaged_s)} active)</span>}
      </Fact>
      <Fact icon={FileText}>{plural(s.pageviews, t.page)}</Fact>
      <span className="inline-flex items-center gap-1.5">
        <DeviceIcon type={s.device_type} className="size-4 text-muted-foreground" />
        {deviceLine(s)}
      </span>
      {s.app?.v && (
        <Fact icon={Package} title="App version">
          Version {s.app.v}
        </Fact>
      )}
      <Fact icon={Globe2}>{shortPlace(s)}</Fact>
      {(!s.app || s.channel !== "direct") && (
        <Fact icon={Link2} title="Traffic source">
          {channelLabel(s.channel)}
          {s.referrer_domain && <span className="text-muted-foreground">({s.referrer_domain})</span>}
        </Fact>
      )}
      {s.rage_clicks + s.dead_clicks + s.errors > 0 && <SignalBadges s={s} size="md" />}
    </div>
  );
}

/** Event properties as readable key/value pairs instead of a JSON blob. */
function Props({ props }: { props: Record<string, unknown> | null }) {
  const entries = Object.entries(props ?? {});
  if (!entries.length) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="flex max-w-[560px] flex-wrap gap-x-3 gap-y-0.5 text-[12.5px]">
      {entries.slice(0, 6).map(([k, v]) => (
        <span key={k} className="min-w-0 max-w-full truncate" title={`${k}: ${propValue(v)}`}>
          <span className="text-muted-foreground">{k}:</span> {propValue(v)}
        </span>
      ))}
      {entries.length > 6 && <span className="text-muted-foreground">+{entries.length - 6} more</span>}
    </span>
  );
}

export default function SessionDetailPage() {
  const { sessionId = "" } = useParams();
  const { projectId, href } = useWorkspace();
  const terms = useTerms();
  const navigate = useNavigate();
  const playerRef = useRef<ReplayPlayerHandle>(null);
  const [now, setNow] = useState(0);
  const [showAll, setShowAll] = useState(false);

  const detailQ = useQuery({
    queryKey: ["session", projectId, sessionId],
    queryFn: () => analyticsApi.session(projectId!, sessionId),
    enabled: !!projectId && !!sessionId,
  });
  const replayQ = useQuery({
    queryKey: ["replay", projectId, sessionId],
    queryFn: () => analyticsApi.replay(projectId!, sessionId),
    enabled: !!projectId && !!sessionId,
    staleTime: 10 * 60_000,
  });

  const session = detailQ.data?.session;
  const events = useMemo(() => [...(detailQ.data?.events ?? [])].sort((a, b) => (toMs(a.timestamp) ?? 0) - (toMs(b.timestamp) ?? 0)), [detailQ.data]);
  const replayEvents = replayQ.data?.events ?? [];
  const hasReplay = replayEvents.length > 1;
  const replayStart = useMemo(() => {
    if (!replayEvents.length) return toMs(session?.start ?? null) ?? 0;
    return Math.min(...replayEvents.map((e) => e.timestamp));
  }, [replayEvents, session]);

  const markers = useMemo<ReplayMarker[]>(() => {
    const out: ReplayMarker[] = [];
    for (const e of events) {
      const kind = markerKind(e.event);
      const t = toMs(e.timestamp);
      if (!kind || t === null) continue;
      const label = eventDetail(e, terms) || builtinEventLabel(e.event, terms.kind);
      out.push({ id: e.uuid, offset: Math.max(0, t - replayStart), kind, label: isCrash(e) ? `Crash: ${label}` : label });
    }
    return out;
  }, [events, replayStart, terms]);

  const listed = showAll ? events : events.filter((e) => !NOISY.has(e.event));
  const spent = useMemo(() => timesSpent(events), [events]);
  const activeIdx = useMemo(() => {
    if (!hasReplay) return -1;
    let idx = -1;
    listed.forEach((e, i) => {
      const t = toMs(e.timestamp);
      if (t !== null && t - replayStart <= now) idx = i;
    });
    return idx;
  }, [listed, now, replayStart, hasReplay]);

  const back = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate(href("/sessions"));
  };

  if (detailQ.isError && !detailQ.data) {
    return (
      <div>
        <Button variant="ghost" size="sm" onClick={back} className="mb-3">
          <ArrowLeft /> Sessions
        </Button>
        <Card>
          {isNotFound(detailQ.error) ? (
            <EmptyState title="Session not found" description="It may have been deleted, or it belongs to another project." />
          ) : (
            <ErrorState error={detailQ.error} onRetry={() => detailQ.refetch()} />
          )}
        </Card>
      </div>
    );
  }

  const replayHeight = "min(62vh, 640px)";

  return (
    <div>
      <Button variant="ghost" size="sm" onClick={back} className="-ml-2 mb-3 text-muted-foreground">
        <ArrowLeft /> Sessions
      </Button>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.015em]">
            {session ? visitorLabel(session.visitor_id, session.user_id, terms.kind) : <Skeleton className="h-8 w-48" />}
          </h1>
          {session && (
            <p className="mt-1 text-[14px] text-muted-foreground">
              {session.is_new ? `First ${terms.visit}` : `Returning ${terms.visitor}`}, {fmtDateTime(session.start)}
            </p>
          )}
        </div>
        {session && (
          <Button variant="outline" size="sm" asChild>
            <Link to={href("/sessions", { visitor_id: session.visitor_id })}>
              <Users /> All {terms.visits} by this {terms.visitor}
            </Link>
          </Button>
        )}
      </header>
      {session && (
        <div className="mb-5">
          <Summary s={session} t={terms} />
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          {replayQ.isPending ? (
            <Skeleton className="w-full rounded-lg" style={{ height: `calc(${replayHeight} + 120px)` }} />
          ) : hasReplay ? (
            <ReplayPlayer
              ref={playerRef}
              events={replayEvents}
              markers={markers}
              onTime={setNow}
              touch={session?.device_type === "mobile" || session?.device_type === "tablet"}
            />
          ) : replayQ.isError && !isNotFound(replayQ.error) ? (
            <Card>
              <ErrorState error={replayQ.error} onRetry={() => replayQ.refetch()} />
            </Card>
          ) : (
            <Card>
              <EmptyState
                icon={<VideoOff />}
                title={`This ${terms.visit} wasn't recorded`}
                description={
                  <>
                    {session?.app
                      ? "Recording may be off, or this session fell outside the replay sample."
                      : "Recording may be off, this visit fell outside the replay sample, or the browser blocked the recorder."}{" "}
                    The timeline and details are still here.{" "}
                    <Link to={href("/settings", { tab: "project" })} className="text-primary hover:underline">
                      Replay settings
                    </Link>
                  </>
                }
              />
            </Card>
          )}
        </div>

        <Card className="flex min-h-0 flex-col xl:max-h-[calc(min(62vh,640px)+124px)]">
          <CardHeader className="items-center pb-2">
            <div>
              <CardTitle>What happened</CardTitle>
              <CardDescription>{hasReplay ? "Select a moment to jump the replay to it" : "In the order it happened"}</CardDescription>
            </div>
          </CardHeader>
          <div className="flex items-center justify-between border-b px-5 pb-3">
            <span className="text-[12.5px] text-muted-foreground tabular">
              {listed.length === events.length ? plural(events.length, "event") : `${fmtInt(listed.length)} of ${fmtInt(events.length)} events`}
            </span>
            <div className="flex items-center gap-2">
              <Switch id="show-all" checked={showAll} onCheckedChange={setShowAll} />
              <Label htmlFor="show-all" className="text-[12.5px] font-normal text-muted-foreground">
                Include background events
              </Label>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
            {detailQ.isPending ? (
              <LoadingRows rows={10} className="px-2" />
            ) : listed.length === 0 ? (
              <EmptyState compact title="Nothing recorded yet" />
            ) : (
              <ol className="space-y-px">
                {listed.map((e, i) => {
                  const kind = markerKind(e.event);
                  const t = toMs(e.timestamp);
                  const offset = t !== null ? Math.max(0, t - replayStart) : 0;
                  const ms = spent.get(e.uuid);
                  const label = [eventDetail(e, terms), ms && ms >= 1000 ? fmtDuration(ms / 1000) : ""].filter(Boolean).join(", ");
                  const content = (
                    <>
                      <EventIcon kind={kind} className="mt-0.5" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-medium">
                          {isCrash(e) ? "Crash" : kind && kind !== "custom" ? markerLabel(kind, terms) : builtinEventLabel(e.event, terms.kind)}
                        </span>
                        {label && (
                          <span className="block truncate text-[12.5px] text-muted-foreground" title={label}>
                            {label}
                          </span>
                        )}
                      </span>
                      <span className="pt-0.5 text-[12px] text-muted-foreground tabular">{fmtClock(offset)}</span>
                    </>
                  );
                  return (
                    <li key={e.uuid || i}>
                      {hasReplay ? (
                        <button
                          type="button"
                          onClick={() => playerRef.current?.seek(Math.max(0, offset - 1000))}
                          className={cn(
                            "flex w-full cursor-pointer items-start gap-2.5 rounded-md px-2.5 py-2 text-left hover:bg-muted",
                            i === activeIdx && "bg-accent hover:bg-accent",
                          )}
                        >
                          {content}
                        </button>
                      ) : (
                        <div className="flex items-start gap-2.5 px-2.5 py-2">{content}</div>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>{terms.kind === "app" ? "Session" : "Visit"} details</CardTitle>
        </CardHeader>
        <div className="px-5 pb-5">{session ? <VisitorDetails s={session} sessionId={sessionId} t={terms} /> : <LoadingRows rows={4} />}</div>
      </Card>

      <Collapsible className="mt-4">
        <CollapsibleTrigger asChild>
          <Button variant="ghost" size="sm" className="group -ml-2 text-muted-foreground">
            <ChevronRight className="transition-transform group-data-[state=open]:rotate-90" />
            <span className="group-data-[state=open]:hidden">Show raw event log</span>
            <span className="hidden group-data-[state=open]:inline">Hide raw event log</span>
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-2">
          <DataTable
            title="Raw event log"
            description={`Every event the tracker sent during this ${terms.visit}, including background ones`}
            exportName={`session-${sessionId}-events`}
            rows={events}
            loading={detailQ.isPending}
            rowKey={(r, i) => r.uuid || String(i)}
            pageSize={20}
            columns={[
              {
                key: "timestamp",
                header: "At",
                value: (r) => String(r.timestamp),
                cell: (r) => {
                  const t = toMs(r.timestamp);
                  return (
                    <span className="whitespace-nowrap tabular" title={fmtDateTime(r.timestamp)}>
                      {t !== null ? fmtClock(Math.max(0, t - replayStart)) : "—"}
                    </span>
                  );
                },
              },
              {
                key: "event",
                header: "Event",
                cell: (r) => (
                  <span className="whitespace-nowrap">
                    {builtinEventLabel(r.event, terms.kind)}
                    {isBuiltinEvent(r.event) && <span className="ml-1.5 font-mono text-[11.5px] text-muted-foreground">{r.event}</span>}
                  </span>
                ),
              },
              { key: "path", header: terms.Page, cell: (r) => <span className="whitespace-nowrap">{r.path ? terms.pageName(r.path) : "—"}</span> },
              {
                key: "props",
                header: "Details",
                value: (r) => (r.props ? JSON.stringify(r.props) : ""),
                cell: (r) => <Props props={r.props} />,
              },
            ]}
          />
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
