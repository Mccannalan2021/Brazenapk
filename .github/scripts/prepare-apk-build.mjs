import { readFile, writeFile } from 'node:fs/promises';

const packagePath = new URL('../../package.json', import.meta.url);
const appPackage = JSON.parse(await readFile(packagePath, 'utf8'));

// These packages are installed by Draftbit and are not needed in the shipped app.
delete appPackage.dependencies?.['@draftbit/babel-plugin-inject-jsx-source'];
delete appPackage.dependencies?.['@draftbit/iframe-element-picker'];

await writeFile(packagePath, `${JSON.stringify(appPackage, null, 2)}\n`);
