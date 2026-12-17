import type { InsightFlowApi } from "./api";
import { Client } from "./client";
import { createWrap } from "./wrap";

const client = new Client();
const wrapApp = createWrap(client);

export const InsightFlow: InsightFlowApi = {
  start: (options) => client.start(options),
  wrap: (App, options) => {
    if (options) client.start(options);
    return wrapApp(App);
  },
  screen: (name, props) => client.screen(name, props),
  track: (event, props) => client.track(event, props),
  identify: (userId, traits) => client.identify(userId, traits),
  captureError: (error, props) => client.captureError(error, props),
  reset: () => client.reset(),
  setConsent: (granted) => client.setConsent(granted),
  flush: () => client.flush(),
  getVisitorId: () => client.visitorId,
  getSessionId: () => client.sessionId,
};

export default InsightFlow;
export { InsightFlowBlock, InsightFlowMask } from "./marks";
export type { InsightFlowApi } from "./api";
export type { InsightFlowOptions, KeyValueStorage, Props, TrackedEvent } from "./config";
