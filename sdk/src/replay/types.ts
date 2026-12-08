/**
 * InsightFlow replay format, version 1.
 *
 * A recording is a time-ordered list of events `{ type, timestamp, data }`. Playback rebuilds the page from the most
 * recent Snapshot and then applies incremental events in order. Every recorded DOM node gets a numeric id that is
 * stable until the next Snapshot; incremental events refer to nodes by that id.
 *
 * Privacy is applied at record time: blocked elements are replaced by placeholders, masked text and input values are
 * replaced by `*` before they leave the browser, scripts and event-handler attributes are never recorded.
 */

export const FORMAT_VERSION = 1;

export const EventType = {
  /** Page identity and viewport. Always emitted right before a Snapshot. */
  Meta: 1,
  /** Full serialisation of the document. */
  Snapshot: 2,
  /** Batched DOM changes: removals, additions, text and attribute changes. */
  Mutation: 3,
  /** Sampled pointer positions (viewport coordinates). */
  Pointer: 4,
  /** A click on a node (viewport coordinates). */
  Click: 5,
  /** Scroll position of the document or a scrollable element. */
  Scroll: 6,
  /** Form control value / checked state (masked as configured). */
  Input: 7,
  /** Viewport resized. */
  Viewport: 8,
  /** Full CSS text of a stylesheet changed through the CSSOM (insertRule / deleteRule). */
  Style: 9,
} as const;
export type EventTypeValue = (typeof EventType)[keyof typeof EventType];

/** Serialised node. `t` follows DOM nodeType numbers. */
export type SNode = SDocument | SDoctype | SElement | SText;

export interface SDocument {
  id: number;
  t: 9;
  c: SNode[];
}
export interface SDoctype {
  id: number;
  t: 10;
  n: string;
  p?: string;
  s?: string;
}
export interface SElement {
  id: number;
  t: 1;
  /** Tag (localName: lower-case for HTML, case-preserved for SVG). */
  g: string;
  /** 1 when the element is in the SVG namespace. */
  ns?: 1;
  /** Attributes, already sanitised (absolute URLs, no on* handlers, masked values). */
  a: Record<string, string>;
  c: SNode[];
  /** Current value of a form control (masked when configured). */
  v?: string;
  /** Checked state of a checkbox / radio. */
  k?: boolean;
  /** Stylesheet text for <style> elements and inlined same-origin <link rel=stylesheet>. */
  css?: string;
  /** Element scroll offset [left, top] when non-zero. */
  sc?: [number, number];
}
export interface SText {
  id: number;
  t: 3;
  x: string;
}

export interface MetaData {
  v: number;
  /** origin + pathname (no query string or fragment). */
  href: string;
  width: number;
  height: number;
}
export interface SnapshotData {
  node: SDocument;
  /** Window scroll [x, y]. */
  scroll: [number, number];
}
export interface MutationData {
  /** Removed nodes: parent id, node id. Applied first. */
  r: { p: number; id: number }[];
  /** Added subtrees: parent id, id of the next sibling (null = append), node. Applied in order. */
  a: { p: number; n: number | null; node: SNode }[];
  /** Text content changes. */
  t: { id: number; x: string }[];
  /** Attribute changes (v = null removes the attribute). */
  at: { id: number; k: string; v: string | null }[];
}
export interface PointerData {
  /** [x, y, ms after the event timestamp] */
  p: [number, number, number][];
}
export interface ClickData {
  id: number;
  x: number;
  y: number;
}
export interface ScrollData {
  id: number;
  x: number;
  y: number;
}
export interface InputData {
  id: number;
  v?: string;
  k?: boolean;
}
export interface ViewportData {
  width: number;
  height: number;
}
export interface StyleData {
  id: number;
  css: string;
}

interface Ev<T extends EventTypeValue, D> {
  type: T;
  timestamp: number;
  data: D;
}
export type ReplayEvent =
  | Ev<typeof EventType.Meta, MetaData>
  | Ev<typeof EventType.Snapshot, SnapshotData>
  | Ev<typeof EventType.Mutation, MutationData>
  | Ev<typeof EventType.Pointer, PointerData>
  | Ev<typeof EventType.Click, ClickData>
  | Ev<typeof EventType.Scroll, ScrollData>
  | Ev<typeof EventType.Input, InputData>
  | Ev<typeof EventType.Viewport, ViewportData>
  | Ev<typeof EventType.Style, StyleData>;
