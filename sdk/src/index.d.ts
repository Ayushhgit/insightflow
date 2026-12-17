import type { InsightFlowOptions, Props } from "./types";
export type { InsightFlowOptions, Props, TrackedEvent } from "./types";
export type { AppOptions } from "./page";
declare const InsightFlow: {
    /** Start tracking. Call once, as early as possible. */
    init: (options: InsightFlowOptions) => void;
    /** Record a custom event, e.g. track("purchase_completed", { amount: 499, currency: "INR" }). */
    track: (event: string, props?: Props) => void;
    /** Associate the visitor with your own user id (authenticated retention, cross-device). */
    identify: (userId: string, traits?: Props) => void;
    /** Report an error your code caught itself. */
    captureError: (error: unknown, props?: Props) => void;
    /** Manually record a pageview (SPA route changes are detected automatically). */
    page: (props?: Props) => void;
    /** Grant or revoke consent. With requireConsent, nothing is stored or sent until granted. */
    setConsent: (granted: boolean) => void;
    /** Forget the identified user and start a new anonymous visitor (e.g. on logout). */
    reset: () => void;
    getVisitorId: () => string | null;
    getSessionId: () => string | null;
    flush: () => Promise<void>;
};
export default InsightFlow;
export { InsightFlow };
