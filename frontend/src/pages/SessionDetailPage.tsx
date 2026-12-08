import { useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, Eye, FileText, MousePointer2, MousePointerClick, Sparkle, VideoOff, Zap } from "lucide-react";
import { analyticsApi } from "@/api/endpoints";
import { isNotFound } from "@/api/client";
import type { Session, SessionEvent } from "@/api/types";
import { useWorkspace } from "@/hooks/useWorkspace";
import { MARKER_STYLE, ReplayPlayer, type MarkerKind, type ReplayMarker, type ReplayPlayerHandle } from "@/features/replay/ReplayPlayer";
import { EmptyState, ErrorState, LoadingRows } from "@/components/common/StateViews";
import { DeviceIcon } from "@/components/common/DeviceIcon";
import { SignalBadges } from "./SessionsPage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataTable } from "@/components/common/DataTable";
import { channelLabel, fmtClock, fmtDateTime, fmtDuration, fmtInt, orUnknown, titleCase, toMs } from "@/lib/format";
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

const NOISY = new Set(["$mousemove", "$scroll", "$engagement", "$web_vitals", "$performance"]);

function str(v: unknown): string | null {
  return typeof v === "string" && v ? v : typeof v === "number" ? String(v) : null;
}

function eventLabel(e: SessionEvent): string {
  const p = e.props ?? {};
  switch (e.event) {
    case "$pageview":
    case "$pageleave":
      return e.path ?? e.url ?? "";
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
      if (!keys.length) return e.path ?? "";
      return keys
        .slice(0, 3)
        .map((k) => `${k}=${typeof p[k] === "object" ? JSON.stringify(p[k]) : String(p[k])}`)
        .join(" · ");
    }
  }
}

function EventIcon({ kind, className }: { kind: MarkerKind | null; className?: string }) {
  const style = kind ? { color: MARKER_STYLE[kind].color } : undefined;
  const cls = cn("size-3.5 shrink-0", className);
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

function Meta({ s }: { s: Session }) {
  const rows: [string, React.ReactNode][] = [
    ["Visitor", <span className="break-all font-mono text-[11px]">{s.visitor_id}</span>],
    ["User ID", s.user_id ? <span className="break-all font-mono text-[11px]">{s.user_id}</span> : "Anonymous"],
    ["Visitor type", s.is_new ? "New visitor" : "Returning visitor"],
    ["Started", fmtDateTime(s.start)],
    ["Duration", fmtDuration(s.duration_s)],
    ["Engaged time", fmtDuration(s.engaged_s)],
    [
      "Device",
      <span className="inline-flex items-center gap-1.5">
        <DeviceIcon type={s.device_type} className="size-3.5" />
        {titleCase(orUnknown(s.device_type))}
      </span>,
    ],
    ["Browser", orUnknown(s.browser)],
    ["OS", orUnknown(s.os)],
    ["Country", orUnknown(s.country)],
    ["Channel", channelLabel(s.channel)],
    ["Referrer", orUnknown(s.referrer_domain)],
    ["Entry URL", <span className="break-all font-mono text-[11px]">{s.entry_url ?? "—"}</span>],
    ["Exit URL", <span className="break-all font-mono text-[11px]">{s.exit_url ?? "—"}</span>],
    ["Pageviews", fmtInt(s.pageviews)],
    ["Events", fmtInt(s.events)],
    ["Clicks", fmtInt(s.clicks)],
    ["Signals", <SignalBadges s={s} />],
  ];
  return (
    <dl className="divide-y text-xs">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[96px_1fr] gap-2 py-1.5">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function SessionDetailPage() {
  const { sessionId = "" } = useParams();
  const { projectId, href } = useWorkspace();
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
  const events = useMemo(
    () => [...(detailQ.data?.events ?? [])].sort((a, b) => (toMs(a.timestamp) ?? 0) - (toMs(b.timestamp) ?? 0)),
    [detailQ.data],
  );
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
      out.push({ id: e.uuid, offset: Math.max(0, t - replayStart), kind, label: eventLabel(e) || e.event });
    }
    return out;
  }, [events, replayStart]);

  const listed = showAll ? events : events.filter((e) => !NOISY.has(e.event));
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

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" onClick={back}>
          <ArrowLeft /> Sessions
        </Button>
        <h1 className="truncate text-[17px] font-semibold tracking-tight">Session</h1>
        <code className="max-w-72 truncate rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]" title={sessionId}>
          {sessionId}
        </code>
        {session && (
          <>
            <Badge variant="outline">{fmtDateTime(session.start)}</Badge>
            <Badge variant="outline">{fmtDuration(session.duration_s)}</Badge>
            {session.has_replay ? <Badge>Replay</Badge> : <Badge variant="secondary">No replay</Badge>}
          </>
        )}
        <div className="flex-1" />
        {session && (
          <Button variant="outline" size="sm" asChild>
            <Link to={href("/sessions", { visitor_id: session.visitor_id })}>
              <Eye /> All sessions of this visitor
            </Link>
          </Button>
        )}
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          {replayQ.isPending ? (
            <Skeleton className="h-[min(62vh,640px)] w-full rounded-lg" />
          ) : hasReplay ? (
            <ReplayPlayer ref={playerRef} events={replayEvents} markers={markers} onTime={setNow} />
          ) : replayQ.isError && !isNotFound(replayQ.error) ? (
            <Card>
              <ErrorState error={replayQ.error} onRetry={() => replayQ.refetch()} />
            </Card>
          ) : (
            <Card>
              <EmptyState
                icon={<VideoOff />}
                title="No replay recorded for this session"
                description={
                  <>
                    Recording may be disabled, this session was outside the replay sample rate, or the visitor's browser blocked the recorder.
                    Events and metadata are still available.{" "}
                    <Link to={href("/settings", { tab: "project" })} className="text-primary hover:underline">
                      Replay settings
                    </Link>
                  </>
                }
              />
            </Card>
          )}
        </div>

        <Card className="flex min-h-0 flex-col xl:max-h-[calc(min(62vh,640px)+130px)]">
          <Tabs defaultValue="events" className="flex min-h-0 flex-1 flex-col">
            <CardHeader className="pb-0">
              <TabsList className="w-full">
                <TabsTrigger value="events" className="flex-1">
                  Events {events.length > 0 && <span className="text-muted-foreground">({events.length})</span>}
                </TabsTrigger>
                <TabsTrigger value="details" className="flex-1">
                  Details
                </TabsTrigger>
              </TabsList>
            </CardHeader>
            <TabsContent value="events" className="flex min-h-0 flex-1 flex-col">
              <div className="flex items-center justify-between px-4 pb-2">
                <span className="text-[11px] text-muted-foreground">{hasReplay ? "Click an event to jump to it" : "Session timeline"}</span>
                <div className="flex items-center gap-1.5">
                  <Switch id="show-all" checked={showAll} onCheckedChange={setShowAll} />
                  <Label htmlFor="show-all" className="text-[11px] font-normal">
                    All events
                  </Label>
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
                {detailQ.isPending ? (
                  <LoadingRows rows={10} className="px-2" />
                ) : listed.length === 0 ? (
                  <EmptyState compact title="No events" />
                ) : (
                  <ol className="space-y-px">
                    {listed.map((e, i) => {
                      const kind = markerKind(e.event);
                      const t = toMs(e.timestamp);
                      const offset = t !== null ? Math.max(0, t - replayStart) : 0;
                      const label = eventLabel(e);
                      const content = (
                        <>
                          <EventIcon kind={kind} className="mt-0.5" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-medium">{kind ? MARKER_STYLE[kind].label : e.event}</span>
                            {label && (
                              <span className="block truncate font-mono text-[11px] text-muted-foreground" title={label}>
                                {label}
                              </span>
                            )}
                          </span>
                          <span className="font-mono text-[10px] text-muted-foreground tabular">{fmtClock(offset)}</span>
                        </>
                      );
                      return (
                        <li key={e.uuid || i}>
                          {hasReplay ? (
                            <button
                              type="button"
                              onClick={() => playerRef.current?.seek(Math.max(0, offset - 1000))}
                              className={cn(
                                "flex w-full cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted",
                                i === activeIdx && "bg-accent",
                              )}
                            >
                              {content}
                            </button>
                          ) : (
                            <div className="flex items-start gap-2 px-2 py-1.5">{content}</div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            </TabsContent>
            <TabsContent value="details" className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
              {session ? <Meta s={session} /> : <LoadingRows rows={10} />}
            </TabsContent>
          </Tabs>
        </Card>
      </div>

      <DataTable
        className="mt-4"
        title="Raw events"
        exportName={`session-${sessionId}-events`}
        rows={events}
        loading={detailQ.isPending}
        rowKey={(r, i) => r.uuid || String(i)}
        pageSize={15}
        columns={[
          { key: "timestamp", header: "Time", value: (r) => String(r.timestamp), cell: (r) => fmtDateTime(r.timestamp) },
          { key: "event", header: "Event", cell: (r) => <span className="font-mono text-xs">{r.event}</span> },
          { key: "path", header: "Path", cell: (r) => <span className="font-mono text-xs">{r.path ?? "—"}</span> },
          {
            key: "props",
            header: "Properties",
            value: (r) => (r.props ? JSON.stringify(r.props) : ""),
            cell: (r) => (
              <span className="line-clamp-1 max-w-[520px] font-mono text-[11px] text-muted-foreground">{r.props ? JSON.stringify(r.props) : "—"}</span>
            ),
          },
        ]}
      />
    </div>
  );
}
