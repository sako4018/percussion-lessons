// Работа с уроците: как се чете един такт от lessons.json.
//
// В lessons.json всеки такт е ред текст, например: "q:hh+bd 8:hh 8:hh+sd q:r q:sd:R"
// Всяка "дума" е една нота във вида  дължина:удари:надпис:сила
//   дължина — w цяла, h половина, q четвъртина, 8 осмина, 16 шестнайсетина
//             d накрая = с точка (qd), t отпред = триола (t8), s отпред = секстола (s16)
//   удари   — от "voices" на инструмента; + значи едновременно; r = пауза
//   надпис  — по желание, показва се под нотата (например R или L за ръка)
//   сила    — по желание: ">" акцент (силно), "g" тихо; пример "8:sd:R:>" или "q:bd+hh::g"
//             тук са и краищата на „вилката“: "c" начало на кресчендо, "d" на декресчендо,
//             "e" край; пример "8:sd:R:c" ... "8:sd:L:e"

// Размерът на урока за даден пример (например "4/4").
// Някои уроци имат различен размер за всеки пример.
function timeSignatureOf(lesson, example) {
  if (lesson.timeSignatures && lesson.timeSignatures[example]) {
    return lesson.timeSignatures[example];
  }
  return lesson.timeSignature;
}

// Смята какво е размерът: колко четвъртини има един такт
function getMeter(lesson, example) {
  const ts = timeSignatureOf(lesson, example);
  const parts = ts.split("/");
  const num = Number(parts[0]);
  const den = Number(parts[1]);
  return {
    ts: ts,
    num: num,                  // горното число (колко времена)
    den: den,                  // долното число (каква нота е едно време)
    beats: (num * 4) / den,    // колко четвъртини е един такт
    step: 4 / den,             // колко четвъртини е едно време
  };
}

// Колко може да се различава сумата от очакваното заради закръгляне на дробни числа
const BEAT_TOLERANCE = 0.000001;

const TRIPLET_PREFIX = "t";
const SEXTUPLET_PREFIX = "s";
const DOT_SUFFIX = "d";
const REST_VOICE = "r";
const ACCENT_MARK = ">";
const QUIET_MARK = "g";

// Всичко за силата в думата: четвъртата част, например ">c"
function wordFlags(word) {
  return word.split(":")[3] || "";
}

// Силата на удара в думата: ">", "g" или "" (обикновен)
function wordMark(word) {
  return wordFlags(word).replace(/[cde]/g, "");
}

// Краищата на вилка в думата: "c", "d", "e" или ""
function wordHairpin(word) {
  return wordFlags(word).replace(/[^cde]/g, "");
}

// Същата дума с тази сила ("" я маха). Паузите нямат сила.
function withMark(word, mark) {
  const parts = word.split(":").slice(0, 3);
  if (mark && parts[1] !== REST_VOICE) return parts[0] + ":" + parts[1] + ":" + (parts[2] || "") + ":" + mark;
  if (parts[2] === "") parts.pop(); // без празно място накрая
  return parts.join(":");
}

// Слага силата; ако вече я има, я маха. Краят на вилка остава.
function toggledMark(word, mark) {
  return withMark(word, (wordMark(word) === mark ? "" : mark) + wordHairpin(word));
}

/* ---------- Кресчендо и декресчендо ---------- */

const HAIRPIN_SOFT = 0.25; // силата в тесния край на вилката
const HAIRPIN_LOUD = 2;    // и в широкия

// Всички вилки в тактовете (думи): { type, start: n, end: n }, където n е поредният номер на нотата.
// Начало без край (или край без начало) не се брои.
function findHairpins(bars) {
  const words = [].concat(...bars);
  const found = [];
  let open = null;
  for (let n = 0; n < words.length; n++) {
    const flags = wordHairpin(words[n]);
    if (flags.includes("e") && open) {
      found.push({ type: open.type, start: open.start, end: n });
      open = null;
    }
    if (flags.includes("c")) open = { type: "c", start: n };
    if (flags.includes("d")) open = { type: "d", start: n };
  }
  return found;
}

// Поредният номер на нота от такт bar
function noteNumber(bars, bar, note) {
  let n = note;
  for (let i = 0; i < bar; i++) n += bars[i].length;
  return n;
}

// Маха или добавя знак за край на вилка на нота с пореден номер n
function setHairpinFlag(bars, n, flag) {
  for (const words of bars) {
    if (n < words.length) {
      words[n] = withMark(words[n], wordMark(words[n]) + flag);
      return;
    }
    n -= words.length;
  }
}

// Слага вилка от нота start до нота end (поредни номера). false, ако застъпва друга.
function addHairpin(bars, start, end, type) {
  if (end <= start) return false;
  for (const hairpin of findHairpins(bars)) {
    if (start <= hairpin.end && end >= hairpin.start) return false;
  }
  setHairpinFlag(bars, start, type);
  setHairpinFlag(bars, end, "e");
  return true;
}

// Маха вилката, в която е нотата с номер n. false, ако няма такава.
function removeHairpin(bars, n) {
  for (const hairpin of findHairpins(bars)) {
    if (n >= hairpin.start && n <= hairpin.end) {
      setHairpinFlag(bars, hairpin.start, "");
      setHairpinFlag(bars, hairpin.end, "");
      return true;
    }
  }
  return false;
}

// За вече разчетени тактове: на всяка нота под вилка слага колко силно да е (ramp)
// и колко да е отворена вилката в началото и в края ѝ (hairpin, от 0 до 1)
function applyHairpins(bars) {
  const notes = [].concat(...bars);
  const places = []; // кога започва всяка нота, в четвъртини
  let time = 0;
  for (const note of notes) {
    places.push(time);
    time += note.beats;
    note.ramp = 1;
    note.hairpin = null;
  }
  let open = null;
  for (let n = 0; n < notes.length; n++) {
    const flags = notes[n].flags;
    if (flags.includes("e") && open) {
      const from = places[open.start];
      const toStart = places[n] - from;             // до началото на последната нота
      const whole = places[n] + notes[n].beats - from;
      for (let i = open.start; i <= n; i++) {
        const soft = open.type === "c" ? HAIRPIN_SOFT : HAIRPIN_LOUD;
        const loud = open.type === "c" ? HAIRPIN_LOUD : HAIRPIN_SOFT;
        const at = places[i] - from;
        notes[i].ramp = soft + (loud - soft) * at / toStart;
        const a = at / whole;
        const b = (at + notes[i].beats) / whole;
        notes[i].hairpin = open.type === "c" ? { from: a, to: b } : { from: 1 - a, to: 1 - b };
      }
      open = null;
    }
    if (flags.includes("c")) open = { type: "c", start: n };
    if (flags.includes("d")) open = { type: "d", start: n };
  }
}

// Отделя t/s отпред: "t8" -> { tuplet: "t", durationText: "8" }
function splitTupletPrefix(durationText) {
  const first = durationText[0];
  if (first === TRIPLET_PREFIX || first === SEXTUPLET_PREFIX) {
    return { tuplet: first, durationText: durationText.slice(1) };
  }
  return { tuplet: null, durationText: durationText };
}

// Отделя точката накрая: "qd" -> { dotted: true, durationText: "q" }
function splitDot(durationText) {
  if (durationText.endsWith(DOT_SUFFIX)) {
    return { dotted: true, durationText: durationText.slice(0, -1) };
  }
  return { dotted: false, durationText: durationText };
}

// Намира ударите на нотата; пауза няма удари
function voicesOf(voicesText, instrument, noteText) {
  const voices = [];
  if (voicesText === REST_VOICE) return voices;

  for (const id of voicesText.split("+")) {
    if (!instrument.voices[id]) {
      throw new Error('Непознат удар "' + id + '" в "' + noteText + '"');
    }
    voices.push(instrument.voices[id]);
  }
  return voices;
}

// Надписът е или зададен изрично, или събран от ударите
function labelOf(explicitLabel, voices) {
  if (explicitLabel !== undefined) return explicitLabel;

  let label = "";
  for (const voice of voices) {
    if (voice.label) label += voice.label;
  }
  return label;
}

// Колко четвъртини трае нотата
function beatsOf(duration, dotted, tuplet) {
  let beats = DURATIONS[duration];
  if (dotted) beats = beats * 1.5;
  if (tuplet) beats = beats * 2 / 3;
  return beats;
}

// Превръща една дума като "8:hh+bd:R" в обект с всичко за нотата
function parseNote(text, instrument) {
  const parts = text.split(":");
  const originalDuration = parts[0];
  const voicesText = parts[1] || "";
  const flags = wordFlags(text);
  const mark = wordMark(text);
  // "q:dum::>" — празният надпис пред силата не маха буквата на удара
  const explicitLabel = flags && parts[2] === "" ? undefined : parts[2];

  const withoutTuplet = splitTupletPrefix(originalDuration);
  const withoutDot = splitDot(withoutTuplet.durationText);
  const duration = withoutDot.durationText;
  const tuplet = withoutTuplet.tuplet;
  const dotted = withoutDot.dotted;

  if (!(duration in DURATIONS)) {
    throw new Error('Непозната дължина "' + originalDuration + '" в "' + text + '"');
  }

  const voices = voicesOf(voicesText, instrument, text);
  if (mark !== "" && mark !== ACCENT_MARK && mark !== QUIET_MARK) {
    throw new Error('Непозната сила "' + mark + '" в "' + text + '"');
  }

  return {
    dur: duration,
    dotted: dotted,
    tuplet: tuplet,
    rest: voicesText === REST_VOICE,
    voices: voices,
    label: labelOf(explicitLabel, voices),
    mark: voicesText === REST_VOICE ? "" : mark,
    flags: flags,
    beats: beatsOf(duration, dotted, tuplet),
  };
}

// Разбира един такт (ред текст) на ноти
function parseBar(barText, instrument) {
  const notes = [];
  for (const noteText of barText.trim().split(/\s+/)) {
    notes.push(parseNote(noteText, instrument));
  }
  return notes;
}

function totalBeats(notes) {
  let sum = 0;
  for (const note of notes) sum += note.beats;
  return sum;
}

// Само предупреждава (не спира), за да се вижда грешка в урока
function checkBarLength(notes, expectedBeats, lesson, exampleIdx, barIdx) {
  const sum = totalBeats(notes);
  if (Math.abs(sum - expectedBeats) <= BEAT_TOLERANCE) return;

  console.warn("„" + lesson.title + "“, пример " + (exampleIdx + 1) + ", такт " + (barIdx + 1) +
    ": " + sum + " четвъртини вместо " + expectedBeats);
}

// Подготвя нотите на урока (само първия път, после ги помни в lesson.parsedExamples).
// Проверява и дали всеки такт има правилната дължина.
function prepareLesson(instrument, lesson) {
  if (lesson.parsedExamples) return;

  const examples = lesson.examples || [lesson.measures];
  lesson.parsedExamples = [];

  for (let exampleIdx = 0; exampleIdx < examples.length; exampleIdx++) {
    const expectedBeats = getMeter(lesson, exampleIdx).beats;
    const bars = [];
    for (let barIdx = 0; barIdx < examples[exampleIdx].length; barIdx++) {
      const notes = parseBar(examples[exampleIdx][barIdx], instrument);
      checkBarLength(notes, expectedBeats, lesson, exampleIdx, barIdx);
      bars.push(notes);
    }
    applyHairpins(bars);
    lesson.parsedExamples.push(bars);
  }
}

// Тактовете на избрания пример
function getBars() {
  return getLesson().parsedExamples[state.example];
}

// Размерът за показване, напр. "7/8 (2+2+3)"
function sizeLabel(lesson) {
  let text = timeSignatureOf(lesson, state.example);
  if (lesson.parts) text += " (" + lesson.parts.join("+") + ")";
  return text;
}

const STRONGEST_CLICK = 2; // началото на такта
const PART_START_CLICK = 1;
const PLAIN_CLICK = 0;

// Кликове за равноделен размер: само първото време е силно
function regularClicks(meter) {
  const clicks = [];
  for (let beat = 0; beat < meter.num; beat++) {
    clicks.push({
      at: beat * meter.step,
      level: beat === 0 ? STRONGEST_CLICK : PLAIN_CLICK,
      label: String(beat + 1),
    });
  }
  return clicks;
}

// Кликове за един дял, който започва на времето firstBeat
function partClicks(partIdx, partLength, firstBeat, meter) {
  const clicks = [];
  for (let beatInPart = 0; beatInPart < partLength; beatInPart++) {
    const beat = firstBeat + beatInPart;
    let level = PLAIN_CLICK;
    if (beat === 0) level = STRONGEST_CLICK;
    else if (beatInPart === 0) level = PART_START_CLICK;

    clicks.push({
      at: beat * meter.step,
      level: level,
      label: beatInPart === 0 ? String(partIdx + 1) : null, // броим само началото на всеки дял
    });
  }
  return clicks;
}

// Кликовете на метронома в един такт.
// При неравноделен размер (parts) има по-силен клик в началото на всеки дял.
function getClicks(lesson) {
  const meter = getMeter(lesson, state.example);
  if (!lesson.parts) return regularClicks(meter);

  let clicks = [];
  let firstBeat = 0;
  for (let partIdx = 0; partIdx < lesson.parts.length; partIdx++) {
    const partLength = lesson.parts[partIdx];
    clicks = clicks.concat(partClicks(partIdx, partLength, firstBeat, meter));
    firstBeat += partLength;
  }
  return clicks;
}

// за тестовете с node
if (typeof module !== "undefined") module.exports = { parseNote, wordMark, wordHairpin, withMark, toggledMark, findHairpins, addHairpin, removeHairpin, applyHairpins };
