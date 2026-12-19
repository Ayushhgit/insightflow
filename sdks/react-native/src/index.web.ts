/**
 * The same API when a React Native app runs in a browser (react-native-web, Expo web). There InsightFlow's web tracker does
 * the work: it follows the address bar, taps and errors by itself and records the real page.
 */
import { createElement, type ReactNode } from "react";
import tracker from "./web-tracker";
import type { InsightFlowApi } from "./api";
import type { InsightFlowOptions } from "./config";

function start(o: InsightFlowOptions): void {
  // Expo renders pages on the server too; the tracker does nothing there.
  tracker.init({
    projectId: o.projectId,
    apiHost: o.apiHost,
    captureClicks: o.captureClicks,
    captureErrors: o.captureErrors,
    captureSessions: o.captureSessions,
    capturePerformance: o.capturePerformance,
    maskAllInputs: o.maskAllInputs,
    maskAllText: o.maskAllText,
    sampleRate: o.sampleRate,
    requireConsent: o.requireConsent,
    sessionTimeoutMinutes: o.sessionTimeoutMinutes,
    debug: o.debug,
  });
}

export const InsightFlow: InsightFlowApi = {
  start,
  wrap: (App, options) => {
    if (options) start(options);
    return App;
  },
  // Every screen has an address on the web, and the tracker already reports it.
  screen: () => {},
  track: (event, props) => tracker.track(event, props),
  identify: (userId, traits) => tracker.identify(String(userId), traits),
  captureError: (error, props) => tracker.captureError(error, props),
  reset: () => tracker.reset(),
  setConsent: (granted) => tracker.setConsent(granted),
  flush: () => tracker.flush(),
  getVisitorId: () => tracker.getVisitorId(),
  getSessionId: () => tracker.getSessionId(),
};

const mark = (attribute: string) =>
  function Marked({ children }: { children?: ReactNode }): ReactNode {
    return createElement("div", { [attribute]: "", style: { display: "contents" } }, children);
  };

export const InsightFlowMask = mark("data-if-mask");
export const InsightFlowBlock = mark("data-if-block");

export default InsightFlow;
export type { InsightFlowApi } from "./api";
export type { InsightFlowOptions, KeyValueStorage, Props, TrackedEvent } from "./config";
