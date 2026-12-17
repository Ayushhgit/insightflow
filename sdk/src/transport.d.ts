import type { DeviceInfo } from "./device";
import type { Store } from "./identity";
import type { AppInfo } from "./page";
import type { RemoteConfig, TrackedEvent } from "./types";
export interface UploadResult {
    status: number;
    config?: RemoteConfig;
    quota?: boolean;
}
/** Asks for a project's tracker settings without sending any visitor data. Null when the network fails. */
export declare function fetchConfig(apiHost: string, key: string): Promise<UploadResult | null>;
/**
 * Batched delivery to POST {apiHost}/i. One upload carries the queued events plus any replay frames, so a visitor
 * costs about one request every 15 seconds while active. Bodies are text/plain (no CORS preflight). Failed uploads
 * retry with exponential backoff; unsent events survive navigation via localStorage. Every response carries the
 * project's tracker settings.
 */
export declare class Transport {
    private key;
    private store;
    private debug;
    private context;
    private onResult;
    private queue;
    private frames;
    private frameBytes;
    private timer;
    private inflight;
    private backoffUntil;
    private failures;
    private readonly url;
    /** Visitor of the latest event, for uploads that carry only replay frames. */
    private lastVid;
    constructor(apiHost: string, key: string, store: Store, debug: boolean, context: () => {
        firstSeen: number | null;
        tz: string;
        app?: AppInfo;
        device?: DeviceInfo;
    }, onResult: (r: UploadResult) => void);
    start(): void;
    stop(): void;
    enqueue(e: TrackedEvent): void;
    /** Replay frame for a session (see replay/frames.ts). */
    addFrame(sid: string, bytes: Uint8Array): void;
    private head;
    /** Events of the first queued visitor (a reset() can change the visitor mid-queue). */
    private takeEvents;
    /** Frames of the first buffered session, up to `limit` bytes (at least one frame). */
    private takeFrames;
    private restore;
    flush(): Promise<void>;
    /** Synchronous best-effort delivery while the page is hidden or unloading. Unsent events are kept for the next page. */
    flushOnUnload(): void;
    get pending(): number;
}
