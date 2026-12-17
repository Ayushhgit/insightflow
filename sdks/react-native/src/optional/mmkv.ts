import type { Any } from "./main";
declare const require: (name: string) => Any;

export let mmkv: Any = null;
try {
  mmkv = require("react-native-mmkv");
} catch {
  /* not in this app */
}
