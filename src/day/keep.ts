/** Small things kept on the phone as JSON. */
interface Storage {
  getItem: (k: string) => Promise<string | null>;
  setItem: (k: string, v: string) => Promise<void>;
}

function storage(): Storage | null {
  try {
    const mod = require('@react-native-async-storage/async-storage');
    return (mod?.default ?? mod) as Storage;
  } catch {
    return null;
  }
}

export async function loadJson<T>(key: string, none: T): Promise<T> {
  try {
    const raw = await storage()?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : none;
  } catch {
    return none;
  }
}

export async function saveJson(key: string, value: unknown): Promise<void> {
  await storage()?.setItem(key, JSON.stringify(value)).catch(() => undefined);
}
