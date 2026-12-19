/** Modules that know more about the app and the device than React Native itself. */
import { main, type Any } from "./main";
declare const require: (name: string) => Any;

export let constants: Any = null;
try {
  constants = main(require("expo-constants"));
} catch {
  /* not in this app */
}

export let application: Any = null;
try {
  application = require("expo-application");
} catch {
  /* not in this app */
}

export let device: Any = null;
try {
  device = require("expo-device");
} catch {
  /* not in this app */
}

export let localization: Any = null;
try {
  localization = require("expo-localization");
} catch {
  /* not in this app */
}

export let battery: Any = null;
try {
  battery = require("expo-battery");
} catch {
  /* not in this app */
}

export let network: Any = null;
try {
  network = require("expo-network");
} catch {
  /* not in this app */
}

export let deviceInfo: Any = null;
try {
  deviceInfo = main(require("react-native-device-info"));
} catch {
  /* not in this app */
}

export let netInfo: Any = null;
try {
  netInfo = main(require("@react-native-community/netinfo"));
} catch {
  /* not in this app */
}
