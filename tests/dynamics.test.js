// Пуска се с: node --test
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

global.DURATIONS = { w: 4, h: 2, q: 1, "8": 0.5, "16": 0.25 };
const lessons = require("../app/js/lessons.js");

const instrument = { voices: { sd: { sound: "snare" }, dum: { sound: "dum", label: "D" } } };

test("the fourth part is the strength, old words stay the same", () => {
  assert.strictEqual(lessons.parseNote("8:sd:R", instrument).mark, "");
  const accent = lessons.parseNote("8:sd:R:>", instrument);
  assert.strictEqual(accent.mark, ">");
  assert.strictEqual(accent.label, "R");
  assert.strictEqual(accent.beats, 0.5);
  assert.strictEqual(lessons.parseNote("q:dum::g", instrument).label, "D");
  assert.strictEqual(lessons.parseNote("q:dum:", instrument).label, "");
  assert.throws(() => lessons.parseNote("q:sd:R:x", instrument));
});

test("adds, replaces and removes the mark in a word", () => {
  assert.strictEqual(lessons.withMark("q:sd:R", ">"), "q:sd:R:>");
  assert.strictEqual(lessons.withMark("q:bd+hh", "g"), "q:bd+hh::g");
  assert.strictEqual(lessons.withMark("q:sd:R:>", "g"), "q:sd:R:g");
  assert.strictEqual(lessons.toggledMark("q:sd:R:>", ">"), "q:sd:R");
  assert.strictEqual(lessons.toggledMark("q:bd+hh::g", "g"), "q:bd+hh");
  assert.strictEqual(lessons.withMark("q:r", ">"), "q:r");
  assert.strictEqual(lessons.withMark("q:sd:L", undefined), "q:sd:L");
});

test("every drum sound is louder with an accent and softer when quiet", () => {
  const context = { Math: Math, Set: Set, state: {} };
  vm.createContext(context);
  const code = ["lessons.js", "sound.js", "player.js"]
    .map(name => fs.readFileSync(path.join(__dirname, "../app/js", name), "utf8")
      .replace(/^if \(typeof module.*$/m, ""))
    .join("\n");
  // вместо истински звук само записваме силата
  vm.runInContext(code + `
    let levels = [];
    tone = (time, type, from, to, peak) => levels.push(peak);
    noise = (time, type, frequency, peak) => levels.push(peak);
    playSnare = (time, loudness) => levels.push(loudness);
    this.levelsOf = (sound, mark) => {
      levels = [];
      playNote({ voices: [{ sound: sound }], mark: mark }, 0, 0.84);
      return levels;
    };
    this.names = Object.keys(SOUNDS);
  `, context);
  for (const name of context.names) {
    const normal = context.levelsOf(name, "");
    context.levelsOf(name, ">").forEach((level, i) => assert.ok(level > normal[i] * 1.5, name));
    context.levelsOf(name, "g").forEach((level, i) => assert.ok(level < normal[i] * 0.5, name));
  }
});

test("crescendo across two bars gets louder note by note", () => {
  const bars = [["q:sd:R", "q:sd:L:>"], ["q:sd:R", "q:sd:L"]];
  assert.ok(lessons.addHairpin(bars, 0, 3, "c"));
  assert.strictEqual(bars[0][0], "q:sd:R:c");
  assert.strictEqual(bars[1][1], "q:sd:L:e");
  assert.strictEqual(lessons.addHairpin(bars, 1, 2, "d"), false); // застъпва
  const parsed = bars.map(words => words.map(word => lessons.parseNote(word, instrument)));
  lessons.applyHairpins(parsed);
  const ramps = [].concat(...parsed).map(note => note.ramp);
  assert.ok(ramps[0] < ramps[1] && ramps[1] < ramps[2] && ramps[2] < ramps[3], ramps.join());
  assert.strictEqual(lessons.toggledMark(bars[0][0], ">"), "q:sd:R:>c");
  assert.ok(lessons.removeHairpin(bars, 2));
  assert.deepStrictEqual(bars, [["q:sd:R", "q:sd:L:>"], ["q:sd:R", "q:sd:L"]]);
});
