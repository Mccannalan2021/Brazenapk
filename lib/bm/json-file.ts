import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import * as DocumentPicker from "expo-document-picker";

/** Phones: write the JSON to the cache and open the share sheet (save to Files, mail it…). */
export async function saveJsonFile(name: string, text: string) {
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  file.write(text);
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing isn’t available on this phone.");
  await Sharing.shareAsync(file.uri, { mimeType: "application/json", dialogTitle: name });
}

/** Phones: pick a JSON file and read its text (null when cancelled). */
export async function pickJsonFile(): Promise<string | null> {
  const r = await DocumentPicker.getDocumentAsync({
    type: ["application/json", "text/plain"],
    copyToCacheDirectory: true,
  });
  if (r.canceled || !r.assets?.length) return null;
  return await new File(r.assets[0].uri).text();
}
