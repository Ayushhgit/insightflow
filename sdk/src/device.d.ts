/**
 * Device details sent with each upload: screen, hardware, locale and network hints the browser exposes without a
 * permission prompt. Collected once per page load; the high-entropy client hints (device model, OS version, full
 * browser version) arrive asynchronously in Chromium browsers and are merged in when ready.
 */
/** Wire format: short keys, every field optional. */
export interface DeviceInfo {
    /** Screen size in CSS px, "1920x1080". */
    sc?: string;
    /** Viewport at load, "1280x720". */
    vp?: string;
    dpr?: number;
    /** Colour depth in bits. */
    cd?: number;
    /** GPU renderer and vendor (WebGL). */
    gpu?: string;
    gv?: string;
    /** Logical CPU cores, device memory in GB (Chromium rounds it). */
    cpu?: number;
    mem?: number;
    /** Max touch points (0 = no touch). */
    tp?: number;
    /** Primary language, then all preferred languages. */
    ln?: string;
    lns?: string;
    /** IANA timezone. */
    tz?: string;
    /** "dark" or "light". */
    cs?: string;
    /** Prefers reduced motion. */
    rm?: 1;
    /** Network: effective type ("4g"), downlink Mbps, round-trip ms, data saver. */
    net?: string;
    dl?: number;
    rtt?: number;
    sd?: 1;
    /** Client hints: device model, OS version, CPU architecture, full browser version. */
    mdl?: string;
    osv?: string;
    arch?: string;
    bv?: string;
    /** Visitor's session number in this browser (1 = first visit). */
    vn?: number;
    /** Cookies enabled. */
    ck?: 0 | 1;
    /** In an app on a phone or tablet: which of the two. */
    ff?: "phone" | "tablet";
}
/** Synchronous part. With `withGpu`, also probes WebGL (one context, released right away): run that when idle. */
export declare function collectDevice(withGpu: boolean): DeviceInfo;
/** Chromium client hints: phone model, OS version, architecture, full browser version. Resolves {} elsewhere. */
export declare function collectHints(): Promise<DeviceInfo>;
