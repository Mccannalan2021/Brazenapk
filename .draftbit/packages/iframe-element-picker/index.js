// Draftbit visual editing only runs inside Draftbit. This no-op keeps references to it working.
const noop = () => {};
module.exports = { Child: new Proxy({}, { get: () => noop }) };
