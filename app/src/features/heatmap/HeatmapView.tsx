import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Player, isPlayable, type ReplayEvent } from "@insightflow/replay";
import { ImageOff } from "lucide-react";
import type { ClickHeatmap, MovementHeatmap, ScrollHeatmap, SnapshotResponse } from "@/api/types";
import { useTerms } from "@/hooks/useTerms";
import { fmtPct, pctValue } from "@/lib/format";
import { cn, isNum } from "@/lib/utils";
import { HEAT_GRADIENT_CSS, heatColor, renderDensity, type DensityPoint } from "./density";

export type HeatmapMode = "clicks" | "scroll" | "movement";

const MAX_CANVAS_SIDE = 16000;
const MAX_CANVAS_PIXELS = 36_000_000;
/** Pages up to this wide come from phones: enlarging them to the full card would only blur them. */
const PHONE_WIDTH = 600;

/** Distance from a point to a rectangle; 0 inside it. */
const distance = (r: DOMRect, x: number, y: number) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));

/**
 * Renders the page snapshot (paused replay Player) at doc_w × doc_h, scaled to
 * the container width, with a canvas overlay for clicks / movement density or
 * scroll-depth bands.
 */
export function HeatmapView({
  mode,
  snapshot,
  clicks,
  scroll,
  movement,
}: {
  mode: HeatmapMode;
  snapshot: SnapshotResponse | null;
  clicks?: ClickHeatmap;
  scroll?: ScrollHeatmap;
  movement?: MovementHeatmap;
}) {
  const t = useTerms();
  const isApp = t.kind === "app";
  const outerRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [availableW, setAvailableW] = useState(0);
  const [layoutTick, setLayoutTick] = useState(0);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);

  // ---- Document dimensions ----
  const { docW, docH } = useMemo(() => {
    if (snapshot && snapshot.doc_w > 0 && snapshot.doc_h > 0) return { docW: snapshot.doc_w, docH: snapshot.doc_h };
    const firstClick = clicks?.points?.[0];
    const firstMove = movement?.points?.[0];
    const w = firstClick?.doc_w || firstMove?.doc_w || 1280;
    let h = 0;
    if (mode === "scroll" && scroll?.avg_doc_height) h = scroll.avg_doc_height;
    for (const p of clicks?.points ?? []) {
      h = Math.max(h, p.doc_h || 0, p.y * (w / (p.doc_w || w)) + 120);
    }
    for (const p of movement?.points ?? []) h = Math.max(h, p.y * (w / (p.doc_w || w)) + 120);
    if (scroll?.avg_doc_height) h = Math.max(h, scroll.avg_doc_height);
    return { docW: w, docH: Math.max(h, 900) };
  }, [snapshot, clicks, movement, scroll, mode]);

  useLayoutEffect(() => {
    const el = outerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0;
      setAvailableW(Math.floor(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const phone = docW <= PHONE_WIDTH;
  // An app's screen has a fixed size: show all of it at once. Web pages are as long as they are, so those scroll.
  const maxScale = isApp ? Math.max(0.45, (window.innerHeight * 0.7) / docH) : phone ? 1.1 : Number.POSITIVE_INFINITY;
  const scale = availableW > 0 ? Math.min(availableW / docW, maxScale) : 0;
  const containerW = Math.floor(docW * scale);
  const cssH = Math.round(docH * scale);

  const mounted = availableW > 0;

  // ---- Snapshot via a paused replay Player ----
  useEffect(() => {
    const root = rootRef.current;
    setSnapshotError(null);
    iframeRef.current = null;
    if (!root || !snapshot || !snapshot.events?.length) return;
    const events = [...snapshot.events].sort((a, b) => a.timestamp - b.timestamp) as unknown as ReplayEvent[];
    if (!isPlayable(events)) {
      setSnapshotError("it is in an unsupported format");
      return;
    }
    let r: Player;
    const timers: number[] = [];
    try {
      r = new Player(events, { root, cursor: false, skipInactive: false });
    } catch (e) {
      setSnapshotError(e instanceof Error ? e.message : "Could not render snapshot");
      return;
    }
    let alive = true;
    // Render the whole page height (not just the recorded viewport) so element positions match document coords.
    const fit = () => {
      if (!alive) return;
      r.setViewport(snapshot.doc_w, snapshot.doc_h);
      iframeRef.current = r.iframe;
      setLayoutTick((n) => n + 1);
    };
    void r.ready.then(() => {
      if (!alive) return;
      r.seek(r.duration);
      fit();
      // Stylesheets, images and fonts inside the snapshot may reflow; re-measure a few times.
      for (const ms of [150, 600, 1500, 3000]) timers.push(window.setTimeout(fit, ms));
    });

    return () => {
      alive = false;
      timers.forEach((id) => clearTimeout(id));
      r.destroy();
      root.innerHTML = "";
      iframeRef.current = null;
    };
  }, [snapshot, mounted]);

  // ---- Compute placement in document px ----
  const placed = useMemo<DensityPoint[]>(() => {
    void layoutTick; // re-run after snapshot layout changes
    if (mode === "clicks") {
      const doc = iframeRef.current?.contentDocument ?? null;
      const win = iframeRef.current?.contentWindow ?? null;
      const cache = new Map<string, DOMRect[]>();
      const matches = (selector: string): DOMRect[] => {
        let found = cache.get(selector);
        if (!found) {
          try {
            found = [...(doc?.querySelectorAll(selector) ?? [])].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
          } catch {
            found = []; // not a CSS selector: native apps describe controls in words
          }
          cache.set(selector, found);
        }
        return found;
      };
      return (clicks?.points ?? []).map((p) => {
        let rect: DOMRect | null = null;
        if (doc && p.selector && isNum(p.ex) && isNum(p.ey)) {
          // Several elements can share a selector, like the "Add" buttons of a list: take the one at the recorded place.
          const k = docW / (p.doc_w || docW);
          const x = p.x * k - (win?.scrollX ?? 0);
          const y = p.y * k - (win?.scrollY ?? 0);
          for (const r of matches(p.selector)) if (!rect || distance(r, x, y) < distance(rect, x, y)) rect = r;
        }
        if (rect && isNum(p.ex) && isNum(p.ey)) {
          return {
            x: rect.left + p.ex * rect.width + (win?.scrollX ?? 0),
            y: rect.top + p.ey * rect.height + (win?.scrollY ?? 0),
            weight: p.count || 1,
          };
        }
        const k = docW / (p.doc_w || docW);
        return { x: p.x * k, y: p.y * k, weight: p.count || 1 };
      });
    }
    if (mode === "movement") {
      return (movement?.points ?? []).map((p) => {
        const k = docW / (p.doc_w || docW);
        return { x: p.x * k, y: p.y * k, weight: p.count || 1 };
      });
    }
    return [];
  }, [mode, clicks, movement, docW, layoutTick]);

  // ---- Draw density ----
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || scale <= 0) return;
    const cssW = containerW;
    let ratio = Math.min(window.devicePixelRatio || 1, 2);
    ratio = Math.min(ratio, MAX_CANVAS_SIDE / Math.max(cssH, 1), Math.sqrt(MAX_CANVAS_PIXELS / Math.max(cssW * cssH, 1)));
    canvas.width = Math.max(1, Math.round(cssW * ratio));
    canvas.height = Math.max(1, Math.round(cssH * ratio));
    if (mode === "scroll") {
      canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    const k = scale * ratio;
    const pts = placed.map((p) => ({ x: p.x * k, y: p.y * k, weight: p.weight }));
    const radius = Math.max(10 * ratio, (mode === "movement" ? 30 : 22) * k);
    renderDensity(canvas, pts, { radius });
  }, [placed, scale, containerW, cssH, mode]);

  // ---- Scroll bands ----
  const bands = useMemo(() => {
    if (mode !== "scroll" || !scroll) return [];
    const buckets = [...(scroll.buckets ?? [])].sort((a, b) => a.depth_pct - b.depth_pct);
    return buckets
      .filter((b) => b.depth_pct < 100)
      .map((b) => ({
        depth: b.depth_pct,
        reached: b.reached_pct,
        top: (b.depth_pct / 100) * cssH,
        height: (5 / 100) * cssH,
      }));
  }, [mode, scroll, cssH]);
  const foldY = mode === "scroll" && scroll?.avg_fold_px ? scroll.avg_fold_px * scale : null;

  const noSnapshot = !snapshot || !!snapshotError;

  return (
    <div className="space-y-3">
      {noSnapshot && (
        <div className="flex items-start gap-2 rounded-md bg-muted px-3 py-2.5 text-[13px] text-muted-foreground">
          <ImageOff className="mt-0.5 size-4 shrink-0" />
          <span>
            {snapshotError
              ? `The picture of this ${t.page} couldn't be drawn (${snapshotError}). `
              : `We don't have a picture of this ${t.page} on this device yet, so activity is drawn on a blank grid. `}
            Turn on session replay and a picture is captured on the next {t.visit}.
          </span>
        </div>
      )}
      <div ref={outerRef} className="w-full">
        {containerW > 0 && (
          <div
            className={cn("relative mx-auto overflow-hidden border bg-white", phone && isApp ? "rounded-2xl" : "rounded-md")}
            style={{
              width: containerW,
              height: cssH,
              backgroundImage: noSnapshot
                ? "linear-gradient(var(--border) 1px, transparent 1px), linear-gradient(90deg, var(--border) 1px, transparent 1px)"
                : undefined,
              backgroundSize: noSnapshot ? `${100 * scale}px ${100 * scale}px` : undefined,
            }}
          >
            <div
              ref={rootRef}
              className="if-replay if-static pointer-events-none absolute left-0 top-0 origin-top-left"
              style={{ transform: `scale(${scale})`, width: docW, height: docH, display: snapshot ? "block" : "none" }}
            />
            {!noSnapshot && <div className="pointer-events-none absolute inset-0 bg-black/20" />}
            <canvas
              ref={canvasRef}
              className="pointer-events-none absolute left-0 top-0"
              style={{ width: containerW, height: cssH }}
              aria-label={`${mode} heatmap overlay`}
              role="img"
            />
            {mode === "scroll" &&
              bands.map((b) => {
                const share = pctValue(b.reached) / 100;
                const showLabel = b.depth > 0 && b.depth % 10 === 0 && b.height >= 14;
                return (
                  <div
                    key={b.depth}
                    className="pointer-events-none absolute inset-x-0 border-t border-white/30"
                    style={{ top: b.top, height: b.height, background: heatColor(share, 0.42) }}
                  >
                    {showLabel && (
                      <span className="absolute left-2 top-0.5 rounded bg-black/75 px-1.5 py-px text-[11.5px] text-white tabular">
                        {fmtPct(b.reached, 0)} of {t.visitors} got this far
                      </span>
                    )}
                  </div>
                );
              })}
            {foldY !== null && foldY < cssH && (
              <div className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-white" style={{ top: foldY }}>
                <span className="absolute right-2 -translate-y-full rounded bg-black/80 px-1.5 py-px text-[11.5px] font-medium text-white">
                  Average fold
                </span>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted-foreground">
        <span>{mode === "scroll" ? `Fewer ${t.visitors}` : "Less activity"}</span>
        <span className="h-2 w-24 rounded-full sm:w-32" style={{ background: HEAT_GRADIENT_CSS }} />
        <span>{mode === "scroll" ? `More ${t.visitors}` : "More activity"}</span>
        <span className="ml-auto hidden tabular sm:inline" title={`Size of the ${t.page} the heatmap is drawn on`}>
          {docW} px wide
        </span>
      </div>
    </div>
  );
}
