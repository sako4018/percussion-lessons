// Въвеждане на ноти като в Sibelius: избираш дължина, после слагаш нотата.
// Курсорът върви напред; върху избрана нота новата я презаписва.

// Цифрите са същите като в Sibelius: стойността е номерът на фигурата в EDITOR_PIECES
const DIGIT_PIECES = { "2": 4, "3": 3, "4": 2, "5": 1, "6": 0 };
// Клавиш „точка“: четвъртина <-> четвъртина с точка, осмина <-> осмина с точка
const DOTTED_PIECES = { 2: 5, 5: 2, 3: 6, 6: 3 };
// ⌘3 прави триола с дължината на избраната нота; ⌘6 — секстола
const TRIPLET_PIECES = { 2: 7, 3: 8, 1: 9 };
const SEXTUPLET_PIECE = 10;
// Буквите на барабаните (по мястото на клавиша, за да работят и на кирилица)
const DRUM_KEYS = { KeyS: "sd", KeyK: "bd", KeyH: "hh", KeyT: "tm", KeyC: "cy" };

/* ---------- Сметки (без екран) ---------- */

const WORD_BEATS = { w: 4, h: 2, q: 1, "8": 0.5, "16": 0.25 };
const REST_SIZES = [["w", 4], ["h", 2], ["q", 1], ["8", 0.5], ["16", 0.25]];
const SMALL = 0.000001;

// Колко четвъртини трае една дума като "t8:sd:R"
function wordBeats(word) {
  let duration = word.split(":")[0];
  let factor = 1;
  if (duration[0] === "t" || duration[0] === "s") {
    factor = 2 / 3;
    duration = duration.slice(1);
  }
  if (duration.endsWith("d")) {
    factor = factor * 1.5;
    duration = duration.slice(0, -1);
  }
  return WORD_BEATS[duration] * factor;
}

function sumBeats(words) {
  let sum = 0;
  for (const word of words) sum += wordBeats(word);
  return sum;
}

// Триолата и секстолата са едно цяло: [начало, брой] на групата, в която е нотата
function groupAt(words, index) {
  const first = words[index][0];
  if (first !== "t" && first !== "s") return [index, 1];
  const size = first === "s" ? 6 : 3;
  const duration = words[index].split(":")[0];
  let start = index;
  while (start > 0 && words[start - 1].split(":")[0] === duration) start--;
  return [start + Math.floor((index - start) / size) * size, size];
}

// Паузи, които запълват length четвъртини, започвайки от position (null, ако не става)
function restsFor(length, position) {
  const rests = [];
  while (length > SMALL) {
    let found = null;
    for (const [name, size] of REST_SIZES) {
      const place = position / size;
      if (size <= length + SMALL && Math.abs(place - Math.round(place)) < SMALL) {
        found = [name, size];
        break;
      }
    }
    if (!found && length >= 0.25 - SMALL) found = ["16", 0.25];
    if (!found) return null;
    rests.push(found[0] + ":r");
    length -= found[1];
    position += found[1];
  }
  return rests;
}

// Слага нотите added в такта. index = -1: накрая; иначе презаписва от тази нота.
// Връща {words, cursor} или null, ако не се събират.
function enterNotes(words, index, added, barBeats) {
  const need = sumBeats(added);
  let result;
  let cursor = -1;
  if (index === -1) {
    result = words.concat(added);
  } else {
    const start = groupAt(words, index)[0];
    let end = start;
    let taken = 0;
    while (end < words.length && taken < need - SMALL) {
      const size = groupAt(words, end)[1];
      taken += sumBeats(words.slice(end, end + size));
      end += size;
    }
    const before = words.slice(0, start);
    let rests = [];
    if (taken > need + SMALL) rests = restsFor(taken - need, sumBeats(before) + need);
    if (rests === null) return null;
    result = before.concat(added, rests, words.slice(end));
    if (start + added.length < result.length) cursor = start + added.length;
  }
  if (sumBeats(result) > barBeats + SMALL) return null;
  return { words: result, cursor: cursor };
}

/* ---------- Връщане назад (⌘Z) ---------- */

function snapshot() {
  return JSON.stringify([draft.examples, draft.example, draft.bar, draft.note]);
}

// Вика се преди всяка промяна на нотите
function remember() {
  draft.undo.push(snapshot());
  draft.redo = [];
}

function restore(from, to) {
  if (from.length === 0) return;
  to.push(snapshot());
  [draft.examples, draft.example, draft.bar, draft.note] = JSON.parse(from.pop());
  draft.error = "";
  renderEditor();
}

/* ---------- Въвеждане ---------- */

// Слага избраната фигура (удар или пауза) на мястото на курсора.
// mark е силата на новите удари (ползва се от R).
function enterPiece(rest, mark) {
  const piece = EDITOR_PIECES[draft.piece];
  const bars = draft.examples[draft.example];
  let bar = draft.bar;
  let index = draft.note;
  // курсорът е в края на пълен такт — минаваме на следващия
  if (index === -1 && sumBeats(bars[bar]) >= draftBeats() - SMALL) {
    bar++;
    // в песен нов такт не се прави
    if (draft.songId !== null && bar >= bars.length) {
      draft.error = "Това е последният такт на песента.";
      renderEditor();
      return;
    }
    index = bar < bars.length && bars[bar].length > 0 ? 0 : -1;
  }
  const words = bars[bar] || [];
  const before = index === -1 ? words : words.slice(0, index);
  const added = [];
  for (const duration of piece.durations) {
    if (rest) added.push(duration + ":" + REST_VOICE);
    else added.push(withMark(hitWord(duration, draft.voices, before.concat(added)), mark));
  }
  const result = enterNotes(words, index, added, draftBeats());
  if (result === null) {
    draft.error = "„" + piece.name + "“ не се събира тук.";
  } else {
    remember();
    bars[bar] = result.words;
    draft.bar = bar;
    draft.note = result.cursor;
    draft.error = "";
  }
  renderEditor();
}

// Коя нота се променя от стрелки и R: избраната или последната преди курсора
function currentNote() {
  if (draft.note !== -1) return draft.note;
  return editorBar().length - 1;
}

// R: повтаря нотата (както в Sibelius)
function repeatNote() {
  const index = currentNote();
  if (index < 0) return;
  const word = editorBar()[index];
  const parts = word.split(":");
  for (let i = 0; i < EDITOR_PIECES.length; i++) {
    if (EDITOR_PIECES[i].durations[0] === parts[0]) draft.piece = i;
  }
  if (parts[1] !== REST_VOICE) draft.voices = parts[1].split("+");
  if (draft.note !== -1) {
    const next = draft.note + groupAt(editorBar(), draft.note)[1];
    draft.note = next < editorBar().length ? next : -1;
  }
  enterPiece(parts[1] === REST_VOICE, wordMark(word)); // краят на вилка не се повтаря
}

// Стрелките ← → местят курсора, и между тактовете
function moveCursor(step) {
  const bars = draft.examples[draft.example];
  const length = editorBar().length;
  let index = draft.note === -1 ? length : draft.note;
  index += step;
  if (index < 0) {
    if (draft.bar === 0) return;
    draft.bar--;
    index = editorBar().length - 1;
  } else if (index > length) {
    index = length;
  }
  if (index === length && step > 0 && draft.bar < bars.length - 1) {
    draft.bar++;
    index = 0;
  }
  draft.note = index >= editorBar().length ? -1 : index;
  draft.error = "";
  renderEditor();
}

// Backspace: удар става пауза; пауза (или курсорът в края) се трие
function backspaceNote() {
  if (draft.note !== -1 && editorBar()[draft.note].split(":")[1] !== REST_VOICE) toggleRest();
  else deleteNote();
}

function choosePiece(index) {
  draft.piece = index;
  draft.error = "";
  renderEditor();
}

// Буква на барабан: слага удар с него. Със Shift го добавя към последната нота (два заедно).
function drumKey(id, together) {
  if (!getInstrument().voices[id]) return;
  if (together) {
    const index = currentNote();
    if (index < 0) return;
    const parts = editorBar()[index].split(":");
    const voices = parts[1] === REST_VOICE ? [] : parts[1].split("+");
    if (voices.includes(id)) return;
    remember();
    const all = Object.keys(getInstrument().voices).filter(v => voices.includes(v) || v === id);
    editorBar()[index] = withMark(hitWord(parts[0], all, editorBar().slice(0, index)), parts[3]);
    renderEditor();
    return;
  }
  draft.voices = [id];
  enterPiece(false);
}

/* ---------- Клавиатурата ---------- */

function handleEditorKey(event) {
  if (state.view !== "editor" || isDialogOpen()) return;
  if (event.target.matches && event.target.matches("input, select")) return;

  const command = event.metaKey || event.ctrlKey;
  const digit = event.code.replace("Digit", "").replace("Numpad", "");
  let used = true;
  if (command && event.code === "KeyZ") {
    if (event.shiftKey) restore(draft.redo, draft.undo);
    else restore(draft.undo, draft.redo);
  } else if (command && digit === "3") {
    if (TRIPLET_PIECES[draft.piece] !== undefined) choosePiece(TRIPLET_PIECES[draft.piece]);
  } else if (command && digit === "6") {
    choosePiece(SEXTUPLET_PIECE);
  } else if (command || event.altKey) {
    used = false;
  } else if (DIGIT_PIECES[digit] !== undefined) {
    choosePiece(DIGIT_PIECES[digit]);
  } else if (digit === "0") {
    enterPiece(true);
  } else if (event.code === "Period" || event.code === "NumpadDecimal") {
    if (DOTTED_PIECES[draft.piece] !== undefined) choosePiece(DOTTED_PIECES[draft.piece]);
  } else if (event.code === "Enter" || event.code === "NumpadEnter") {
    enterPiece(false);
  } else if (DRUM_KEYS[event.code]) {
    drumKey(DRUM_KEYS[event.code], event.shiftKey);
  } else if (event.code === "KeyA") {
    changeMark(ACCENT_MARK);
  } else if (event.code === "KeyG") {
    changeMark(QUIET_MARK);
  } else if (event.code === "KeyQ") {
    changeHairpin("c");
  } else if (event.code === "KeyW") {
    changeHairpin("d");
  } else if (event.code === "KeyR") {
    repeatNote();
  } else if (event.code === "ArrowLeft") {
    moveCursor(-1);
  } else if (event.code === "ArrowRight") {
    moveCursor(1);
  } else if (event.code === "ArrowUp" || event.code === "ArrowDown") {
    const index = currentNote();
    if (index >= 0) changeHand(index);
  } else if (event.code === "Backspace" || event.code === "Delete") {
    backspaceNote();
  } else if (event.code === "Escape") {
    draft.note = -1;
    renderEditor();
  } else if (event.code === "Space") {
    togglePreview();
  } else {
    used = false;
  }
  if (used) event.preventDefault();
}

if (typeof document !== "undefined") document.addEventListener("keydown", handleEditorKey);
// за тестовете с node
if (typeof module !== "undefined") module.exports = { wordBeats, sumBeats, groupAt, restsFor, enterNotes };
