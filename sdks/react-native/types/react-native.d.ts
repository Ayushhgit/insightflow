/**
 * The few React Native APIs the SDK uses, typed loosely on purpose: it has to compile once and run against every React
 * Native from 0.70 on, whose own types differ.
 */
declare module "react-native" {
  import type { ComponentType } from "react";
  type Size = { width: number; height: number; scale: number; fontScale: number };
  type Subscription = { remove(): void };
  export const AppState: { currentState: string | null; addEventListener(type: string, f: (state: string) => void): Subscription };
  export const Platform: { OS: string; Version: number | string; isPad?: boolean; isTV?: boolean; constants?: Record<string, unknown> };
  export const Dimensions: { get(which: "window" | "screen"): Size; addEventListener(type: string, f: () => void): Subscription };
  export const PixelRatio: { get(): number; getFontScale(): number };
  export const Appearance: { getColorScheme(): string | null | undefined };
  export const AccessibilityInfo: { isReduceMotionEnabled(): Promise<boolean> };
  export const Linking: { getInitialURL(): Promise<string | null>; addEventListener(type: string, f: (e: { url: string }) => void): Subscription | undefined };
  export const NativeModules: Record<string, Record<string, unknown> | undefined>;
  export const StyleSheet: { flatten(style: unknown): Record<string, unknown> | undefined };
  export const UIManager: { measure?(tag: number, f: (x: number, y: number, w: number, h: number, px: number, py: number) => void): void };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export const View: ComponentType<any>;
}
