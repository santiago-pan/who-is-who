/** Small, failure-tolerant JSON storage helpers (private browsing can make storage throw). */

interface Stamped<T> {
  savedAt: number;
  value: T;
}

export function saveJson<T>(storage: Storage, key: string, value: T): void {
  try {
    const stamped: Stamped<T> = { savedAt: Date.now(), value };
    storage.setItem(key, JSON.stringify(stamped));
  } catch {
    // Storage full or blocked: the feature degrades, the game keeps working.
  }
}

/** Returns null when missing, unreadable or older than `maxAgeMs`. */
export function loadJson<T>(storage: Storage, key: string, maxAgeMs = Infinity): T | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const stamped = JSON.parse(raw) as Stamped<T>;
    if (typeof stamped.savedAt !== 'number' || Date.now() - stamped.savedAt > maxAgeMs) {
      storage.removeItem(key);
      return null;
    }
    return stamped.value;
  } catch {
    return null;
  }
}

export function removeJson(storage: Storage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // Ignore.
  }
}
