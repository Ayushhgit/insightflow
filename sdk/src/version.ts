declare const __SDK_VERSION__: string | undefined;

/** Version from package.json, filled in by the build. */
export const VERSION = typeof __SDK_VERSION__ === "string" ? __SDK_VERSION__ : "0.0.0";
