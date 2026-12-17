/** The parts of the InsightFlow replay format the recorder writes (docs/replay-format.md, sdk/src/replay/types.ts). */
export const FORMAT_VERSION = 1;
export const META = 1;
export const SNAPSHOT = 2;
export const MUTATION = 3;
export const POINTER = 4;
export const CLICK = 5;

export interface TextNode {
  id: number;
  t: 3;
  x: string;
}
export interface ElementNode {
  id: number;
  t: 1;
  g: string;
  ns?: 1;
  a: Record<string, string>;
  c: Node[];
  css?: string;
}
export type Node = TextNode | ElementNode;

export interface Mutation {
  r: { p: number; id: number }[];
  a: { p: number; n: number | null; node: Node }[];
  t: { id: number; x: string }[];
  at: { id: number; k: string; v: string | null }[];
}

export interface ReplayEvent {
  type: number;
  timestamp: number;
  data: object;
}
