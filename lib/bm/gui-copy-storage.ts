import { authStorage, sessionStorageAvailable } from "./storage";
export const readGuiCopy = (scope: string) => authStorage.getItem("bm-gui-copy-" + scope);
export async function writeGuiCopy(scope: string, value: string) {
  await authStorage.setItem("bm-gui-copy-" + scope, value);
  if (!sessionStorageAvailable()) throw new Error("Browser storage is unavailable.");
}
