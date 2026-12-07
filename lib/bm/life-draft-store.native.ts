import * as SecureStore from "expo-secure-store";
import { createDraftStore } from "./life-draft-store-core";
// Encrypted native storage, no cloud backup of draft payloads.
export const lifeDraftPersistent = true;
export const lifeDraftStore = createDraftStore({
  getItem: key => SecureStore.getItemAsync(key),
  setItem: (key,value) => SecureStore.setItemAsync(key,value,{keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY}),
  removeItem: key => SecureStore.deleteItemAsync(key),
});
