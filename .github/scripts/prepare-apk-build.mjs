import { readFile } from 'node:fs/promises';

const appPackage = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'));
const lockfile = await readFile(new URL('../../yarn.lock', import.meta.url), 'utf8');

// Keep this existing entry point for older workflows, but never rewrite the manifest.
for (const section of ['dependencies', 'devDependencies', 'optionalDependencies']) {
  if (Object.keys(appPackage[section] ?? {}).some(name => name.startsWith('@draftbit/'))) {
    throw new Error('Draftbit dependencies must not be present in the app manifest.');
  }
}
if (lockfile.includes('@draftbit/')) throw new Error('Draftbit dependency remains in yarn.lock.');
console.log('Standalone app manifest and lockfile contain no Draftbit packages.');
