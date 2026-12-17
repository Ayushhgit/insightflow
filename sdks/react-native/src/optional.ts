/**
 * Modules the app may already have. Metro leaves a missing module out of the bundle only when its require stands directly
 * inside a try block and has a literal name, hence one function each.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const require: (name: string) => any;

const main = (m: any): any => m?.default ?? m;

export function asyncStorage(): any {
  try {
    return main(require("@react-native-async-storage/async-storage"));
  } catch {
    return null;
  }
}

export function mmkv(): any {
  try {
    return require("react-native-mmkv");
  } catch {
    return null;
  }
}

export function sqliteKv(): any {
  try {
    return main(require("expo-sqlite/kv-store"));
  } catch {
    return null;
  }
}

export function legacyFileSystem(): any {
  try {
    return require("expo-file-system/legacy");
  } catch {
    return null;
  }
}

export function oldFileSystem(): any {
  try {
    return require("expo-file-system");
  } catch {
    return null;
  }
}

export function expoConstants(): any {
  try {
    return main(require("expo-constants"));
  } catch {
    return null;
  }
}

export function expoApplication(): any {
  try {
    return require("expo-application");
  } catch {
    return null;
  }
}

export function expoDevice(): any {
  try {
    return require("expo-device");
  } catch {
    return null;
  }
}

export function expoLocalization(): any {
  try {
    return require("expo-localization");
  } catch {
    return null;
  }
}

export function expoBattery(): any {
  try {
    return require("expo-battery");
  } catch {
    return null;
  }
}

export function expoNetwork(): any {
  try {
    return require("expo-network");
  } catch {
    return null;
  }
}

export function deviceInfo(): any {
  try {
    return main(require("react-native-device-info"));
  } catch {
    return null;
  }
}

export function netInfo(): any {
  try {
    return main(require("@react-native-community/netinfo"));
  } catch {
    return null;
  }
}
