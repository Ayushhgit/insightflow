import { main, type Any } from "./main";
declare const require: (name: string) => Any;

export let asyncStorage: Any = null;
try {
  asyncStorage = main(require("@react-native-async-storage/async-storage"));
} catch {
  /* not in this app */
}
