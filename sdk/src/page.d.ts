export interface AppOptions {
    /** Your app's id, e.g. "com.example.app". */
    id?: string;
    version?: string;
    build?: string;
    /** windows, macos, linux, android or ios. Detected when left out. */
    platform?: string;
    /** electron, tauri, capacitor, cordova… Detected when left out. */
    framework?: string;
}
/** The app as the upload describes it. */
export interface AppInfo {
    pl: string;
    id: string;
    v?: string;
    b?: string;
    fw: string;
    sdk: string;
}
/** Decides once, at start, whether this page is a website or an app. */
export declare function setUpPage(options: AppOptions | undefined, version: string): AppInfo | null;
/** Path of the current page: the router's when it keeps the route in the hash, never a folder on the user's computer. */
export declare function pagePath(): string;
/** Address reported with every event. */
export declare function pageUrl(): string;
/**
 * Text that may contain file paths (error messages, stacks, sources): inside an app only the file names are kept, because
 * the folders tell the user's name.
 */
export declare function hidePaths(text: string): string;
/** Address of a page without parameters, as the replay stores it and as the referrer of the next page. */
export declare function addressOf(path: string): string;
