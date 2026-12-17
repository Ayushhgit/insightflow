import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { EventType, Player, isPlayable, type ReplayEvent } from "@insightflow/replay";
import { FastForward, Maximize2, Pause, Play, RotateCcw } from "lucide-react";
import type { ReplayEventJson } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Tip } from "@/components/ui/tooltip";
import { useTerms } from "@/hooks/useTerms";
import { fmtClock } from "@/lib/format";
import type { Terms } from "@/lib/terms";
import { clamp, cn } from "@/lib/utils";

export type MarkerKind = "pageview" | "click" | "rage" | "dead" | "error" | "custom";

export interface ReplayMarker {
  id: string;
  offset: number; // ms from replay start
  kind: MarkerKind;
  label: string;
}

export const MARKER_STYLE: Record<MarkerKind, { color: string; label: string }> = {
  pageview: { color: "var(--chart-1)", label: "Page view" },
  click: { color: "var(--muted-foreground)", label: "Click" },
  rage: { color: "var(--destructive)", label: "Rage click" },
  dead: { color: "var(--warning)", label: "Dead click" },
  error: { color: "oklch(0.5 0.2 20)", label: "Error" },
  custom: { color: "var(--chart-3)", label: "Your event" },
};
const APP_MARKER_LABEL: Partial<Record<MarkerKind, string>> = { pageview: "Screen view", click: "Tap", rage: "Rage tap", dead: "Dead tap" };
export const markerLabel = (k: MarkerKind, t: Terms): string => (t.kind === "app" ? APP_MARKER_LABEL[k] : undefined) ?? MARKER_STYLE[k].label;

export interface ReplayPlayerHandle {
  seek: (offsetMs: number, play?: boolean) => void;
}

const SPEEDS = [1, 2, 4, 8] as const;

function readMetaSize(events: ReplayEventJson[]): { width: number; height: number } | null {
  const meta = events.find((e) => e.type === EventType.Meta);
  const d = meta?.data as { width?: number; height?: number } | undefined;
  if (d && typeof d.width === "number" && typeof d.height === "number" && d.width > 0 && d.height > 0) {
    return { width: d.width, height: d.height };
  }
  return null;
}

export const ReplayPlayer = forwardRef<
  ReplayPlayerHandle,
  {
    events: ReplayEventJson[];
    markers: ReplayMarker[];
    onTime?: (offsetMs: number) => void;
    /** Recorded on a phone or tablet: show fingertips instead of a mouse arrow. */
    touch?: boolean;
    className?: string;
  }
>(function ReplayPlayer({ events, markers, onTime, touch = false, className }, ref) {
  const words = useTerms();
  const frameRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const replayerRef = useRef<Player | null>(null);
  const rafRef = useRef<number>(0);

  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [total, setTotal] = useState(0);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [skipInactive, setSkipInactive] = useState(true);
  const [skipping, setSkipping] = useState(false);
  const [dims, setDims] = useState<{ width: number; height: number }>(() => readMetaSize(events) ?? { width: 1280, height: 800 });
  const [avail, setAvail] = useState<{ width: number; height: number }>({ width: 800, height: 500 });
  const [scrub, setScrub] = useState<number | null>(null);

  const onTimeRef = useRef(onTime);
  onTimeRef.current = onTime;

  const sorted = useMemo(() => [...events].sort((a, b) => a.timestamp - b.timestamp), [events]);
  const hasFullSnapshot = useMemo(() => isPlayable(sorted), [sorted]);

  // ---- Create / destroy the player ----
  useEffect(() => {
    const root = rootRef.current;
    if (!root || sorted.length < 2 || !hasFullSnapshot) return;
    let r: Player;
    try {
      r = new Player(sorted as unknown as ReplayEvent[], {
        root,
        touch,
        skipInactive: true,
        onResize: (size) => setDims(size),
        onFinish: () => {
          setPlaying(false);
          setCurrent(r.duration);
        },
        onSkip: setSkipping,
      });
    } catch (e) {
      setInitError(e instanceof Error ? e.message : "Failed to initialise the replay");
      return;
    }
    replayerRef.current = r;
    setTotal(Math.max(0, r.duration));
    setCurrent(0);
    setPlaying(false);
    const size = readMetaSize(sorted);
    if (size) setDims(size);
    let alive = true;
    void r.ready.then(() => {
      if (alive) setReady(true);
    });

    return () => {
      alive = false;
      cancelAnimationFrame(rafRef.current);
      r.destroy();
      root.innerHTML = "";
      replayerRef.current = null;
      setReady(false);
    };
  }, [sorted, hasFullSnapshot, touch]);

  // ---- Clock loop ----
  useEffect(() => {
    if (!playing) return;
    const tick = () => {
      const r = replayerRef.current;
      if (r) {
        const t = clamp(r.getCurrentTime(), 0, total);
        setCurrent(t);
        onTimeRef.current?.(t);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [playing, total]);

  // ---- Fit-to-container scaling ----
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const cr = entries[0]?.contentRect;
      if (cr) setAvail({ width: cr.width, height: cr.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scale = Math.min(avail.width / dims.width, avail.height / dims.height, 1) || 1;

  // Together with the frame around it, or the picture is off its frame until the next repaint.
  useLayoutEffect(() => {
    const r = replayerRef.current;
    if (!r) return;
    r.wrapper.style.transform = `scale(${scale})`;
    r.wrapper.style.transformOrigin = "top left";
  }, [scale, ready, dims]);

  // ---- Controls ----
  const seek = useCallback(
    (ms: number, andPlay?: boolean) => {
      const r = replayerRef.current;
      if (!r) return;
      const t = clamp(ms, 0, total);
      const shouldPlay = andPlay ?? playing;
      if (shouldPlay) {
        r.play(t);
        setPlaying(true);
      } else {
        r.pause(t);
      }
      setCurrent(t);
      onTimeRef.current?.(t);
    },
    [total, playing],
  );

  useImperativeHandle(ref, () => ({ seek }), [seek]);

  const togglePlay = useCallback(() => {
    const r = replayerRef.current;
    if (!r) return;
    if (playing) {
      r.pause();
      setCurrent(clamp(r.getCurrentTime(), 0, total));
      setPlaying(false);
    } else {
      const start = current >= total - 50 ? 0 : current;
      r.play(start);
      setPlaying(true);
    }
  }, [playing, current, total]);

  const changeSpeed = (s: (typeof SPEEDS)[number]) => {
    setSpeed(s);
    replayerRef.current?.setSpeed(s);
  };
  const changeSkip = (v: boolean) => {
    setSkipInactive(v);
    replayerRef.current?.setSkipInactive(v);
  };

  // ---- Timeline scrubbing ----
  const ratioFromEvent = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return 0;
    return clamp((clientX - rect.left) / rect.width, 0, 1);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      seek(current + 5000);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      seek(current - 5000);
    } else if (e.key === "Home") {
      e.preventDefault();
      seek(0);
    } else if (e.key === "End") {
      e.preventDefault();
      seek(total);
    }
  };

  const shown = scrub ?? current;
  const pct = total > 0 ? (shown / total) * 100 : 0;

  if (sorted.length < 2 || !hasFullSnapshot || initError) {
    return (
      <div className={cn("flex h-72 flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-center", className)}>
        <div className="text-[14.5px] font-semibold">Replay can't be played</div>
        <div className="max-w-sm text-[13.5px] text-muted-foreground">
          {initError ??
            (!hasFullSnapshot
              ? `The recording has no picture of the ${words.page} in a supported format.`
              : "The recording contains too few events to play back.")}
        </div>
      </div>
    );
  }

  return (
    <div ref={shellRef} className={cn("flex flex-col overflow-hidden rounded-lg border bg-card", className)}>
      <div
        ref={frameRef}
        className="relative bg-muted/70"
        style={{ height: `min(62vh, 640px, ${Math.ceil((avail.width * dims.height) / dims.width) + 32}px)` }}
      >
        <div ref={stageRef} className="absolute inset-4 flex items-start justify-center">
          <div
            className={cn("if-replay relative overflow-hidden bg-white ring-1 ring-border", touch ? "rounded-xl" : "rounded-md")}
            style={{ width: dims.width * scale, height: dims.height * scale }}
          >
            <div ref={rootRef} />
          </div>
        </div>
        {skipping && (
          <div className="absolute left-1/2 top-5 -translate-x-1/2 rounded-full bg-foreground/85 px-3 py-1 text-[12.5px] font-medium text-background">
            <FastForward className="mr-1 inline size-3" /> Skipping inactivity
          </div>
        )}
      </div>

      {/* Timeline */}
      <div className="border-t px-4 pt-3">
        <div
          ref={trackRef}
          role="slider"
          tabIndex={0}
          aria-label="Replay position"
          aria-valuemin={0}
          aria-valuemax={Math.round(total / 1000)}
          aria-valuenow={Math.round(shown / 1000)}
          aria-valuetext={`${fmtClock(shown)} of ${fmtClock(total)}`}
          onKeyDown={onKey}
          className="group relative h-6 cursor-pointer touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring/50 rounded"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture?.(e.pointerId);
            setScrub(ratioFromEvent(e.clientX) * total);
          }}
          onPointerMove={(e) => {
            if (scrub !== null) setScrub(ratioFromEvent(e.clientX) * total);
          }}
          onPointerUp={(e) => {
            if (scrub === null) return;
            const t = ratioFromEvent(e.clientX) * total;
            setScrub(null);
            seek(t);
          }}
          onPointerCancel={() => setScrub(null)}
        >
          <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-muted" />
          <div className="absolute left-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-primary" style={{ width: `${pct}%` }} />
          {total > 0 &&
            markers.map((m) => {
              const left = clamp((m.offset / total) * 100, 0, 100);
              const big = m.kind !== "click";
              return (
                <span
                  key={m.id}
                  title={`${markerLabel(m.kind, words)} at ${fmtClock(m.offset)}: ${m.label}`}
                  className={cn("pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full", big ? "h-3.5 w-[3px]" : "h-2 w-px opacity-60")}
                  style={{ left: `${left}%`, background: MARKER_STYLE[m.kind].color }}
                />
              );
            })}
          <span
            className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-primary shadow"
            style={{ left: `${pct}%` }}
          />
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 pb-1 pt-1">
          {(Object.keys(MARKER_STYLE) as MarkerKind[])
            .filter((k) => markers.some((m) => m.kind === k))
            .map((k) => (
              <span key={k} className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
                <span className="h-2.5 w-[3px] rounded-full" style={{ background: MARKER_STYLE[k].color }} />
                {markerLabel(k, words)}
              </span>
            ))}
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-3 px-4 pb-3.5 pt-1.5">
        <Button size="icon" onClick={togglePlay} disabled={!ready} aria-label={playing ? "Pause" : "Play"}>
          {playing ? <Pause /> : current >= total - 50 && total > 0 ? <RotateCcw /> : <Play />}
        </Button>
        <span className="text-[13.5px] font-medium tabular">
          {fmtClock(shown)} <span className="text-muted-foreground">/ {fmtClock(total)}</span>
        </span>
        <div className="flex-1" />
        <div className="flex items-center rounded-md border p-0.5" role="group" aria-label="Playback speed">
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={speed === s}
              onClick={() => changeSpeed(s)}
              className={cn(
                "h-7 cursor-pointer rounded px-2.5 text-[12.5px] font-medium tabular",
                speed === s ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
              )}
            >
              {s}x
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <Switch id="skip-inactive" checked={skipInactive} onCheckedChange={changeSkip} />
          <Label htmlFor="skip-inactive" className="font-normal">
            Skip inactivity
          </Label>
        </div>
        <Tip content="Fullscreen">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Fullscreen"
            onClick={() => {
              const el = shellRef.current;
              if (!el) return;
              if (document.fullscreenElement) void document.exitFullscreen();
              else void el.requestFullscreen?.();
            }}
          >
            <Maximize2 />
          </Button>
        </Tip>
      </div>
    </div>
  );
});
