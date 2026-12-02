// Draftbit visual editing only runs inside Draftbit. This no-op keeps references to it working.
module.exports = function () {
  return { visitor: {} };
};
module.exports.vitePlugin = function () {
  return { name: "draftbit-noop" };
};
