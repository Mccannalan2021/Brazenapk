const assert = require("node:assert/strict");
const { collect } = require("./generate-gui-copy.cjs");
const found = new Set();
collect('const view = <Card title="Home screen"><Text>Welcome home</Text><Text>{person.name}</Text><Input placeholder="Type here"/><Text>{ok ? "First" : "Second"}</Text></Card>;', "example.tsx", found);
for (const label of ["Home screen","Welcome home","Type here","First","Second"]) assert(found.has(label), label);
assert(!found.has("person.name"));
console.log("Static interface copy extraction passed.");
