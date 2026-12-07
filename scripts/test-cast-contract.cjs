const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const cast = fs.readFileSync(path.join(root, "lib", "bm", "cast.ts"), "utf8");
const bridge = fs.readFileSync(path.join(root, "components", "bm", "cast-bridge.tsx"), "utf8");

assert.match(cast, /expiresAt:\s*Date\.now\(\)\s*\+\s*90_000/);
assert.match(cast, /pendingRequest\?\.id\s*!==\s*requestId/);
assert.match(bridge, /request\.expiresAt\s*<=\s*Date\.now\(\)/);
assert.match(bridge, /if\s*\(!client\)\s*\{[\s\S]*setTimeout\(\(\)\s*=>\s*clearPendingCastMedia\(request\.id\)/);
assert.match(bridge, /\.loadMedia\(/);
assert.match(bridge, /metadata:\s*\{\s*type:\s*"generic",\s*title:\s*request\.title\s*\}/);
assert.match(bridge, /catch\(\(error: unknown\)\s*=>\s*\{[\s\S]*clearPendingCastMedia\(request\.id\)/);

console.log("Cast pending-media lifecycle contract passed.");
