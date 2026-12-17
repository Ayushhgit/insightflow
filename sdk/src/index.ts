import { Tracker } from "./tracker";
import type { InsightFlowOptions, Props } from "./types";

export type { InsightFlowOptions, Props, TrackedEvent } from "./types";
export type { AppOptions } from "./page";

const tracker = new Tracker();

const InsightFlow = {
  /** Start tracking. Call once, as early as possible. */
  init: (options: InsightFlowOptions) => tracker.init(options),
  /** Record a custom event, e.g. track("purchase_completed", { amount: 499, currency: "INR" }). */
  track: (event: string, props?: Props) => tracker.track(event, props),
  /** Associate the visitor with your own user id (authenticated retention, cross-device). */
  identify: (userId: string, traits?: Props) => tracker.identify(userId, traits),
  /** Report an error your code caught itself. */
  captureError: (error: unknown, props?: Props) => tracker.captureError(error, props),
  /** Manually record a pageview (SPA route changes are detected automatically). */
  page: (props?: Props) => tracker.page(props),
  /** Grant or revoke consent. With requireConsent, nothing is stored or sent until granted. */
  setConsent: (granted: boolean) => tracker.setConsent(granted),
  /** Forget the identified user and start a new anonymous visitor (e.g. on logout). */
  reset: () => tracker.reset(),
  getVisitorId: () => tracker.getVisitorId(),
  getSessionId: () => tracker.getSessionId(),
  flush: () => tracker.flush(),
};

export default InsightFlow;
export { InsightFlow };
