/** Renders real React trees of React Native's native views and hands out their fibers. */
import { act, createElement, type ReactNode } from "react";
import { create, type ReactTestRenderer } from "react-test-renderer";
import { currentRoot, HOST_VIEW, walk, type Fiber, type Rect } from "../src/fiber";
import { positions } from "./react-native";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Box = [x: number, y: number, w: number, h: number];
type Props = Record<string, unknown> & { box?: Box };

/** A native view at a position, e.g. host("RCTText", [0, 0, 100, 20], { style }, "Hello"). */
export const host = (type: string, box: Box | null, props: Record<string, unknown> | null, ...children: ReactNode[]) =>
  createElement(type, { ...props, ...(box ? { box } : {}) } as Props, ...children);

let tags = 10;

export class Screen {
  private renderer!: ReactTestRenderer;

  constructor(ui: ReactNode) {
    act(() => {
      this.renderer = create(ui as never);
    });
    this.tag();
  }

  update(ui: ReactNode): void {
    act(() => this.renderer.update(ui as never));
    this.tag();
  }

  get root(): Fiber {
    const any = (this.renderer.root as unknown as { _fiber: Fiber })._fiber;
    return currentRoot(any)!;
  }

  /** Native views get ids like React Native gives them: new views new ones, existing views keep theirs. */
  private tag(): void {
    walk(this.root, (f) => {
      if (f.tag !== HOST_VIEW || !f.stateNode) return;
      f.stateNode._nativeTag ??= tags += 2;
      if (f.memoizedProps.box) positions.set(f.stateNode._nativeTag, f.memoizedProps.box);
    });
  }

  find(test: (f: Fiber) => boolean): Fiber {
    let hit: Fiber | null = null;
    walk(this.root, (f) => {
      if (!hit && test(f)) hit = f;
    });
    if (!hit) throw new Error("no such view");
    return hit;
  }

  byId(testID: string): Fiber {
    return this.find((f) => f.tag === HOST_VIEW && f.memoizedProps.testID === testID);
  }
}

export const rectOf = (f: Fiber): Rect | null => {
  const b = f.memoizedProps?.box as Box | undefined;
  return b ? { x: b[0], y: b[1], w: b[2], h: b[3] } : null;
};
