/** The public surface, the same on phones and on the web. */
import type { ComponentType } from "react";
import type { InsightFlowOptions, Props } from "./config";

export interface InsightFlowApi {
  /** Starts tracking. Call it once, outside of any component; `wrap` can do it for you. */
  start(options: InsightFlowOptions): void;
  /**
   * Wraps your root component, so taps, screens and pictures can be recorded:
   * `export default InsightFlow.wrap(App, { projectId: "if_…", apiHost: "https://…" })`
   */
  wrap<P extends object>(App: ComponentType<P>, options?: InsightFlowOptions): ComponentType<P>;
  /** Reports a screen by hand, for apps without React Navigation or Expo Router. */
  screen(name: string, props?: Props): void;
  track(event: string, props?: Props): void;
  /** Connects this install to your own user id, after sign-in. */
  identify(userId: string | number, traits?: Props): void;
  /** Reports an error your app caught itself. */
  captureError(error: unknown, props?: Props): void;
  /** Forgets the user, on sign-out. */
  reset(): void;
  /** With requireConsent, nothing is stored or sent until this is called with true. */
  setConsent(granted: boolean): void;
  /** Sends what is waiting now instead of within 15 seconds. */
  flush(): Promise<void>;
  getVisitorId(): string | null;
  getSessionId(): string | null;
}
