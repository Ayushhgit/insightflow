/** What this package uses of InsightFlow's web tracker (../../sdk); the build copies it here as dist/web-tracker.js. */
import type { Props } from "./config";

declare const tracker: {
  init(options: {
    projectId: string;
    apiHost: string;
    captureClicks?: boolean;
    captureErrors?: boolean;
    capturePerformance?: boolean;
    captureSessions?: boolean;
    maskAllInputs?: boolean;
    maskAllText?: boolean;
    sampleRate?: number;
    requireConsent?: boolean;
    sessionTimeoutMinutes?: number;
    debug?: boolean;
  }): void;
  track(event: string, props?: Props): void;
  identify(userId: string, traits?: Props): void;
  captureError(error: unknown, props?: Props): void;
  reset(): void;
  setConsent(granted: boolean): void;
  flush(): Promise<void>;
  getVisitorId(): string | null;
  getSessionId(): string | null;
};
export default tracker;
