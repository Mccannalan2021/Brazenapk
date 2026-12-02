/* global document */
import * as DocumentPicker from "expo-document-picker";

/** Web: download the JSON as a file. */
export async function saveJsonFile(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Web: pick a JSON file and read its text (null when cancelled). */
export async function pickJsonFile(): Promise<string | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: ["application/json", "text/plain"] });
  if (r.canceled || !r.assets?.length) return null;
  const asset = r.assets[0];
  if (asset.file) return await asset.file.text();
  return await (await fetch(asset.uri)).text();
}
