/** Replay upload frames: [u32 index][u32 length][gzip or plain JSON], big-endian (docs/app-protocol.md). */
import { gzipSync, strToU8 } from "fflate";

const RAW = 0x8000_0000;
/** Below this, compressing costs more time than it saves bytes. */
const MIN_GZIP = 1024;

export function encodeFrame(index: number, events: object[]): Uint8Array {
  const json = strToU8(JSON.stringify(events));
  const raw = json.byteLength < MIN_GZIP;
  // Level 1: pictures repeat themselves so much that higher levels gain little, and phones run this without a JIT.
  const payload = raw ? json : gzipSync(json, { level: 1 });
  const out = new Uint8Array(8 + payload.byteLength);
  const v = new DataView(out.buffer);
  v.setUint32(0, ((index & 0x7fff_ffff) | (raw ? RAW : 0)) >>> 0);
  v.setUint32(4, payload.byteLength);
  out.set(payload, 8);
  return out;
}
