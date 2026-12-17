/**
 * Modules the app may already have, loaded when they are first needed.
 *
 * Each require stands at the top level of a file in optional/, directly inside a try block, for two reasons:
 *
 * - Metro leaves a missing module out of the bundle only when its require is directly inside a try block.
 * - When a module fails to load, Metro's require does not throw. It reports a fatal error, which closes a release build. Only
 *   while another module is being loaded does it throw, and can the error be caught. That covers modules that are
 *   installed but not built into the app and, before React Native 0.74 or so, those that are not installed at all.
 */
import type { Any } from "./optional/main";
declare const require: (name: string) => Any;

/** The files in optional/ never fail. The try is for places without a require: the unit tests. */
const load = (file: () => Any): Any => {
  try {
    return file();
  } catch {
    return {};
  }
};

export const asyncStorage = (): Any => load(() => require("./optional/async-storage")).asyncStorage ?? null;
export const mmkv = (): Any => load(() => require("./optional/mmkv")).mmkv ?? null;
export const sqliteKv = (): Any => load(() => require("./optional/sqlite")).sqliteKv ?? null;
export const fileSystem = (): Any => load(() => require("./optional/file-system")).fileSystem ?? null;

const device = (): Any => load(() => require("./optional/device"));
export const expoConstants = (): Any => device().constants ?? null;
export const expoApplication = (): Any => device().application ?? null;
export const expoDevice = (): Any => device().device ?? null;
export const expoLocalization = (): Any => device().localization ?? null;
export const expoBattery = (): Any => device().battery ?? null;
export const expoNetwork = (): Any => device().network ?? null;
export const deviceInfo = (): Any => device().deviceInfo ?? null;
export const netInfo = (): Any => device().netInfo ?? null;
