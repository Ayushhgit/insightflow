import type { AppOptions } from "./page";
export type Props = Record<string, unknown>;
export interface InsightFlowOptions {
    /** Project public key (from Settings → Tracking). */
    projectId: string;
    /** API origin, e.g. https://api.example.com. Defaults to the origin the script was loaded from. */
    apiHost?: string;
    /**
     * Set this when the page is (part of) an app: Electron, Tauri, Capacitor, Cordova, a WebView. Pages are then reported as
     * the app's screens, with its version. Local addresses such as file:// are recognised without it.
     */
    app?: AppOptions;
    capturePageViews?: boolean;
    captureClicks?: boolean;
    captureScrolls?: boolean;
    /** Session replay (InsightFlow recorder). Remote project config can still disable it. */
    captureSessions?: boolean;
    captureMouseMovement?: boolean;
    captureErrors?: boolean;
    capturePerformance?: boolean;
    captureForms?: boolean;
    /** Mask all input values in replays (default true). Passwords/payment fields are ALWAYS masked. */
    maskAllInputs?: boolean;
    /** Mask all text in replays and click labels. */
    maskAllText?: boolean;
    /** CSS selectors whose text is masked. `[data-if-mask]` is always masked. */
    maskSelectors?: string[];
    /** CSS selectors excluded from capture entirely. `[data-if-block]` is always blocked. */
    blockSelectors?: string[];
    /** 0..1 fraction of visitors tracked (deterministic per visitor). */
    sampleRate?: number;
    /** Respect navigator.doNotTrack. */
    respectDoNotTrack?: boolean;
    /** When true nothing is stored or sent until `setConsent(true)` is called. */
    requireConsent?: boolean;
    /** Drop events whose name matches (string = exact, RegExp = test). */
    excludeEvents?: Array<string | RegExp>;
    /** Mutate or drop (return null) events before they are queued. */
    beforeSend?: (event: TrackedEvent) => TrackedEvent | null;
    /** Session inactivity timeout in minutes (default 30). */
    sessionTimeoutMinutes?: number;
    debug?: boolean;
}
export interface RemoteConfig {
    replay_enabled?: boolean;
    replay_sample_rate?: number;
    sample_rate?: number;
    capture_clicks?: boolean;
    capture_scroll?: boolean;
    capture_mousemove?: boolean;
    capture_errors?: boolean;
    capture_performance?: boolean;
    mask_all_inputs?: boolean;
    mask_all_text?: boolean;
    mask_selectors?: string[];
    block_selectors?: string[];
    respect_dnt?: boolean;
    require_consent?: boolean;
}
export interface TrackedEvent {
    uuid: string;
    event: string;
    timestamp: number;
    visitor_id: string;
    session_id: string;
    pageview_id?: string;
    user_id?: string;
    url: string;
    referrer?: string;
    title?: string;
    screen_w?: number;
    screen_h?: number;
    viewport_w?: number;
    viewport_h?: number;
    doc_w?: number;
    doc_h?: number;
    lang?: string;
    tz?: string;
    is_new_visitor?: boolean;
    props?: Props;
}
export interface ResolvedConfig {
    projectId: string;
    apiHost: string;
    capturePageViews: boolean;
    captureClicks: boolean;
    captureScrolls: boolean;
    captureSessions: boolean;
    replaySampleRate: number;
    captureMouseMovement: boolean;
    captureErrors: boolean;
    capturePerformance: boolean;
    captureForms: boolean;
    maskAllInputs: boolean;
    maskAllText: boolean;
    maskSelectors: string[];
    blockSelectors: string[];
    sampleRate: number;
    respectDoNotTrack: boolean;
    requireConsent: boolean;
    excludeEvents: Array<string | RegExp>;
    beforeSend?: (event: TrackedEvent) => TrackedEvent | null;
    sessionTimeoutMs: number;
    debug: boolean;
}
export declare const MAX_SESSION_MS: number;
/** Options the tracker passes to the lazily loaded replay recorder (recorder.js). */
export interface RecorderStartOptions {
    getSession: () => {
        sessionId: string;
        visitorId: string;
    };
    /** Address of the current page, without parameters. */
    href?: () => string;
    /** The page belongs to an app, so its files cannot be loaded from elsewhere. */
    insideApp?: boolean;
    /** Hands an encoded replay frame to the tracker's transport. `urgent`: send now (page hidden or unloading). */
    send: (sessionId: string, frame: Uint8Array, urgent: boolean) => void;
    maskAllInputs: boolean;
    maskAllText: boolean;
    maskSelectors: string[];
    blockSelectors: string[];
    debug: boolean;
}
export interface RecorderAPI {
    start(opts: RecorderStartOptions): void;
    stop(): void;
}
declare global {
    interface Window {
        __insightflowRecorder?: RecorderAPI;
    }
}
