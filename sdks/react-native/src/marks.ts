/** Components that mark parts of the screen as private. They add nothing to the layout. */
import type { ReactNode } from "react";
import type { Fiber } from "./fiber";

/** Text inside is recorded as asterisks and pictures are left out; taps inside are recorded without a label. */
export function InsightFlowMask({ children }: { children?: ReactNode }): ReactNode {
  return children ?? null;
}

/** Nothing inside is ever read: pictures show a plain box of the same size. */
export function InsightFlowBlock({ children }: { children?: ReactNode }): ReactNode {
  return children ?? null;
}

export const isMask = (f: Fiber): boolean => f.type === InsightFlowMask;
export const isBlock = (f: Fiber): boolean => f.type === InsightFlowBlock;
