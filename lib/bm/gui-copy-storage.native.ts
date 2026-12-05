import { File, Paths } from "expo-file-system";
const fileFor = (scope: string) => new File(Paths.document, "bm-gui-copy-" + scope + ".json");
export async function readGuiCopy(scope: string) {
  const file = fileFor(scope);
  return file.exists ? await file.text() : null;
}
export async function writeGuiCopy(scope: string, value: string) {
  const file = fileFor(scope);
  if (!file.exists) file.create();
  file.write(value);
}
