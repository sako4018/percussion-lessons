// Пуска се с: node --test tests/
const test = require("node:test");
const assert = require("node:assert");
const keys = require("../app/js/editor-keys.js");

const q = "q:sd:R";

test("note lengths", () => {
  assert.strictEqual(keys.wordBeats("qd:sd"), 1.5);
  assert.ok(Math.abs(keys.sumBeats(["t8:r", "t8:r", "t8:r"]) - 1) < 1e-9);
});

test("appends at the end and refuses what does not fit", () => {
  assert.deepStrictEqual(keys.enterNotes([q], -1, [q], 4), { words: [q, q], cursor: -1 });
  assert.strictEqual(keys.enterNotes([q, q, q], -1, ["h:sd"], 4), null);
});

test("overwrites the selected note and fills the rest with pauses", () => {
  assert.deepStrictEqual(keys.enterNotes([q, q], 0, ["16:sd"], 4),
    { words: ["16:sd", "16:r", "8:r", q], cursor: 1 });
});

test("a longer note swallows the following ones", () => {
  assert.deepStrictEqual(keys.enterNotes([q, q, q, q], 1, ["h:sd"], 4),
    { words: [q, "h:sd", q], cursor: 2 });
});

test("a triplet is replaced as a whole", () => {
  const words = ["t8:sd", "t8:sd", "t8:sd", q];
  assert.deepStrictEqual(keys.groupAt(words, 2), [0, 3]);
  assert.deepStrictEqual(keys.enterNotes(words, 1, [q], 4), { words: [q, q], cursor: 1 });
});

test("refuses when the leftover cannot be written", () => {
  assert.strictEqual(keys.enterNotes([q], 0, ["t8:sd"], 4), null);
});
