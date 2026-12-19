/** The SDK itself: start-up and consent, visits and time, screens, taps and errors, all turned into events. */
import { AppState, Dimensions, Linking, PixelRatio, Platform } from "react-native";
import { resolveConfig, type InsightFlowOptions, type Props, type RemoteConfig, type ResolvedConfig, type TrackedEvent } from "./config";
import { describeApp, describeDevice, describeMore, installReferrer, timezone, type AppDescription } from "./device";
import { describeError, watchErrors, type CaughtError } from "./errors";
import { canMeasureNow, currentRoot, findNavigation, measure, measureNow, pathTo, touchedTag, type Fiber, type NavigationLike, type Rect } from "./fiber";
import { EARLY_MS, Identity, type SavedIdentity } from "./identity";
import { unit, uuid, viewId } from "./ids";
import { cleanLink, utmQuery } from "./privacy";
import { Recorder } from "./replay/recorder";
import { currentScreen, screenUrl } from "./screens";
import { sinceStart } from "./startup";
import { openStorage, type Storage } from "./storage";
import { RageDetector, TouchTracker, type Tap } from "./taps";
import { controlAt, selectorOf } from "./targets";
import { fetchConfig, Uploader, type Queued, type UploadResponse, type WireEvent } from "./uploader";

const HEARTBEAT_MS = 15_000;
const SAVE_MS = 3000;
const CONFIG_TTL_MS = 24 * 60 * 60_000;
const MAX_PENDING = 200;
const MAX_PROPS = 16 * 1024;
/** Without a navigation library or a screen() call, the app counts as one screen after this long. */
const DEFAULT_SCREEN_MS = 4000;
const DEFAULT_SCREEN = "Main";
const FIRST_FRAME_WAIT_MS = 3000;
/** A start that takes longer than this was not a start the person waited for. */
const MAX_START_MS = 60_000;
/** A link belongs to the opening of the app that follows within this time. */
const LINK_FRESH_MS = 5000;

interface ScreenView {
  name: string;
  /** Tells this view from the same screen with other contents. */
  key: string;
  id: string;
  activeMs: number;
  reportedMs: number;
}

interface SavedState {
  identity?: SavedIdentity;
  consent?: boolean;
  config?: { at: number; value: RemoteConfig };
  /** Where the numbering of replay frames stands. */
  frames?: { session: string; next: number };
  /** An error that ended the app before tracking had begun. */
  crash?: { at: number; error: CaughtError };
}

type Root = { _reactInternals?: Fiber };

/** Something to do once the app is open, and when it was asked for. */
interface Waiting {
  at: number;
  run: (at: number) => void;
}

const wait = (ms: number) => new Promise<null>((r) => setTimeout(() => r(null), ms));

export class Client {
  private o: InsightFlowOptions | null = null;
  private cfg: ResolvedConfig | null = null;
  private storage: Storage | null = null;
  private storageOpen: Promise<void>;
  private opensStorage: () => void = () => {};
  private saved: SavedState = {};
  private identity: Identity | null = null;
  private uploader: Uploader | null = null;
  private recorder: Recorder | null = null;
  private app: AppDescription | null = null;
  private device: Record<string, unknown> = {};

  /** Everything needed to send events is there. */
  private ready = false;
  /** The app has been in the foreground since then; until it was, calls wait in `pending`. */
  private opened = false;
  /** Not tracking in this run: no consent, not in the sample, or an unknown key. */
  private off = false;
  private booting = false;
  private pending: Waiting[] = [];

  private view: ScreenView | null = null;
  private activeSince: number | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  private campaign = "";
  private referrer: string | undefined;
  private link: { url: string; at: number } | null = null;

  private roots = new Set<Root>();
  private navigation: NavigationLike | null = null;
  private unfollow: (() => void) | null = null;
  private searching = false;

  private startedAt = 0;
  private startMs: number | undefined;
  private drawn = false;
  private size: { w: number; h: number } | null = null;
  private firstFrame: Promise<null>;
  private frameDrawn: () => void = () => {};

  private touches = new TouchTracker<number | null>();
  private rage = new RageDetector<Props>((tap, count) => this.emit("$rageclick", { ...tap.target, clicks: count }));

  constructor() {
    this.firstFrame = new Promise((r) => (this.frameDrawn = () => r(null)));
    this.storageOpen = new Promise((r) => (this.opensStorage = r));
  }

  // ------------------------------------------------------------------ public

  start(options: InsightFlowOptions): void {
    if (this.o) return;
    if (!options?.projectId || !options.apiHost) {
      console.warn("[InsightFlow] start() needs projectId and apiHost; nothing is tracked.");
      return;
    }
    this.o = { ...options, apiHost: options.apiHost.replace(/\/+$/, "") };
    this.startedAt = Date.now();
    this.listen();
    void this.boot();
  }

  screen(name: string, props?: Props): void {
    if (typeof name !== "string" || !name) return;
    this.whenOpen((at) => this.show(name, JSON.stringify(props ?? null), at, props));
  }

  track(event: string, props?: Props): void {
    if (typeof event !== "string" || !event.trim()) return;
    this.whenOpen((at) => this.emit(event.trim().slice(0, 200), props, at));
  }

  identify(userId: string | number, traits?: Props): void {
    if (userId === undefined || userId === null || userId === "") return;
    this.whenOpen((at) => {
      this.identity!.identify(String(userId).slice(0, 200));
      this.emit("$identify", traits, at);
    });
  }

  captureError(error: unknown, props?: Props): void {
    const e = describeError(error, false);
    this.whenOpen((at) => this.emit("$exception", { ...props, ...e }, at));
  }

  reset(): void {
    this.whenOpen((at) => {
      const v = this.view;
      this.leaveScreen(at);
      this.identity!.reset(at);
      this.identity!.touch(at);
      this.openVisit(at, v);
    });
  }

  setConsent(granted: boolean): void {
    if (granted) {
      this.saved.consent = true;
      this.off = false;
      void this.save();
      void this.resume();
      return;
    }
    this.shutdown();
    this.identity = null;
    this.saved = { consent: false, config: this.saved.config };
    void this.save();
    void this.storage?.set("queue", []);
  }

  async flush(): Promise<void> {
    this.recorder?.flush();
    await this.uploader?.flush();
  }

  get visitorId(): string | null {
    return this.opened ? this.identity!.visitorId : null;
  }

  get sessionId(): string | null {
    return this.opened ? this.identity!.sessionId : null;
  }

  // ------------------------------------------------------------------ from the component around the app

  attach(root: Root): void {
    this.roots.add(root);
    this.guard(() => this.followNavigation());
    this.searchNavigation();
  }

  detach(root: Root): void {
    this.roots.delete(root);
  }

  /** The app has been laid out; two frames after the first time it is on the screen. */
  laidOut(size?: { width: number; height: number }): void {
    if (size && size.width > 0 && size.height > 0) this.size = { w: Math.round(size.width), h: Math.round(size.height) };
    if (this.drawn) return;
    this.drawn = true;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        this.startMs ??= sinceStart();
        this.frameDrawn();
      }),
    );
  }

  /* eslint-disable @typescript-eslint/no-explicit-any */
  readonly touchHandlers = {
    onTouchStartCapture: (e: any) =>
      this.guard(() => {
        const n = e.nativeEvent;
        this.touches.start(n.pageX, n.pageY, n.touches?.length ?? 1, touchedTag(e), Date.now());
      }),
    onTouchMoveCapture: (e: any) =>
      this.guard(() => {
        this.touches.move(e.nativeEvent.pageX, e.nativeEvent.pageY);
        this.recorder?.move(e.nativeEvent.pageX, e.nativeEvent.pageY);
      }),
    onTouchEndCapture: (e: any) =>
      this.guard(() => {
        this.recorder?.endPath();
        const tap = this.touches.end(e.nativeEvent.pageX, e.nativeEvent.pageY, Date.now());
        if (tap) this.tapped(tap);
      }),
    onTouchCancelCapture: (e: any) =>
      this.guard(() => {
        this.recorder?.endPath();
        const tap = this.touches.cancel(e.nativeEvent?.pageX, e.nativeEvent?.pageY, Date.now());
        if (tap) this.tapped(tap);
      }),
  };

  // ------------------------------------------------------------------ start-up

  private listen(): void {
    AppState.addEventListener("change", (s) => {
      if (s === "active") this.guard(() => this.foreground());
      else if (s === "background") this.guard(() => this.background());
      // "inactive" is the moment in between, or a notification shade: still the same use of the app.
    });
    Dimensions.addEventListener("change", () => {
      this.device.vp = describeDevice().vp;
      this.recorder?.screenChanged();
    });
    Linking.addEventListener("url", ({ url }) => this.guard(() => this.openedBy(url)));
    watchErrors((e) => this.uncaught(e));
  }

  private async boot(): Promise<void> {
    try {
      this.storage = await openStorage(this.o!.storage);
      this.saved = { ...(await this.storage.get<SavedState>("state")), ...this.saved };
      this.opensStorage();
      if (!this.storage.persistent) {
        this.log("no storage found: install @react-native-async-storage/async-storage, or every launch looks like a new visitor", true);
      }
      await this.resume();
    } catch (e) {
      this.log(`could not start: ${String(e)}`, true);
    }
  }

  /** Starts tracking as soon as nothing speaks against it: at launch, or when consent is given. */
  private async resume(): Promise<void> {
    if (!this.storage || this.ready || this.off || this.booting) return;
    if (this.needsConsent()) return this.log("waiting for consent");
    this.booting = true;
    try {
      const remote = await this.projectSettings();
      if (!remote) return;
      this.cfg = resolveConfig(this.o!, remote);
      if (this.needsConsent()) return this.log("waiting for consent");
      await this.open();
    } finally {
      this.booting = false;
    }
  }

  /** Consent was refused, or is required and not there yet. */
  private needsConsent(): boolean {
    const required = this.o!.requireConsent || this.saved.config?.value.require_consent;
    return this.saved.consent === false || (!!required && !this.saved.consent);
  }

  /** The project's settings: from the last answer if it is recent, else asked for. Null for an unknown key. */
  private async projectSettings(): Promise<RemoteConfig | null> {
    const cached = this.saved.config;
    if (cached && Date.now() - cached.at < CONFIG_TTL_MS) return cached.value;
    const r = await fetchConfig(this.o!.apiHost, this.o!.projectId);
    if (r?.status === 404) {
      this.off = true;
      this.log("unknown project key: nothing is tracked", true);
      return null;
    }
    if (r?.config) this.saved.config = { at: Date.now(), value: r.config };
    return r?.config ?? cached?.value ?? {};
  }

  private async open(): Promise<void> {
    const o = this.o!;
    const identity = new Identity(this.saved.identity ?? null, (o.sessionTimeoutMinutes ?? 30) * 60_000, Date.now());
    this.identity = identity;
    if (unit(identity.visitorId) >= this.cfg!.sampleRate) {
      this.off = true;
      return this.log("this install is not in the sample");
    }
    const app = describeApp(o);
    this.app = app;
    this.device = describeDevice();
    void describeMore().then((more) => {
      for (const [k, v] of Object.entries(more)) if (v !== undefined) this.device[k] = v;
    });
    const uploader = new Uploader(
      `${o.apiHost}/i`,
      o.projectId,
      () => ({ tz: timezone(), a: app, d: { ...this.device, vn: identity.visits } }),
      (r) => this.answered(r),
      (m) => this.log(m),
    );
    uploader.restore(await this.storage!.get<Queued[]>("queue"));
    this.uploader = uploader;
    const [link, installed] = await Promise.all([
      Promise.race([Linking.getInitialURL().catch(() => null), wait(800)]),
      identity.visits === 0 && Platform.OS === "android" ? Promise.race([installReferrer(), wait(800)]) : null,
    ]);
    if (link) this.openedBy(link);
    this.installedFrom(installed);
    // The first event says how long the start took, so it waits for the first frame.
    await Promise.race([this.firstFrame, wait(FIRST_FRAME_WAIT_MS)]);
    if (this.off) return; // consent was withdrawn meanwhile
    this.ready = true;
    this.log(`tracking ${app.id ?? "app"} ${app.v ?? ""}`);
    if (AppState.currentState !== "background") this.foreground();
  }

  /** A link that opened the app. Development builds are opened by links too; those say nothing about visitors. */
  private openedBy(url: string): void {
    if (/^exps?:\/\/|expo-development-client/i.test(url)) return;
    this.link = { url: cleanLink(url), at: Date.now() };
    this.campaign = utmQuery(url.split("#")[0].split("?")[1] ?? "") || this.campaign;
  }

  private installedFrom(referrer: string | null): void {
    if (!referrer || this.campaign) return;
    if (/gclid=/.test(referrer)) this.campaign = "utm_source=google&utm_medium=cpc";
    else if (/utm_source=google-play&utm_medium=organic/.test(referrer)) this.referrer = "android-app://com.android.vending";
    else this.campaign = utmQuery(referrer);
  }

  // ------------------------------------------------------------------ visits and time

  private foreground(): void {
    if (!this.ready || this.activeSince !== null) return;
    const now = Date.now();
    if (!this.opened) this.openApp(now);
    else {
      this.activeSince = now;
      if (this.identity!.touch(now)) {
        const v = this.view;
        this.view = null;
        this.openVisit(now, v);
      } else {
        this.appOpened(now, false);
      }
    }
    this.heartbeat ??= setInterval(() => this.guard(() => this.beat()), HEARTBEAT_MS);
    this.record();
    void this.flush();
  }

  /** The first look at the app in this process. */
  private openApp(now: number): void {
    this.opened = true;
    const crash = this.saved.crash;
    this.saved.crash = undefined;
    if (crash) {
      // Nothing was reported of the start that ended in this error.
      const at = Math.min(crash.at, now);
      this.identity!.touch(at);
      this.emit("$app_open", { cold: true }, at, { url: screenUrl(this.appId, "") });
      this.emit("$exception", { ...crash.error }, at);
    }
    // The app was in use while the SDK got ready, so the visit begins with the first call that had to wait, usually the
    // first screen. After a long wait, as for consent, it begins now.
    const calls = this.pending;
    this.pending = [];
    const first = calls[0]?.at ?? now;
    const begin = first < now && now - first < EARLY_MS ? first : now;
    this.activeSince = begin;
    this.identity!.touch(begin);
    this.appOpened(begin, true);
    for (const c of calls) this.guard(() => c.run(Math.max(c.at, begin)));
    this.searchNavigation();
    setTimeout(() => {
      if (!this.view && this.opened) this.guard(() => this.show(DEFAULT_SCREEN, "", begin));
    }, DEFAULT_SCREEN_MS);
  }

  /** A new visit while the process lives on: after a long break, or for another person after reset(). */
  private openVisit(now: number, showing: ScreenView | null): void {
    this.appOpened(now, false, showing?.name);
    if (showing) this.show(showing.name, showing.key, now);
  }

  private appOpened(now: number, cold: boolean, screen = this.view?.name ?? ""): void {
    const start = cold && this.cfg!.startTime && now - this.startedAt < MAX_START_MS && (this.startMs ?? MAX_START_MS) < MAX_START_MS ? this.startMs : undefined;
    const link = this.link && now - this.link.at < LINK_FRESH_MS ? this.link.url : undefined;
    this.link = null;
    this.emit("$app_open", { cold, start_ms: start, link }, now, { url: screenUrl(this.appId, screen) });
  }

  private background(): void {
    if (!this.ready || this.activeSince === null) return;
    const now = Date.now();
    this.reportTime(now, 1);
    this.emit("$app_background", undefined, now);
    this.activeSince = null;
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    this.recorder?.stop();
    // Saved first: the system may stop the app before the upload ends.
    void this.save()
      .then(() => this.uploader?.flush())
      .then(() => this.save());
  }

  private beat(): void {
    this.reportTime(Date.now(), 1000);
    this.searchNavigation();
    void this.flush();
  }

  /** Adds the time since the last look to the current screen. */
  private countTime(now: number): void {
    if (this.activeSince === null) return;
    if (this.view) this.view.activeMs += Math.max(0, now - this.activeSince);
    this.activeSince = now;
  }

  private reportTime(now: number, least: number): void {
    this.countTime(now);
    const v = this.view;
    if (!v || v.activeMs - v.reportedMs < least) return;
    const delta = v.activeMs - v.reportedMs;
    v.reportedMs = v.activeMs;
    this.emit("$engagement", { engaged_ms: delta }, now);
  }

  // ------------------------------------------------------------------ screens

  private show(name: string, key: string, at: number, props?: Props): void {
    if (this.view?.name === name && this.view.key === key) return;
    const source = this.view ? undefined : { url: `${screenUrl(this.appId, name)}${this.campaign ? `?${this.campaign}` : ""}`, r: this.referrer };
    this.leaveScreen(at);
    this.view = { name, key, id: viewId(), activeMs: 0, reportedMs: 0 };
    this.emit("$pageview", props, at, source);
    if (source) {
      this.campaign = "";
      this.referrer = undefined;
    }
    this.recorder?.screenChanged();
  }

  private leaveScreen(at: number): void {
    this.countTime(at);
    const v = this.view;
    if (!v) return;
    this.emit("$pageleave", { engaged_ms: v.activeMs - v.reportedMs, total_engaged_ms: v.activeMs, duration_ms: v.activeMs }, at);
    this.view = null;
  }

  private get appId(): string {
    return this.app?.id ?? "app";
  }

  private anyFiber(): Fiber | null {
    for (const r of this.roots) if (r._reactInternals) return r._reactInternals;
    return null;
  }

  /**
   * Looks for the app's navigation, with growing pauses: it may appear late, after a splash or sign-in screen. Every
   * heartbeat looks again, because an app can also mount its navigation anew.
   */
  private searchNavigation(): void {
    if (this.searching) return;
    this.searching = true;
    let tries = 0;
    const look = () => {
      this.guard(() => this.followNavigation());
      if ((this.navigation && this.view) || ++tries > 6) this.searching = false;
      else setTimeout(look, 50 * 2 ** tries);
    };
    look();
  }

  private followNavigation(): void {
    if (!this.o || this.off || this.o.captureScreens === false) return;
    const root = currentRoot(this.anyFiber());
    const nav = root && findNavigation(root);
    if (nav && nav !== this.navigation) {
      this.unfollow?.();
      this.navigation = nav;
      this.unfollow = nav.addListener("state", () => this.guard(() => this.navigated()));
    }
    this.navigated();
  }

  private navigated(): void {
    const route = this.navigation && currentScreen(this.navigation);
    if (!route) return;
    const name = this.o!.screenName ? this.o!.screenName(route) : route.path;
    if (name) this.whenOpen((at) => this.show(name, route.key, at));
  }

  // ------------------------------------------------------------------ taps

  private tapped(tap: Tap<number | null>): void {
    this.recorder?.tap(tap.x, tap.y);
    if (!this.opened || !this.cfg!.taps) return;
    const root = currentRoot(this.anyFiber());
    const path = root && tap.target !== null ? pathTo(root, tap.target) : null;
    const control = path && controlAt(path, this.cfg!.maskAllText);
    const report = (r: Rect | null) => {
      const within = (v: number, from: number, size: number) => (size > 0 ? Math.round(Math.min(1, Math.max(0, (v - from) / size)) * 1e4) / 1e4 : 0.5);
      const props = {
        x: Math.round(tap.x),
        y: Math.round(tap.y),
        ex: r ? within(tap.x, r.x, r.w) : 0.5,
        ey: r ? within(tap.y, r.y, r.h) : 0.5,
        selector: control ? selectorOf(control) : "",
        text: control?.label ?? "",
        tag: control?.type ?? "",
      };
      this.emit("$click", props, tap.at);
      this.rage.add({ ...tap, target: props });
    };
    if (!control) report(null);
    else if (canMeasureNow()) report(measureNow(control.host));
    else void measure(control.host).then((r) => this.guard(() => report(r)));
  }

  // ------------------------------------------------------------------ errors

  private uncaught(e: CaughtError): Promise<void> | void {
    if (this.off || this.o!.captureErrors === false || this.cfg?.errors === false) return;
    if (e.fatal && !this.opened) return this.keepCrash(e);
    this.whenOpen((at) => {
      if (e.fatal) this.reportTime(at, 1);
      this.emit("$exception", { ...e }, at);
    });
    if (!e.fatal) return;
    void this.flush();
    return this.save();
  }

  /** For the next launch to report. An error in the first render comes before even the storage is open. */
  private async keepCrash(error: CaughtError): Promise<void> {
    const at = Date.now();
    await this.storageOpen;
    if (this.needsConsent()) return;
    this.saved.crash = { at, error };
    await this.save();
  }

  // ------------------------------------------------------------------ pictures

  private record(): void {
    if (!this.cfg!.replay) return this.recorder?.stop();
    this.recorder ??= new Recorder({
      anyFiber: () => this.anyFiber(),
      where: () => {
        if (!this.opened || !this.view || this.activeSince === null) return null;
        const session = this.identity!.sessionId;
        return unit(`${session}:replay`) < this.cfg!.replaySampleRate ? { session, href: screenUrl(this.appId, this.view.name) } : null;
      },
      send: (session, frame) => this.uploader?.addFrame(session, frame),
      // The saved number may be a little behind what was sent before the app ended, so it skips ahead.
      firstIndex: (session) => (this.saved.frames?.session === session ? this.saved.frames.next + 100 : 0),
      nextIndex: (session, next) => {
        this.saved.frames = { session, next };
      },
      maskAllText: () => this.cfg!.maskAllText,
      maskAllInputs: () => this.cfg!.maskAllInputs,
      fontScale: () => PixelRatio.getFontScale(),
      ios: Platform.OS === "ios",
      log: (m) => this.log(m),
    });
    this.recorder.start();
  }

  // ------------------------------------------------------------------ events

  private whenOpen(run: (at: number) => void): void {
    const at = Date.now();
    if (this.opened) return this.guard(() => run(at));
    if (this.off || this.saved.consent === false) return;
    if (this.pending.length < MAX_PENDING) this.pending.push({ at, run });
  }

  private emit(name: string, props?: Props, at = Date.now(), extra?: Partial<WireEvent>): void {
    if (!this.opened || !this.identity || !this.uploader) return;
    // The visit can end while the app stays open; what happens now then belongs to a new one.
    if (this.identity.touch(at)) {
      const v = this.view;
      this.view = null;
      this.openVisit(at, v);
    }
    let event: TrackedEvent | null = { name, time: at, screen: this.view?.name ?? "", props: cleanProps(props) };
    if (this.o!.beforeSend) {
      try {
        event = this.o!.beforeSend(event);
      } catch (e) {
        this.log(`beforeSend failed: ${String(e)}`, true);
      }
      if (!event) return;
    }
    const size = this.windowSize();
    this.uploader.add(this.identity.visitorId, this.identity.firstSeen, {
      u: uuid(),
      n: event.name,
      t: event.time,
      s: this.identity.sessionId,
      p: this.view?.id,
      i: this.identity.userId,
      url: screenUrl(this.appId, this.view?.name ?? ""),
      dw: size.w,
      dh: size.h,
      vh: size.h,
      nv: this.identity.visits === 1 ? 1 : undefined,
      pr: event.props,
      ...extra,
    });
    this.saveSoon();
  }

  /** Size of the area touches are measured in: the app's own, which can be a little smaller than the window. */
  private windowSize(): { w: number; h: number } {
    if (this.size) return this.size;
    const d = Dimensions.get("window");
    return { w: Math.round(d.width), h: Math.round(d.height) };
  }

  private answered(r: UploadResponse): void {
    if (r.status === 404) {
      this.log("unknown project key: tracking stops", true);
      return this.shutdown();
    }
    if (!r.config) return;
    this.saved.config = { at: Date.now(), value: r.config };
    this.cfg = resolveConfig(this.o!, r.config);
    if (this.needsConsent() || (this.identity && unit(this.identity.visitorId) >= this.cfg.sampleRate)) return this.shutdown();
    if (this.activeSince !== null) this.record();
  }

  private shutdown(): void {
    this.off = true;
    this.ready = false;
    this.opened = false;
    this.pending = [];
    this.recorder?.stop();
    this.recorder = null;
    this.uploader?.stop();
    this.uploader = null;
    this.rage.stop();
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    this.activeSince = null;
    this.view = null;
    this.unfollow?.();
    this.unfollow = null;
    this.navigation = null;
  }

  // ------------------------------------------------------------------ helpers

  private saveSoon(): void {
    this.saveTimer ??= setTimeout(() => {
      this.saveTimer = null;
      void this.save();
    }, SAVE_MS);
  }

  private async save(): Promise<void> {
    if (!this.storage) return;
    if (this.identity && !this.off) this.saved.identity = this.identity.toJSON();
    const queue = this.uploader?.pending;
    await this.storage.set("state", this.saved);
    if (queue) await this.storage.set("queue", queue);
  }

  /** Nothing the SDK does may ever surface in the app. */
  private guard(f: () => void): void {
    try {
      f();
    } catch (e) {
      this.log(String(e));
    }
  }

  private log(message: string, always = false): void {
    const dev = (globalThis as { __DEV__?: boolean }).__DEV__ === true;
    if (this.o?.debug || (always && dev)) console.info(`[InsightFlow] ${message}`);
  }
}

/** Properties as plain JSON; the server drops anything larger than 16 KB, so it is not even sent. */
function cleanProps(props: Props | undefined): Props | undefined {
  if (!props) return undefined;
  try {
    const json = JSON.stringify(props);
    if (!json || json === "{}") return undefined;
    return json.length > MAX_PROPS ? { _truncated: true } : (JSON.parse(json) as Props);
  } catch {
    return { _unserializable: true };
  }
}
