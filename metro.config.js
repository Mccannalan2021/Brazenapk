require('./scripts/generate-gui-copy.cjs').generate(__dirname);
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

config.cacheVersion = '2-gui-copy';

module.exports = withNativeWind(config, { input: './global.css' });