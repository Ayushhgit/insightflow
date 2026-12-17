"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.InsightFlow = void 0;
const tracker_1 = require("./tracker");
const tracker = new tracker_1.Tracker();
const InsightFlow = {
    /** Start tracking. Call once, as early as possible. */
    init: (options) => tracker.init(options),
    /** Record a custom event, e.g. track("purchase_completed", { amount: 499, currency: "INR" }). */
    track: (event, props) => tracker.track(event, props),
    /** Associate the visitor with your own user id (authenticated retention, cross-device). */
    identify: (userId, traits) => tracker.identify(userId, traits),
    /** Report an error your code caught itself. */
    captureError: (error, props) => tracker.captureError(error, props),
    /** Manually record a pageview (SPA route changes are detected automatically). */
    page: (props) => tracker.page(props),
    /** Grant or revoke consent. With requireConsent, nothing is stored or sent until granted. */
    setConsent: (granted) => tracker.setConsent(granted),
    /** Forget the identified user and start a new anonymous visitor (e.g. on logout). */
    reset: () => tracker.reset(),
    getVisitorId: () => tracker.getVisitorId(),
    getSessionId: () => tracker.getSessionId(),
    flush: () => tracker.flush(),
};
exports.InsightFlow = InsightFlow;
exports.default = InsightFlow;
