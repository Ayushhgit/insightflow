/**
 * Minimal density heatmap renderer.
 *
 * 1. Each point stamps a radial alpha gradient onto an offscreen canvas, with
 *    globalAlpha proportional to its weight (count) — alpha accumulates where
 *    points overlap.
 * 2. The accumulated alpha channel is colorized through a 256-entry palette
 *    (blue → cyan → green → yellow → red) and written to the visible canvas.
 */

export interface DensityPoint {
  x: number;
  y: number;
  weight: number;
}

const PALETTE_STOPS: [number, string][] = [
  [0.0, "rgba(37, 99, 235, 1)"],
  [0.25, "rgba(6, 182, 212, 1)"],
  [0.5, "rgba(34, 197, 94, 1)"],
  [0.75, "rgba(250, 204, 21, 1)"],
  [1.0, "rgba(239, 68, 68, 1)"],
];

let paletteCache: Uint8ClampedArray | null = null;

export function heatPalette(): Uint8ClampedArray {
  if (paletteCache) return paletteCache;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 1;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 256, 0);
  for (const [stop, color] of PALETTE_STOPS) g.addColorStop(stop, color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 1);
  paletteCache = ctx.getImageData(0, 0, 256, 1).data;
  return paletteCache;
}

/** CSS color for a 0..1 intensity (used by the scroll bands and legend). */
export function heatColor(t: number, alpha = 1): string {
  const p = heatPalette();
  const i = Math.max(0, Math.min(255, Math.round(t * 255))) * 4;
  return `rgba(${p[i]}, ${p[i + 1]}, ${p[i + 2]}, ${alpha})`;
}

export const HEAT_GRADIENT_CSS = `linear-gradient(90deg, ${PALETTE_STOPS.map(([s, c]) => `${c} ${s * 100}%`).join(", ")})`;

function makeStamp(radius: number): HTMLCanvasElement {
  const size = radius * 2;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(radius, radius, 0, radius, radius, radius);
  g.addColorStop(0, "rgba(0,0,0,1)");
  g.addColorStop(0.45, "rgba(0,0,0,0.55)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return c;
}

export function renderDensity(
  canvas: HTMLCanvasElement,
  points: DensityPoint[],
  opts: { radius: number; maxOpacity?: number; minOpacity?: number },
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  if (!points.length || width === 0 || height === 0) return;

  const radius = Math.max(4, Math.round(opts.radius));
  const maxOpacity = opts.maxOpacity ?? 0.85;
  const minOpacity = opts.minOpacity ?? 0.08;

  const off = document.createElement("canvas");
  off.width = width;
  off.height = height;
  const octx = off.getContext("2d");
  if (!octx) return;

  const stamp = makeStamp(radius);
  const maxW = Math.max(...points.map((p) => p.weight), 1);
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (p.x < -radius || p.y < -radius || p.x > width + radius || p.y > height + radius) continue;
    // sqrt keeps single clicks visible next to hotspots without washing out.
    octx.globalAlpha = Math.min(1, 0.12 + 0.88 * Math.sqrt(Math.max(0, p.weight) / maxW));
    octx.drawImage(stamp, p.x - radius, p.y - radius);
  }

  const img = octx.getImageData(0, 0, width, height);
  const data = img.data;
  const palette = heatPalette();
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a === 0) continue;
    const o = a * 4;
    data[i] = palette[o];
    data[i + 1] = palette[o + 1];
    data[i + 2] = palette[o + 2];
    data[i + 3] = Math.round(255 * Math.min(maxOpacity, minOpacity + (a / 255) * (maxOpacity - minOpacity) + 0.15));
  }
  ctx.putImageData(img, 0, 0);
}
