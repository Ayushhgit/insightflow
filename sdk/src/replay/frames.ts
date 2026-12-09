/**
 * Replay upload frames. The recorder cuts its event stream into chunks; each chunk travels and is stored as one frame:
 *
 *   [u32 index][u32 length][payload]      (big-endian)
 *
 * The payload is the chunk's events as JSON, gzip-compressed. When the page is being unloaded there is no time for
 * async compression, so the high bit of `index` marks a payload of plain JSON instead. The index is the chunk's
 * position in the session (it continues across page loads), so the player can put frames from several uploads back
 * in order.
 */
import type { ReplayEvent } from "./types";

const RAW = 0x8000_0000;

function frame(index: number, payload: Uint8Array, raw: boolean): Uint8Array {
  const out = new Uint8Array(8 + payload.byteLength);
  const v = new DataView(out.buffer);
  v.setUint32(0, (index & 0x7fff_ffff) | (raw ? RAW : 0));
  v.setUint32(4, payload.byteLength);
  out.set(payload, 8);
  return out;
}

export function canCompress(): boolean {
  return typeof (globalThis as { CompressionStream?: unknown }).CompressionStream === "function";
}

async function transform(data: Uint8Array, stream: GenericTransformStream): Promise<Uint8Array> {
  const piped = new Response(data as BodyInit).body!.pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(piped).arrayBuffer());
}

/** Gzip-compressed frame (falls back to a plain-JSON frame where CompressionStream is missing). */
export async function encodeFrame(index: number, events: unknown[]): Promise<Uint8Array> {
  const json = new TextEncoder().encode(JSON.stringify(events));
  if (!canCompress()) return frame(index, json, true);
  return frame(index, await transform(json, new CompressionStream("gzip")), false);
}

/** Plain-JSON frame, built synchronously (for page unload). */
export function encodeFrameSync(index: number, events: unknown[]): Uint8Array {
  return frame(index, new TextEncoder().encode(JSON.stringify(events)), true);
}

export interface DecodedFrame {
  index: number;
  events: ReplayEvent[];
}

/** Splits a stored frame stream and decodes every frame. Broken frames are skipped. */
export async function decodeFrames(data: Uint8Array): Promise<DecodedFrame[]> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const out: DecodedFrame[] = [];
  let o = 0;
  while (o + 8 <= data.byteLength) {
    const head = view.getUint32(o);
    const len = view.getUint32(o + 4);
    const body = data.subarray(o + 8, o + 8 + len);
    o += 8 + len;
    if (body.byteLength !== len) break;
    try {
      const raw = (head & RAW) !== 0;
      const bytes = raw ? body : await transform(body, new DecompressionStream("gzip"));
      const events = JSON.parse(new TextDecoder().decode(bytes));
      if (Array.isArray(events)) out.push({ index: head & 0x7fff_ffff, events });
    } catch {
      /* skip a damaged frame */
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

/** All events of a session in order, from its stored frames. */
export async function decodeReplay(data: Uint8Array): Promise<ReplayEvent[]> {
  const frames = await decodeFrames(data);
  const events = frames.flatMap((f) => f.events);
  return events.sort((a, b) => a.timestamp - b.timestamp);
}
