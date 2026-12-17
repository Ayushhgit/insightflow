import type { InsightFlowOptions, Props } from "./types";
export declare class Tracker {
    private cfg;
    private opts;
    private store;
    private identity;
    private transport;
    private cur;
    private prevPages;
    private pending;
    private started;
    private disabled;
    private lastInput;
    private lastTick;
    private lastHeartbeat;
    private moves;
    private lastMoveSample;
    private lastMoveFlush;
    private clicks;
    private rageTimer;
    private lastMutation;
    private lastUrlChange;
    private lastScrollAt;
    private lastSelection;
    private errorCounts;
    private forms;
    private cleanup;
    private consent;
    /** Set when the page runs inside an app. */
    private app;
    /** Initialise the tracker. Safe to call once; subsequent calls are ignored. */
    init(options: InsightFlowOptions): void;
    private saveConfig;
    /** Every upload response carries the current project settings. */
    private onUpload;
    private maybeStart;
    private firstPageOfWindow;
    private appOpened;
    track(event: string, props?: Props): void;
    identify(userId: string, traits?: Props): void;
    /** Report an error the page caught itself. */
    captureError(error: unknown, props?: Props): void;
    /** Manually record a pageview (for custom routers; automatic SPA detection is on by default). */
    page(props?: Props): void;
    setConsent(granted: boolean): void;
    /** Forget the current user + visitor (call on logout). */
    reset(): void;
    getVisitorId(): string | null;
    getSessionId(): string | null;
    flush(): Promise<void>;
    private whenReady;
    private emit;
    private startPage;
    private tickEngagement;
    private heartbeat;
    private endPage;
    private onRouteChange;
    private on;
    private installListeners;
    private onMove;
    private flushMoves;
    private onClick;
    private detectRage;
    private detectDead;
    private installForms;
    private installErrors;
    private reportError;
    private capturePerformance;
    private maybeStartReplay;
    private shutdown;
    private log;
}
