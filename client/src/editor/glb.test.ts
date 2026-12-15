// Test of the .glb reader: npx tsx src/editor/glb.test.ts
import assert from "node:assert/strict";
import { readAnimations } from "./glb";

/** A .glb file holding `json` (an object, or the text itself). */
function glb(json: unknown, magic = "glTF"): ArrayBuffer {
  const body = new TextEncoder().encode(typeof json === "string" ? json : JSON.stringify(json));
  const out = new Uint8Array(20 + body.length);
  const view = new DataView(out.buffer);
  out.set(new TextEncoder().encode(magic));
  view.setUint32(4, 2, true);
  view.setUint32(8, out.length, true);
  view.setUint32(12, body.length, true);
  view.setUint32(16, 0x4e4f534a, true); // "JSON"
  out.set(body, 20);
  return out.buffer;
}

// Names in file order (other languages too); the length is that of the longest track.
assert.deepEqual(
  readAnimations(glb({
    accessors: [{ max: [1.5] }, { max: [0.5] }, { max: [2] }],
    animations: [{ name: "Wave", samplers: [{ input: 1 }, { input: 0 }] }, { name: "ריצה", samplers: [{ input: 2 }] }],
  })),
  [{ name: "Wave", seconds: 1.5 }, { name: "ריצה", seconds: 2 }],
);

// Unnamed ones get the name three.js gives them, or the game couldn't find them by name.
assert.deepEqual(
  readAnimations(glb({ animations: [{ name: "Idle" }, {}, { name: "" }] })).map((a) => a.name),
  ["Idle", "animation_1", "animation_2"],
);

// The game plays the first animation of a name, so a repeated name is listed once.
assert.deepEqual(
  readAnimations(glb({ accessors: [{ max: [1] }, { max: [9] }], animations: [{ name: "Run", samplers: [{ input: 0 }] }, { name: "Run", samplers: [{ input: 1 }] }] })),
  [{ name: "Run", seconds: 1 }],
);

// Missing lengths count as 0; a model may have no animations at all.
assert.deepEqual(readAnimations(glb({ animations: [{ name: "Pose", samplers: [{ input: 7 }] }] })), [{ name: "Pose", seconds: 0 }]);
assert.deepEqual(readAnimations(glb({ asset: { version: "2.0" } })), []);

// Files that can't be read throw (the editor then says so).
assert.throws(() => readAnimations(new ArrayBuffer(0)));
assert.throws(() => readAnimations(glb({}, "PNG!")), /Not a \.glb/);
assert.throws(() => readAnimations(glb("{ not json")));
assert.throws(() => readAnimations(glb({ animations: [] }).slice(0, 24)), "cut off in the middle");

console.log("glb reader: all assertions passed");
