import { createDraftStore } from "./life-draft-store-core";
// Never put private draft contents in localStorage or browser caches.
const memory = new Map<string,string>();
export const lifeDraftPersistent = false;
export const lifeDraftStore = createDraftStore({
  async getItem(key) { return memory.get(key) ?? null; },
  async setItem(key,value) { memory.set(key,value); },
  async removeItem(key) { memory.delete(key); },
});
