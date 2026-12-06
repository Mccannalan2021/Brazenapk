require('./scripts/generate-gui-copy.cjs').generate(__dirname);
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

/** @type {import('expo/metro-config').MetroConfig} */
// eslint-disable-next-line no-undef
const config = getDefaultConfig(__dirname);

config.cacheStores = ({ FileStore }) => [
new FileStore({
  root: '.metro-cache',
}),
];

// Per-icon imports keep Expo from pulling the Lucide barrel into the entry bundle.
const lucidePrefix = 'lucide-react-native/dist/esm/icons/';
const lucideDirectory = path.resolve(path.dirname(require.resolve('lucide-react-native')), '../esm/icons');
config.resolver.resolveRequest = (context, name, platform) => {
  if (name.startsWith(lucidePrefix)) {
    const filename = name.slice(lucidePrefix.length);
    return context.resolveRequest(context, path.join(lucideDirectory, filename), platform);
  }
  return context.resolveRequest(context, name, platform);
};

config.cacheVersion = '3-gui-copy-lucide';

module.exports = withNativeWind(config, { input: './global.css' });
