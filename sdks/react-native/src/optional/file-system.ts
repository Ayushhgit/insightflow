import type { Any } from "./main";
declare const require: (name: string) => Any;

/** Since Expo 54 the functions the SDK needs are in "legacy"; before, they were the module itself. */
export let fileSystem: Any = null;
try {
  fileSystem = require("expo-file-system/legacy");
} catch {
  try {
    fileSystem = require("expo-file-system");
  } catch {
    /* not in this app */
  }
}
