/** Uncaught errors: React Native's global handler, and unhandled promise rejections in release builds. */

export interface CaughtError {
  message: string;
  source: string;
  stack: string;
  fatal: boolean;
}

interface ErrorUtilsLike {
  getGlobalHandler(): ((e: unknown, fatal?: boolean) => void) | undefined;
  setGlobalHandler(f: (e: unknown, fatal?: boolean) => void): void;
}

type Globals = {
  ErrorUtils?: ErrorUtilsLike;
  HermesInternal?: { enablePromiseRejectionTracker?: (o: object) => void };
  __DEV__?: boolean;
};

const MAX_REPEATS = 5;
/** How long a crash may wait for its report to be saved before the app goes down. */
const CRASH_GRACE_MS = 1500;

export function describeError(e: unknown, fatal: boolean): CaughtError {
  const err = e as { name?: unknown; message?: unknown; stack?: unknown } | null;
  const isError = !!err && typeof err === "object" && typeof err.message === "string";
  const name = isError && typeof err.name === "string" ? err.name : "Error";
  const message = isError ? `${name}: ${err.message as string}` : `${name}: ${safeString(e)}`;
  const stack = isError && typeof err.stack === "string" ? err.stack : "";
  return { message: message.slice(0, 500), source: firstFrame(stack), stack: stack.slice(0, 2000), fatal };
}

function safeString(v: unknown): string {
  try {
    return typeof v === "string" ? v : (JSON.stringify(v) ?? String(v));
  } catch {
    return String(v);
  }
}

/** "CartScreen.tsx:41:12" from the first stack line that has a position. */
function firstFrame(stack: string): string {
  for (const line of stack.split("\n")) {
    const m = /(?:\(|@|\s|^)((?:[a-z]+:\/\/)?[^\s()@]+?):(\d+):(\d+)\)?\s*$/i.exec(line);
    if (!m) continue;
    const file = m[1].split("?")[0].split("/").pop() || m[1];
    return `${file}:${m[2]}:${m[3]}`.slice(0, 500);
  }
  return "";
}

/**
 * Reports errors through `report`. For a fatal one, `report`'s promise (saving the event to the device) is awaited before
 * the handler that was there earlier, and ends the app, gets its turn. Returns a function that undoes everything.
 */
export function watchErrors(report: (e: CaughtError) => Promise<void> | void): () => void {
  const g = globalThis as Globals;
  const counts = new Map<string, number>();
  const once = (e: CaughtError): Promise<void> | void => {
    const n = (counts.get(e.message) ?? 0) + 1;
    counts.set(e.message, n);
    if (n <= MAX_REPEATS) return report(e);
  };
  let active = true;

  const utils = g.ErrorUtils;
  const previous = utils?.getGlobalHandler();
  const handler = (e: unknown, fatal?: boolean) => {
    if (!active) return previous?.(e, fatal);
    let saved: Promise<void> | void = undefined;
    try {
      // In development a "fatal" error shows the red screen and the app lives on.
      saved = once(describeError(e, fatal === true && !g.__DEV__));
    } catch {
      /* reporting must never replace the original error */
    }
    if (!fatal || g.__DEV__ || !saved) return previous?.(e, fatal);
    let done = false;
    const next = () => {
      if (done) return;
      done = true;
      previous?.(e, fatal);
    };
    setTimeout(next, CRASH_GRACE_MS);
    saved.then(next, next);
  };
  utils?.setGlobalHandler(handler);

  // In development React Native installs its own tracker for LogBox, and Hermes has room for one only.
  if (!g.__DEV__) {
    try {
      g.HermesInternal?.enablePromiseRejectionTracker?.({
        allRejections: true,
        onUnhandled: (_id: number, reason: unknown) => {
          if (active) void once(describeError(reason, false));
        },
        onHandled: () => {},
      });
    } catch {
      /* another engine */
    }
  }

  return () => {
    active = false;
    if (utils?.getGlobalHandler() === handler && previous) utils.setGlobalHandler(previous);
  };
}
