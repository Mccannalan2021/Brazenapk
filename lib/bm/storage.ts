// Browsers can block storage in embedded previews or private sessions.
// Keep authentication usable for this tab and make the persistence limit explicit.
const memory = new Map<string, string>();
let available = true;
export function sessionStorageAvailable() {
  return available;
}
export const authStorage = {
  async getItem(key: string) {
    try {
      const saved = globalThis.localStorage?.getItem(key);
      return saved ?? memory.get(key) ?? null;
    } catch {
      available = false;
      return memory.get(key) ?? null;
    }
  },
  async setItem(key: string, value: string) {
    memory.set(key, value);
    try {
      if (!globalThis.localStorage) {
        available = false;
        return;
      }
      globalThis.localStorage.setItem(key, value);
    } catch {
      available = false;
    }
  },
  async removeItem(key: string) {
    memory.delete(key);
    try {
      globalThis.localStorage?.removeItem(key);
    } catch {
      available = false;
    }
  },
};
