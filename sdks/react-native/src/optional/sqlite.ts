import { main, type Any } from "./main";
declare const require: (name: string) => Any;

export let sqliteKv: Any = null;
try {
  sqliteKv = main(require("expo-sqlite/kv-store"));
} catch {
  /* not in this app */
}
