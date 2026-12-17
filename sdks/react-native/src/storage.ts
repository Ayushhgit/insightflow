/** Small persistent state, kept in whatever storage the app already has. */
import type { KeyValueStorage } from "./config";
import { asyncStorage, legacyFileSystem, mmkv, oldFileSystem, sqliteKv } from "./optional";

export interface Storage {
  /** False when nothing on this device can keep data: every launch then looks like a new visitor. */
  persistent: boolean;
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
}

const PREFIX = "insightflow:";

const isStorage = (s: unknown): s is KeyValueStorage =>
  !!s && typeof (s as KeyValueStorage).getItem === "function" && typeof (s as KeyValueStorage).setItem === "function";

function fromMmkv(): KeyValueStorage | null {
  const m = mmkv();
  if (!m) return null;
  try {
    const store = typeof m.createMMKV === "function" ? m.createMMKV({ id: "insightflow" }) : new m.MMKV({ id: "insightflow" });
    return { getItem: (k) => store.getString(k) ?? null, setItem: (k, v) => store.set(k, v) };
  } catch {
    return null; // installed, but its native part is missing in this build
  }
}

function fromFiles(): KeyValueStorage | null {
  const fs = legacyFileSystem() ?? oldFileSystem();
  const dir: string | undefined = fs?.documentDirectory ?? undefined;
  if (!dir || typeof fs.readAsStringAsync !== "function") return null;
  const file = (k: string) => dir + k.replace(/[^a-z0-9]/gi, "_") + ".json";
  return {
    getItem: async (k) => ((await fs.getInfoAsync(file(k))).exists ? fs.readAsStringAsync(file(k)) : null),
    setItem: (k, v) => fs.writeAsStringAsync(file(k), v),
  };
}

/** AsyncStorage throws on the first call when its native module is not linked, so a candidate has to prove itself. */
async function works(s: KeyValueStorage): Promise<boolean> {
  try {
    await s.setItem(PREFIX + "probe", "1");
    return (await s.getItem(PREFIX + "probe")) === "1";
  } catch {
    return false;
  }
}

export async function openStorage(custom: KeyValueStorage | undefined): Promise<Storage> {
  const candidates = [() => custom, asyncStorage, fromMmkv, sqliteKv, fromFiles];
  for (const make of candidates) {
    const s = make() as unknown;
    if (isStorage(s) && (await works(s))) {
      return {
        persistent: true,
        async get<T>(key: string) {
          try {
            const raw = await s.getItem(PREFIX + key);
            return raw ? (JSON.parse(raw) as T) : null;
          } catch {
            return null;
          }
        },
        async set(key, value) {
          try {
            await s.setItem(PREFIX + key, JSON.stringify(value));
          } catch {
            /* a full disk must not break the app */
          }
        },
      };
    }
  }
  const memory = new Map<string, string>();
  return {
    persistent: false,
    async get<T>(key: string) {
      const raw = memory.get(key);
      return raw ? (JSON.parse(raw) as T) : null;
    },
    async set(key, value) {
      memory.set(key, JSON.stringify(value));
    },
  };
}
