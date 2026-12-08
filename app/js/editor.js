// Редакторът: прави и поправя мои уроци, без да се пише код.
// Урокът се пази в същия вид като в lessons.json (всеки такт е ред текст).

const EDITOR_MAX_EXAMPLES = 4;
const EDITOR_MIN_TEMPO = 30;
const EDITOR_MAX_TEMPO = 160;
const EDITOR_PREVIEW_DELAY = 0.15;
const EDITOR_TILES_PER_PAGE = 32; // в дълъг урок рисуваме само толкова тактове наведнъж
// размерът на един такт от нотния лист и колко близо трябва да е кликът до нотата
const SCORE_BAR_WIDTH = 460;
const SCORE_BAR_HEIGHT = 150;
const SCORE_BAR_TOP = 25;
const SCORE_CLICK_DISTANCE = 25;

// Размерите, от които може да се избира. parts са дяловете на неравноделните (в осмини).
const EDITOR_METERS = [
  { name: "2/4", ts: "2/4" },
  { name: "3/4", ts: "3/4" },
  { name: "4/4", ts: "4/4" },
  { name: "5/8 (2+3)", ts: "5/8", parts: [2, 3] },
  { name: "5/8 (3+2)", ts: "5/8", parts: [3, 2] },
  { name: "6/8 (3+3)", ts: "6/8", parts: [3, 3] },
  { name: "7/8 (2+2+3)", ts: "7/8", parts: [2, 2, 3] },
  { name: "7/8 (3+2+2)", ts: "7/8", parts: [3, 2, 2] },
  { name: "8/8 (3+2+3)", ts: "8/8", parts: [3, 2, 3] },
  { name: "9/8 (2+2+2+3)", ts: "9/8", parts: [2, 2, 2, 3] },
  { name: "9/8 (3+3+3)", ts: "9/8", parts: [3, 3, 3] },
  { name: "11/8 (2+2+3+2+2)", ts: "11/8", parts: [2, 2, 3, 2, 2] },
  { name: "12/8 (3+3+3+3)", ts: "12/8", parts: [3, 3, 3, 3] },
];

// Бутоните за добавяне. Триолата и секстолата се добавят цели.
const EDITOR_PIECES = [
  { name: "Цяла", durations: ["w"] },
  { name: "Половина", durations: ["h"] },
  { name: "Четвъртина", durations: ["q"] },
  { name: "Осмина", durations: ["8"] },
  { name: "Шестнайсетина", durations: ["16"] },
  { name: "Четвъртина с точка", durations: ["qd"] },
  { name: "Осмина с точка", durations: ["8d"] },
  { name: "Триола осмини", durations: ["t8", "t8", "t8"] },
  { name: "Триола 16-ни", durations: ["t16", "t16", "t16"] },
  { name: "Триола четвъртини", durations: ["tq", "tq", "tq"] },
  { name: "Секстола", durations: ["s16", "s16", "s16", "s16", "s16", "s16"] },
];

// Урокът, който се редактира в момента
let draft = null;

// Редакторът работи само в програмата на Mac (там Python пази уроците)
function canEditLessons() {
  return Boolean(state.api.save_lesson);
}

/* ---------- Отваряне ---------- */

// lesson е мой урок за редактиране или null за нов
function openEditor(lesson) {
  draft = {
    id: null,
    songId: null,     // поправят се нотите на запазена песен (тактовете са точно толкова)
    title: "",
    meter: 2, // 4/4
    tempo: 60,
    examples: [[[]]], // примери -> тактове -> ноти (всяка нота е дума като "q:sd:R")
    example: 0,
    bar: 0,
    note: -1,         // коя нота е избрана (-1 = никоя)
    piece: 2,         // избраната дължина (номер в EDITOR_PIECES) — четвъртина
    undo: [],         // за ⌘Z
    redo: [],
    hairpin: null,    // започната вилка, чакаща последната си нота
    voices: [snareVoice()], // барабаните за следващите ноти
    error: "",
  };
  if (lesson) fillDraft(lesson);
  state.example = 0;
  go("editor");
}

function fillDraft(lesson) {
  draft.id = lesson.customId;
  draft.title = lesson.title;
  draft.tempo = lesson.tempo;
  for (let i = 0; i < EDITOR_METERS.length; i++) {
    const meter = EDITOR_METERS[i];
    if (meter.ts === lesson.timeSignature && String(meter.parts) === String(lesson.parts)) draft.meter = i;
  }
  draft.examples = [];
  for (const bars of lesson.examples) {
    draft.examples.push(bars.map(bar => bar.split(" ")));
  }
}

/* ---------- Сметки ---------- */

// Урокът във вида, в който се записва и рисува
function draftLesson() {
  const meter = EDITOR_METERS[draft.meter];
  const examples = draft.examples.map(bars => bars.map(bar => bar.join(" ")));
  const lesson = {
    title: draft.title.trim(),
    learn: [],
    tempo: draft.tempo,
    timeSignature: meter.ts,
    examples: examples,
  };
  if (meter.parts) lesson.parts = meter.parts;
  return lesson;
}

function editorBar() {
  return draft.examples[draft.example][draft.bar];
}

function parseWords(words) {
  const instrument = getInstrument();
  return words.map(word => parseNote(word, instrument));
}

// Всички тактове на примера, разчетени, с вилките — за рисуване и чуване
function parsedDraftBars() {
  const bars = draft.examples[draft.example].map(parseWords);
  applyHairpins(bars);
  return bars;
}

// Колко четвъртини трябва да има един такт
function draftBeats() {
  const meter = EDITOR_METERS[draft.meter];
  return getMeter({ timeSignature: meter.ts }, 0).beats;
}

function isBarFull(words) {
  return Math.abs(totalBeats(parseWords(words)) - draftBeats()) <= BEAT_TOLERANCE;
}

// Следващата ръка: обратната на последния удар в такта
function nextHand(words) {
  for (let i = words.length - 1; i >= 0; i--) {
    const hand = words[i].split(":")[2];
    if (hand === "R") return "L";
    if (hand === "L") return "R";
  }
  return "R";
}

// Малкият барабан е първият удар на инструмента; само той има ръце (R / L)
function snareVoice() {
  return Object.keys(getInstrument().voices)[0];
}

// Дума за удар. words са нотите преди нея (за да се редуват ръцете).
function hitWord(duration, voices, words) {
  const text = voices.join("+");
  if (text === snareVoice()) return duration + ":" + text + ":" + nextHand(words);
  return duration + ":" + text;
}

// Включва или изключва барабан; поне един остава. Редът е като в инструмента.
function toggledVoices(voices, id) {
  const result = Object.keys(getInstrument().voices)
    .filter(voice => voices.includes(voice) !== (voice === id));
  return result.length > 0 ? result : voices;
}

// Какво пише на копчето на нотата
function chipText(word) {
  const parts = word.split(":");
  if (parts[1] === REST_VOICE) return "пауза";
  if (parts[1] === snareVoice()) return parts[2] || "удар";
  return parts[1].split("+").map(id => getInstrument().voices[id].name).join(" + ");
}

/* ---------- Промени ---------- */

// Бутон за барабан: сменя избраната нота или (без избрана) следващите
function toggleVoice(id) {
  if (draft.note === -1) {
    draft.voices = toggledVoices(draft.voices, id);
  } else {
    const words = editorBar();
    const parts = words[draft.note].split(":");
    const old = parts[1] === REST_VOICE ? [] : parts[1].split("+");
    const voices = toggledVoices(old, id);
    if (voices !== old) {
      remember();
      words[draft.note] = withMark(hitWord(parts[0], voices, words.slice(0, draft.note)), parts[3]);
    }
  }
  renderEditor();
}

// R -> L -> без надпис -> R
function changeHand(index) {
  const parts = editorBar()[index].split(":");
  if (parts[1] !== snareVoice()) return;
  const next = parts[2] === "R" ? "L" : parts[2] === "L" ? "" : "R";
  remember();
  editorBar()[index] = withMark(parts[0] + ":" + parts[1] + ":" + next, parts[3]);
  renderEditor();
}

// „Акцент“ и „Тихо“: за избраната нота или последната; второ натискане маха
function changeMark(mark) {
  const index = currentNote();
  if (index < 0 || editorBar()[index].split(":")[1] === REST_VOICE) return;
  remember();
  editorBar()[index] = toggledMark(editorBar()[index], mark);
  renderEditor();
}

// „Кресчендо“ / „Декресчендо“: избираш първата нота и натискаш, после последната и пак.
// Върху нота, която вече е под вилка, я маха.
function changeHairpin(type) {
  const index = currentNote();
  if (index < 0) return;
  const bars = draft.examples[draft.example];
  const number = noteNumber(bars, draft.bar, index);
  const pending = draft.hairpin;
  if (pending && pending.example === draft.example && pending.number !== number) {
    const before = snapshot();
    const start = Math.min(pending.number, number);
    if (addHairpin(bars, start, Math.max(pending.number, number), pending.type)) {
      draft.undo.push(before);
      draft.redo = [];
      draft.error = "";
    } else {
      draft.error = "Тук вече има кресчендо или декресчендо.";
    }
    draft.hairpin = null;
  } else if (findHairpins(bars).some(h => number >= h.start && number <= h.end)) {
    remember();
    removeHairpin(bars, number);
    draft.hairpin = null;
    draft.error = "";
  } else if (editorBar()[index].split(":")[1] !== REST_VOICE) {
    draft.hairpin = { type: type, example: draft.example, number: number };
    draft.error = "Сега кликни последната нота и натисни пак „" +
      (type === "c" ? "Кресчендо" : "Декресчендо") + "“.";
  }
  renderEditor();
}

// Двата бутона за силата; натиснат е този, който нотата има
function markButtonsHtml() {
  const index = currentNote();
  const word = index < 0 ? "" : editorBar()[index];
  const disabled = word === "" || word.split(":")[1] === REST_VOICE ? "disabled" : "";
  const accent = wordMark(word) === ACCENT_MARK ? "active" : "";
  const quiet = wordMark(word) === QUIET_MARK ? "active" : "";
  return `<button class="note-chip ${accent}" data-accent ${disabled}><kbd>A</kbd> Акцент</button>
      <button class="note-chip ${quiet}" data-quiet ${disabled}><kbd>G</kbd> Тихо</button>
      <button class="note-chip" data-hairpin="c" ${word === "" ? "disabled" : ""}><kbd>Q</kbd> Кресчендо &lt;</button>
      <button class="note-chip" data-hairpin="d" ${word === "" ? "disabled" : ""}><kbd>W</kbd> Декресчендо &gt;</button>`;
}

// Удар <-> пауза със същата дължина
function toggleRest() {
  remember();
  const parts = editorBar()[draft.note].split(":");
  const text = draft.voices.join("+");
  const hand = text === snareVoice() ? ":R" : "";
  if (parts[1] === REST_VOICE) editorBar()[draft.note] = parts[0] + ":" + text + hand;
  else editorBar()[draft.note] = parts[0] + ":" + REST_VOICE;
  renderEditor();
}

// Изтрива избраната нота (или последната). Триолата и секстолата се трият цели.
function deleteNote() {
  const words = editorBar();
  if (words.length === 0) return;
  const group = groupAt(words, draft.note === -1 ? words.length - 1 : draft.note);
  remember();
  words.splice(group[0], group[1]);
  draft.note = -1;
  draft.error = "";
  renderEditor();
}

function selectBar(index) {
  draft.bar = index;
  draft.note = -1;
  draft.error = "";
  renderEditor();
}

// copy = true прави копие на текущия такт, иначе празен
function addBar(copy) {
  if (draft.songId !== null) return;
  remember();
  const bars = draft.examples[draft.example];
  const words = copy ? editorBar().slice() : [];
  bars.splice(draft.bar + 1, 0, words);
  selectBar(draft.bar + 1);
}

function deleteBar() {
  if (draft.songId !== null) return;
  remember();
  const bars = draft.examples[draft.example];
  if (bars.length === 1) bars[0] = [];
  else bars.splice(draft.bar, 1);
  selectBar(Math.min(draft.bar, bars.length - 1));
}

function selectExample(index) {
  draft.example = index;
  selectBar(0);
}

function addExample() {
  if (draft.songId !== null) return;
  remember();
  draft.examples.push([[]]);
  selectExample(draft.examples.length - 1);
}

function deleteExample() {
  if (draft.songId !== null) return;
  remember();
  draft.examples.splice(draft.example, 1);
  selectExample(Math.max(0, draft.example - 1));
}

/* ---------- Чуване ---------- */

let previewEnd = 0; // кога свършва чуването

// Интервал: пуска или спира
function togglePreview() {
  if (audio && audio.currentTime < previewEnd) {
    stopAllSounds();
    previewEnd = 0;
  } else {
    previewExample();
  }
}

// Изсвирва целия пример с метроном
function previewExample() {
  startAudio();
  stopAllSounds();
  const lesson = draftLesson();
  const quarter = 60 / draft.tempo;
  let barStart = audio.currentTime + EDITOR_PREVIEW_DELAY;
  for (const notes of parsedDraftBars()) {
    for (const click of getClicks(lesson)) playClick(barStart + click.at * quarter, click.level);
    let position = 0;
    for (const note of notes) {
      playNote(note, barStart + position * quarter, 1);
      position += note.beats;
    }
    barStart += draftBeats() * quarter;
  }
  previewEnd = barStart;
}

/* ---------- Записване ---------- */

// Първият проблем, заради който урокът не може да се запише (или "")
function draftProblem() {
  const isSong = draft.songId !== null;
  if (!isSong && draft.title.trim() === "") return "Напиши заглавие на урока.";
  for (let e = 0; e < draft.examples.length; e++) {
    for (let b = 0; b < draft.examples[e].length; b++) {
      if (isBarFull(draft.examples[e][b])) continue;
      const place = isSong ? "Такт " + (b + 1) : "Пример " + (e + 1) + ", такт " + (b + 1);
      if (totalBeats(parseWords(draft.examples[e][b])) > draftBeats()) {
        return place + " има повече ноти, отколкото побира размерът.";
      }
      return place + " не е пълен.";
    }
  }
  return "";
}

// След промяна: зарежда уроците и отметките наново
async function reloadLessons() {
  await loadData();
  if (state.student && !state.guest) state.stars = await state.api.select_student(state.student);
}

// Маха отметките на урок от паметта (за да не се запишат пак)
function forgetStars(lessonId) {
  for (const lesson of getInstrument().lessons) {
    if (lesson.customId !== lessonId) continue;
    for (let i = 0; i < EDITOR_MAX_EXAMPLES; i++) delete state.stars[starKey(lesson, 0, i)];
  }
}

let saving = false; // за да не се запише два пъти при двоен клик

async function saveDraft() {
  if (saving) return;
  draft.error = draftProblem();
  if (draft.error) {
    renderEditor();
    return;
  }
  if (draft.songId !== null) {
    await saveSongNotes();
    return;
  }
  const lesson = draftLesson();
  for (const old of getInstrument().lessons) {
    if (draft.id !== null && old.customId === draft.id &&
        JSON.stringify(old.examples) !== JSON.stringify(lesson.examples)) {
      forgetStars(draft.id);
    }
  }
  saving = true;
  try {
    const savedId = await state.api.save_lesson(draft.id, lesson);
    await reloadLessons();
    const lessons = getInstrument().lessons;
    for (let i = 0; i < lessons.length; i++) {
      if (lessons[i].customId === savedId) openLesson(i);
    }
  } finally {
    saving = false;
  }
}

async function removeLesson(lessonId) {
  forgetStars(lessonId);
  await state.api.delete_lesson(lessonId);
  await reloadLessons();
  go("instrument");
}

/* ---------- Бутоните „Редактирай“ и „Изтрий“ в самия урок ---------- */

function lessonToolsHtml(lesson) {
  if (lesson.customId === undefined || !canEditLessons()) return "";
  return `<button class="back" data-edit-lesson>Редактирай</button>
      <button class="back" data-delete-lesson>Изтрий</button>`;
}

function connectLessonTools(lesson) {
  const editButton = $("[data-edit-lesson]");
  if (!editButton) return;
  editButton.onclick = () => openEditor(lesson);
  $("[data-delete-lesson]").onclick = () => {
    stop();
    const dialog = createDialog(`
      <div class="dialog">
        <h2>Изтриване</h2>
        <p class="muted">Да изтрия ли урока „${esc(lesson.title)}“?</p>
        <div class="dialog-actions">
          <button class="pill" data-no>Не</button>
          <button class="primary danger" data-yes>Изтрий</button>
        </div>
      </div>`);
    connectDialogButton(dialog, "[data-no]", () => {});
    connectDialogButton(dialog, "[data-yes]", () => removeLesson(lesson.customId));
  };
}

/* ---------- Екранът ---------- */

function editorHtml() {
  let meters = "";
  for (let i = 0; i < EDITOR_METERS.length; i++) {
    const selected = i === draft.meter ? "selected" : "";
    meters += `<option value="${i}" ${selected}>${EDITOR_METERS[i].name}</option>`;
  }

  let examples = "";
  for (let i = 0; i < draft.examples.length; i++) {
    const active = i === draft.example ? "active" : "";
    examples += `<button class="mode-btn ${active}" data-ex="${i}">${i + 1}</button>`;
  }

  const words = editorBar();
  let pieces = "";
  for (let i = 0; i < EDITOR_PIECES.length; i++) {
    let key = "";
    for (const digit in DIGIT_PIECES) {
      if (DIGIT_PIECES[digit] === i) key = `<kbd>${digit}</kbd> `;
    }
    const active = i === draft.piece ? "active" : "";
    pieces += `<button class="note-chip ${active}" data-piece="${i}">${key}${EDITOR_PIECES[i].name}</button>`;
  }

  let tiles = "";
  const bars = draft.examples[draft.example];
  const first = draft.bar - draft.bar % EDITOR_TILES_PER_PAGE;
  const last = Math.min(bars.length, first + EDITOR_TILES_PER_PAGE);
  for (let i = first; i < last; i++) {
    let classes = "tile";
    if (i === draft.bar) classes += " current";
    if (!isBarFull(bars[i])) classes += " incomplete";
    tiles += `<button class="${classes}" data-bar="${i}"><span class="tile-n">${i + 1}</span><div></div></button>`;
  }

  let pages = "";
  if (bars.length > EDITOR_TILES_PER_PAGE) {
    pages = `<div class="editor-row">
      <button class="pill" data-page="${first - EDITOR_TILES_PER_PAGE}" ${first === 0 ? "disabled" : ""}>‹ Назад</button>
      <span class="muted">Тактове ${first + 1}–${last} от ${bars.length}</span>
      <button class="pill" data-page="${last}" ${last === bars.length ? "disabled" : ""}>Напред ›</button>
    </div>`;
  }

  // барабаните се показват само ако инструментът има повече от един
  const selected = draft.note === -1 ? "" : words[draft.note].split(":")[1];
  const voiceIds = Object.keys(getInstrument().voices);
  let drums = "";
  if (voiceIds.length > 1) {
    const on = draft.note === -1 ? draft.voices : selected.split("+");
    for (const id of voiceIds) {
      const active = on.includes(id) ? "active" : "";
      drums += `<button class="note-chip ${active}" data-voice="${id}">${esc(getInstrument().voices[id].name)}</button>`;
    }
    const label = draft.note === -1 ? "Барабани за новите ноти" : "Барабани на избраната нота";
    drums = `<div class="editor-row"><span class="muted">${label}</span>${drums}</div>`;
  }

  // „Смени ръката“ е само за малкия барабан (и паузите, както преди)
  const hasHand = selected === snareVoice() || selected === REST_VOICE;
  const handButton = hasHand ? `<button class="pill" data-hand>Смени ръката</button>` : "";
  const noteTools = draft.note === -1 ? "" : `
      ${handButton}
      <button class="pill" data-torest>Удар / пауза</button>`;
  const addExampleButton = draft.examples.length < EDITOR_MAX_EXAMPLES
    ? `<button class="back" data-add-example>+ Пример</button>` : "";
  const deleteExampleButton = draft.examples.length > 1
    ? `<button class="back" data-delete-example>Изтрий примера</button>` : "";

  // при песен заглавието, размерът и темпото са заключени, а тактовете не се добавят и трият
  const isSong = draft.songId !== null;
  const locked = isSong ? "disabled" : "";
  let heading = draft.id === null ? "Нов урок" : "Редактиране на урок";
  if (isSong) heading = "Поправяне на нотите";
  const examplesRow = isSong ? "" : `
    <div class="editor-row">
      <span class="muted">Пример</span>
      <div class="modes">${examples}</div>
      ${addExampleButton}
      ${deleteExampleButton}
    </div>`;
  const barButtons = isSong ? "" : `
      <button class="pill" data-add-bar>+ Празен такт</button>
      <button class="pill" data-copy-bar>Копирай такта</button>
      <button class="pill" data-delete-bar>Изтрий такта</button>`;

  return `
    <div class="topbar">
      <button class="back" data-back>‹ Отказ</button>
      <b class="lesson-name">${heading}</b>
      <button class="primary" data-save>${isSong ? "Запази нотите" : "Запази урока"}</button>
    </div>
    <div class="editor-fields">
      <label class="title-field">Заглавие
        <input class="name-input" id="edTitle" ${locked} maxlength="80" value="${esc(draft.title)}" autocomplete="off">
      </label>
      <label>Размер <select id="edMeter" ${locked}>${meters}</select></label>
      <label>Темпо <input type="number" id="edTempo" ${locked} min="${EDITOR_MIN_TEMPO}" max="${EDITOR_MAX_TEMPO}" value="${draft.tempo}"></label>
    </div>
    ${examplesRow}
    <div class="editor-row keypad">${pieces}</div>
    <div class="editor-row">
      <button class="primary" data-enter><kbd>Enter</kbd> Удар</button>
      <button class="pill" data-enter-rest><kbd>0</kbd> Пауза</button>
      <button class="pill" data-delete-note><kbd>⌫</kbd> Изтрий</button>
      <button class="pill" data-undo ${draft.undo.length ? "" : "disabled"}><kbd>⌘Z</kbd> Назад</button>
      <button class="pill" data-redo ${draft.redo.length ? "" : "disabled"}>Напред</button>
      ${markButtonsHtml()}
      ${noteTools}
    </div>
    ${drums}
    <p class="error student-error">${esc(draft.error)}</p>
    <div class="panel score">${pages}<div class="score-bars">${tiles}</div></div>
    <div class="editor-row">
      ${barButtons}
      <button class="primary" data-preview><kbd>Интервал</kbd> Чуй</button>
    </div>
    <details class="editor-help">
      <summary>Клавиши (като в Sibelius)</summary>
      <p><kbd>2</kbd>–<kbd>6</kbd> дължина (16-на, осмина, четвъртина, половина, цяла) · <kbd>.</kbd> с точка ·
      <kbd>⌘3</kbd> триола · <kbd>⌘6</kbd> секстола</p>
      <p><kbd>Enter</kbd> удар · <kbd>0</kbd> пауза · <kbd>R</kbd> повтори · <kbd>⌫</kbd> изтрий ·
      <kbd>⌘Z</kbd> назад · <kbd>⇧⌘Z</kbd> напред</p>
      <p><kbd>←</kbd><kbd>→</kbd> курсор · <kbd>↑</kbd><kbd>↓</kbd> ръка R / L · <kbd>Esc</kbd> махни избора ·
      <kbd>Интервал</kbd> чуй / спри</p>
      <p><kbd>A</kbd> акцент · <kbd>G</kbd> тиха нота (за избраната или последната)</p>
      <p><kbd>Q</kbd> кресчендо · <kbd>W</kbd> декресчендо: на първата нота, после на последната</p>
      <p>Барабани: <kbd>S</kbd> малък · <kbd>K</kbd> каса · <kbd>H</kbd> хай-хет · <kbd>T</kbd> том ·
      <kbd>C</kbd> чинел · със <kbd>⇧</kbd> — заедно с предишния</p>
    </details>`;
}

// Нотният лист: всички тактове; в текущия избраната нота е синя.
// Връща по такт къде са нотите, за да се разбере върху коя е кликнато.
function drawEditorNotes() {
  const lesson = draftLesson();
  const places = {};
  const parsed = parsedDraftBars();
  for (const tile of appEl.querySelectorAll("[data-bar]")) {
    const i = Number(tile.dataset.bar);
    const barWords = draft.examples[draft.example][i];
    const box = tile.querySelector("div");
    const options = {
      width: SCORE_BAR_WIDTH, height: SCORE_BAR_HEIGHT, top: SCORE_BAR_TOP,
      showSig: i === 0, active: i === draft.bar ? draft.note : -1,
    };
    if (barWords.length === 0) {
      // празен такт — само петолинието (библиотеката не може да подреди нула ноти)
      drawStave(createContext(box, options.width, options.height), lesson, options, options.top);
      fitSvgToWidth(box, options.width, options.height);
      places[i] = { xs: [] };
    } else {
      places[i] = drawMeasure(box, lesson, parsed[i], options);
    }
  }
  return places;
}

// Клик върху нота я избира; клик на друго място в такта слага курсора в края му
function clickBar(event, tile, places) {
  const index = Number(tile.dataset.bar);
  let note = -1;
  const svg = tile.querySelector("svg");
  if (svg && event.clientX > 0) {
    const box = svg.getBoundingClientRect();
    const x = (event.clientX - box.left) * SCORE_BAR_WIDTH / box.width;
    let best = SCORE_CLICK_DISTANCE;
    for (let i = 0; i < places[index].xs.length; i++) {
      const distance = Math.abs(places[index].xs[i] - x);
      if (distance < best) {
        best = distance;
        note = i;
      }
    }
  }
  draft.bar = index;
  draft.note = note;
  draft.error = "";
  renderEditor();
}

function onClickAll(selector, action) {
  for (const button of appEl.querySelectorAll(selector)) {
    button.onclick = () => action(button);
  }
}

function renderEditor() {
  const scrollY = window.scrollY; // преначертаването не бива да мести страницата
  appEl.style.setProperty("--lesson", CUSTOM_COLOR);
  appEl.innerHTML = editorHtml();
  const places = drawEditorNotes();

  $("#edTitle").oninput = event => { draft.title = event.target.value; };
  $("#edMeter").onchange = event => {
    draft.meter = Number(event.target.value);
    draft.error = "";
    renderEditor();
  };
  $("#edTempo").onchange = event => {
    const tempo = Number(event.target.value) || 60;
    draft.tempo = Math.min(EDITOR_MAX_TEMPO, Math.max(EDITOR_MIN_TEMPO, tempo));
    event.target.value = draft.tempo;
  };

  onClickAll("[data-back]", () => go(draft.songId === null ? "instrument" : "song"));
  onClickAll("[data-save]", saveDraft);
  onClickAll("[data-ex]", button => selectExample(Number(button.dataset.ex)));
  onClickAll("[data-add-example]", addExample);
  onClickAll("[data-delete-example]", deleteExample);
  onClickAll("[data-hand]", () => changeHand(draft.note));
  onClickAll("[data-enter]", () => enterPiece(false));
  onClickAll("[data-enter-rest]", () => enterPiece(true));
  onClickAll("[data-undo]", () => restore(draft.undo, draft.redo));
  onClickAll("[data-redo]", () => restore(draft.redo, draft.undo));
  onClickAll("[data-voice]", button => toggleVoice(button.dataset.voice));
  onClickAll("[data-page]", button => selectBar(Number(button.dataset.page)));
  onClickAll("[data-torest]", toggleRest);
  onClickAll("[data-accent]", () => changeMark(ACCENT_MARK));
  onClickAll("[data-quiet]", () => changeMark(QUIET_MARK));
  onClickAll("[data-hairpin]", button => changeHairpin(button.dataset.hairpin));
  onClickAll("[data-delete-note]", deleteNote);
  onClickAll("[data-piece]", button => choosePiece(Number(button.dataset.piece)));
  onClickAll("[data-add-bar]", () => addBar(false));
  onClickAll("[data-copy-bar]", () => addBar(true));
  onClickAll("[data-delete-bar]", deleteBar);
  onClickAll("[data-preview]", togglePreview);
  for (const tile of appEl.querySelectorAll("[data-bar]")) {
    tile.onclick = event => clickBar(event, tile, places);
  }

  window.scrollTo(0, scrollY);
}
