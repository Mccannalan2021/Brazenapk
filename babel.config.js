module.exports = function (api) {
  api.cache(true);
  const plugins = [];
  if (process.env.DRAFTBIT_GITHUB_APK_BUILD === '1') {
    plugins.length = 0;
  }

  return {
    presets: [['babel-preset-expo', { jsxImportSource: 'nativewind', unstable_transformImportMeta: true }], 'nativewind/babel'],
    plugins
  };
};
