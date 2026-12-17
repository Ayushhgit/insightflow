/** The app's own options merged with the project's settings. The stricter side always wins. */

export type Props = Record<string, unknown>;

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null> | string | null;
  setItem(key: string, value: string): Promise<unknown> | unknown;
}

export interface TrackedEvent {
  name: string;
  /** Epoch ms. */
  time: number;
  /** Name of the screen it happened on. */
  screen: string;
  props?: Props;
}

export interface InsightFlowOptions {
  /** Your app's public key, from the InsightFlow dashboard. */
  projectId: string;
  /** Address of your InsightFlow server, e.g. "https://insightflow.example.workers.dev". */
  apiHost: string;
  /**
   * App id and version. Found automatically in Expo apps and where react-native-device-info is installed; set it
   * otherwise to see which version people use.
   */
  app?: { id?: string; version?: string; build?: string };
  /** Track screens of React Navigation and Expo Router automatically (default true). */
  captureScreens?: boolean;
  /** Your own names for screens; return null to skip one. `path` is the default name. */
  screenName?: (route: { name: string; path: string; params?: Props }) => string | null | undefined;
  /** Track taps, with the label of what was tapped (default true). */
  captureClicks?: boolean;
  /** Track uncaught JavaScript errors (default true). */
  captureErrors?: boolean;
  /** Record what screens look like, for heatmaps and replay (default true). Typed text is never recorded. */
  captureSessions?: boolean;
  /** Measure how long the app takes to open (default true). */
  capturePerformance?: boolean;
  /** Hide all text in pictures and tap labels (default false). */
  maskAllText?: boolean;
  /** Show typed text as dots in pictures (default true). Passwords, e-mail and phone fields are always hidden. */
  maskAllInputs?: boolean;
  /** Track this share of installs, 0 to 1 (default 1). */
  sampleRate?: number;
  /** Store and send nothing until setConsent(true). */
  requireConsent?: boolean;
  /** A visit ends after this long without use (default 30). */
  sessionTimeoutMinutes?: number;
  /** Change an event before it is stored, or return null to drop it. */
  beforeSend?: (event: TrackedEvent) => TrackedEvent | null;
  /** Where to keep the visitor id and unsent events, if not in AsyncStorage, MMKV, expo-sqlite or expo-file-system. */
  storage?: KeyValueStorage;
  /** Print what the SDK does. */
  debug?: boolean;
}

/** Project settings as the server sends them with every response. */
export interface RemoteConfig {
  replay_enabled?: boolean;
  replay_sample_rate?: number;
  sample_rate?: number;
  capture_clicks?: boolean;
  capture_errors?: boolean;
  capture_performance?: boolean;
  mask_all_inputs?: boolean;
  mask_all_text?: boolean;
  require_consent?: boolean;
}

export interface ResolvedConfig {
  taps: boolean;
  errors: boolean;
  startTime: boolean;
  replay: boolean;
  replaySampleRate: number;
  sampleRate: number;
  maskAllInputs: boolean;
  maskAllText: boolean;
  requireConsent: boolean;
}

export function resolveConfig(o: InsightFlowOptions, r: RemoteConfig): ResolvedConfig {
  return {
    taps: o.captureClicks !== false && r.capture_clicks !== false,
    errors: o.captureErrors !== false && r.capture_errors !== false,
    startTime: o.capturePerformance !== false && r.capture_performance !== false,
    replay: o.captureSessions !== false && r.replay_enabled !== false,
    replaySampleRate: r.replay_sample_rate ?? 1,
    sampleRate: Math.min(o.sampleRate ?? 1, r.sample_rate ?? 1),
    maskAllInputs: o.maskAllInputs !== false || r.mask_all_inputs === true,
    maskAllText: o.maskAllText === true || r.mask_all_text === true,
    requireConsent: o.requireConsent === true || r.require_consent === true,
  };
}
