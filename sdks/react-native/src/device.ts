/** The app and the device it runs on: what React Native itself knows, plus what optional modules of the app can add. */
import { AccessibilityInfo, Appearance, Dimensions, NativeModules, PixelRatio, Platform } from "react-native";
import type { InsightFlowOptions } from "./config";
import { deviceInfo, expoApplication, expoBattery, expoConstants, expoDevice, expoLocalization, expoNetwork, netInfo } from "./optional";
import { SDK_VERSION } from "./version";

type Dict = Record<string, unknown>;

/** Runs `f`; a missing or failing module is the same as one that knows nothing. */
function safe<T>(f: () => T): T | undefined {
  try {
    return f() ?? undefined;
  } catch {
    return undefined;
  }
}
const text = (v: unknown): string | undefined => (typeof v === "string" && v && v !== "unknown" ? v : typeof v === "number" ? String(v) : undefined);
const size = (d: { width: number; height: number }) => `${Math.round(d.width)}x${Math.round(d.height)}`;
const gigabytes = (bytes: unknown) => (typeof bytes === "number" && bytes > 0 ? Math.round((bytes / 2 ** 30) * 10) / 10 : undefined);

export interface AppDescription {
  pl: string;
  id?: string;
  v?: string;
  b?: string;
  fw: string;
  sdk: string;
  in?: string;
}

/** Expo Go runs other people's apps: its own id and version say nothing about this one. */
const inExpoGo = (constants: Dict | null) => constants?.appOwnership === "expo" || constants?.executionEnvironment === "storeClient";

export function describeApp(o: InsightFlowOptions): AppDescription {
  const constants = expoConstants() as Dict | null;
  const config = safe(() => (constants?.expoConfig ?? constants?.manifest) as Dict | undefined);
  const ios = Platform.OS === "ios";
  const os = safe(() => (ios ? config?.ios : config?.android) as Dict | undefined);
  const application = inExpoGo(constants) ? null : expoApplication();
  const info = inExpoGo(constants) ? null : deviceInfo();
  const ask = (name: string) => safe(() => text(info?.[name]?.()));
  return {
    pl: Platform.OS,
    id: o.app?.id ?? text(application?.applicationId) ?? ask("getBundleId") ?? text(ios ? os?.bundleIdentifier : os?.package) ?? text(config?.slug),
    v: o.app?.version ?? text(application?.nativeApplicationVersion) ?? ask("getVersion") ?? text(config?.version),
    b: o.app?.build ?? text(application?.nativeBuildVersion) ?? ask("getBuildNumber") ?? text(ios ? os?.buildNumber : os?.versionCode),
    fw: "react-native",
    sdk: SDK_VERSION,
    in: inExpoGo(constants) ? "expo-go" : ask("getInstallerPackageNameSync"),
  };
}

function locale(): string | undefined {
  return (
    safe(() => Intl.DateTimeFormat().resolvedOptions().locale) ??
    safe(() => text(NativeModules.I18nManager?.localeIdentifier)) ??
    safe(() => text((NativeModules.SettingsManager?.settings as Dict | undefined)?.AppleLocale))
  );
}

export const timezone = (): string | undefined => safe(() => Intl.DateTimeFormat().resolvedOptions().timeZone);

/** Details that are known at once. */
export function describeDevice(): Dict {
  const c = safe(() => Platform.constants) ?? {};
  const android = Platform.OS === "android";
  const ios = Platform.OS === "ios";
  const device = expoDevice();
  const info = deviceInfo();
  const screen = Dimensions.get("screen");
  const window = Dimensions.get("window");
  const pad = ios && (Platform.isPad === true || c.interfaceIdiom === "pad");
  const phoneOrTablet = android || ios;
  const model = text(device?.modelName) ?? safe(() => text(info?.getModel?.())) ?? text(c.Model) ?? (ios ? (pad ? "iPad" : "iPhone") : undefined);
  const build = `${text(c.Fingerprint) ?? ""} ${model ?? ""}`;
  return {
    mf: text(device?.manufacturer) ?? text(c.Manufacturer) ?? (ios ? "Apple" : undefined),
    mdl: model,
    osv: android ? (text(c.Release) ?? text(device?.osVersion)) : (text(Platform.Version) ?? text(c.osVersion)),
    api: android && typeof Platform.Version === "number" ? Platform.Version : undefined,
    ff: Platform.isTV ? "tv" : !phoneOrTablet ? "desktop" : pad || (android && Math.min(screen.width, screen.height) >= 600) ? "tablet" : "phone",
    sc: size(screen),
    vp: size(window),
    dpr: PixelRatio.get(),
    fsz: Math.round(PixelRatio.getFontScale() * 100) / 100,
    mem: gigabytes(device?.totalMemory) ?? gigabytes(safe(() => info?.getTotalMemorySync?.())),
    arch: safe(() => text(device?.supportedCpuArchitectures?.[0])),
    ln: locale(),
    lns: safe(() => (expoLocalization()?.getLocales?.() as { languageTag: string }[]).map((l) => l.languageTag).slice(0, 6).join(",")),
    tz: timezone(),
    cs: safe(() => (Appearance.getColorScheme() === "dark" ? "dark" : "light")),
    car: safe(() => text(info?.getCarrierSync?.())),
    emu: device?.isDevice === false || /generic|sdk_gphone|emulator|Android SDK built for/i.test(build) || safe(() => info?.isEmulatorSync?.() === true) ? 1 : undefined,
  };
}

const NETWORKS = ["wifi", "cellular", "ethernet", "vpn", "none"];

/** Details that have to be asked for. Each resolves on its own; the server takes whatever arrives first. */
export async function describeMore(): Promise<Dict> {
  const out: Dict = {};
  const add = async (f: () => Promise<Dict>) => {
    try {
      Object.assign(out, await f());
    } catch {
      /* module missing or refused */
    }
  };
  const net = netInfo();
  const network = expoNetwork();
  const battery = expoBattery();
  const info = deviceInfo();
  await Promise.all([
    add(async () => ({ rm: (await AccessibilityInfo.isReduceMotionEnabled()) ? 1 : undefined })),
    add(async () => {
      const s = net ? await net.fetch() : await network.getNetworkStateAsync();
      const type = String(s?.type ?? "").toLowerCase();
      const carrier = text(s?.details?.carrier);
      return { ...(NETWORKS.includes(type) ? { net: type } : {}), ...(carrier ? { car: carrier } : {}) };
    }),
    add(async () => {
      const level = battery ? await battery.getBatteryLevelAsync() : await info.getBatteryLevel();
      const charging = battery ? [2, 3].includes(await battery.getBatteryStateAsync()) : await info.isBatteryCharging();
      return typeof level === "number" && level >= 0 ? { bt: Math.round(level * 100), bc: charging ? 1 : undefined } : {};
    }),
  ]);
  return out;
}

/** Google Play tells an Android app which campaign led to its installation. */
export async function installReferrer(): Promise<string | null> {
  const application = expoApplication();
  const info = deviceInfo();
  try {
    const r = application?.getInstallReferrerAsync ? await application.getInstallReferrerAsync() : await info?.getInstallReferrer?.();
    return text(r) ?? null;
  } catch {
    return null;
  }
}
