// Генераторът: прави случаен урок по прости правила и го отваря в редактора.
// Дължините се смятат в „тикове“ (цели числа), за да няма грешки от закръгляне.

const GEN_TICKS_PER_QUARTER = 48;
const GEN_TICKS_PER_EIGHTH = 24;
const GEN_BAR_CHOICES = [4, 8, 16];

// Колко често нота става пауза
const GEN_RESTS = [
  { name: "Без паузи", chance: 0 },
  { name: "Малко паузи", chance: 0.15 },
  { name: "Много паузи", chance: 0.4 },
];

// Изборите във формата (помнят се, докато програмата е отворена)
const generatorForm = {
  meter: 2, // 4/4
  kinds: [2, 3], // номера от EDITOR_PIECES: четвъртина и осмина
  rests: 0,
  examples: 1,
  bars: 4,
  tempo: 60,
  hands: true,
  error: "",
};

/* ---------- Сметки ---------- */

// Колко тика трае цялата фигура (триолата и секстолата са цели).
// Смята се веднъж и се помни, защото се пита много пъти.
const genTicksMemory = {};
function genPieceTicks(piece) {
  if (!genTicksMemory[piece.name]) {
    const words = piece.durations.map(duration => duration + ":" + REST_VOICE);
    genTicksMemory[piece.name] = Math.round(totalBeats(parseWords(words)) * GEN_TICKS_PER_QUARTER);
  }
  return genTicksMemory[piece.name];
}

// Дяловете на такта в тикове. Без parts целият такт е един дял.
function genSegments(meter) {
  const segments = [];
  if (meter.parts) {
    for (const part of meter.parts) segments.push(part * GEN_TICKS_PER_EIGHTH);
  } else {
    const numbers = meter.ts.split("/");
    segments.push(Number(numbers[0]) * 4 / Number(numbers[1]) * GEN_TICKS_PER_QUARTER);
  }
  return segments;
}

// Може ли фигурата да започне на това място в дяла
function genFits(piece, position, length, hasParts) {
  const ticks = genPieceTicks(piece);
  if (position + ticks > length) return false;
  const isTuplet = piece.durations.length > 1;

  // в неравноделните дялът пази границите; триолите започват на осмина
  if (hasParts) return !isTuplet || position % GEN_TICKS_PER_EIGHTH === 0;

  // триолите започват на равно място
  if (isTuplet && position % Math.min(ticks, GEN_TICKS_PER_QUARTER) !== 0) return false;

  const inBeat = position % GEN_TICKS_PER_QUARTER;
  // дългите ноти започват на време, късите не минават в следващото време
  if (ticks >= GEN_TICKS_PER_QUARTER) return inBeat === 0;
  return inBeat + ticks <= GEN_TICKS_PER_QUARTER;
}

// За всяко място в дяла: може ли оттам да се стигне точно до края
function genReachable(pieces, length, hasParts) {
  const reachable = [];
  reachable[length] = true;
  for (let position = length - 1; position >= 0; position--) {
    reachable[position] = false;
    for (const piece of pieces) {
      if (genFits(piece, position, length, hasParts) && reachable[position + genPieceTicks(piece)]) {
        reachable[position] = true;
      }
    }
  }
  return reachable;
}

// Случайни фигури, които запълват точно един дял
function genSegment(pieces, length, hasParts) {
  const reachable = genReachable(pieces, length, hasParts);
  const result = [];
  let position = 0;
  while (position < length) {
    const options = [];
    for (const piece of pieces) {
      if (genFits(piece, position, length, hasParts) && reachable[position + genPieceTicks(piece)]) {
        options.push(piece);
      }
    }
    const piece = options[Math.floor(Math.random() * options.length)];
    result.push(piece);
    position += genPieceTicks(piece);
  }
  return result;
}

// Един такт: списък от думи. hand помни коя ръка е наред.
function genBar(pieces, meter, restChance, voice, useHands, hand) {
  const durations = [];
  const isRest = [];
  for (const length of genSegments(meter)) {
    for (const piece of genSegment(pieces, length, Boolean(meter.parts))) {
      const start = durations.length;
      let hits = 0;
      for (const duration of piece.durations) {
        const rest = Math.random() < restChance;
        if (!rest) hits++;
        durations.push(duration);
        isRest.push(rest);
      }
      // триола само от паузи не се прави
      if (hits === 0 && piece.durations.length > 1) isRest[start] = false;
    }
  }

  // във всеки такт има поне един удар
  if (!isRest.includes(false)) isRest[Math.floor(Math.random() * isRest.length)] = false;

  const words = [];
  for (let i = 0; i < durations.length; i++) {
    if (isRest[i]) {
      words.push(durations[i] + ":" + REST_VOICE);
    } else if (useHands) {
      words.push(durations[i] + ":" + voice + ":" + hand.next);
      hand.next = hand.next === "R" ? "L" : "R";
    } else {
      words.push(durations[i] + ":" + voice + ":");
    }
  }
  return words;
}

// Защо не може да се генерира (или "")
function genProblem(pieces, meter) {
  if (pieces.length === 0) return "Избери поне един вид нота.";
  const hasParts = Boolean(meter.parts);
  const segments = genSegments(meter);
  for (let i = 0; i < segments.length; i++) {
    if (genReachable(pieces, segments[i], hasParts)[0]) continue;
    if (hasParts) {
      return "С избраните ноти не може да се запълни дял от " + meter.parts[i] +
        " осмини. Добави по-къси ноти (напр. осмина).";
    }
    return "С избраните ноти не може да се запълни такт " + meter.ts +
      ". Добави други ноти (напр. четвъртина или осмина).";
  }
  return "";
}

/* ---------- Генериране ---------- */

function generateLesson() {
  const meter = EDITOR_METERS[generatorForm.meter];
  const pieces = generatorForm.kinds.map(index => EDITOR_PIECES[index]);
  generatorForm.error = genProblem(pieces, meter);
  if (generatorForm.error) {
    renderGenerator();
    return;
  }

  const voice = Object.keys(getInstrument().voices)[0];
  const chance = GEN_RESTS[generatorForm.rests].chance;
  const examples = [];
  for (let e = 0; e < generatorForm.examples; e++) {
    const hand = { next: "R" };
    const bars = [];
    for (let b = 0; b < generatorForm.bars; b++) {
      bars.push(genBar(pieces, meter, chance, voice, generatorForm.hands, hand));
    }
    examples.push(bars);
  }

  openEditor(null);
  draft.title = "Генериран урок " + meter.name;
  draft.meter = generatorForm.meter;
  draft.tempo = generatorForm.tempo;
  draft.examples = examples;
  renderEditor();
}

/* ---------- Екранът ---------- */

// Опциите на падащо меню; selected е избраната стойност
function genOptions(values, names, selected) {
  let html = "";
  for (let i = 0; i < values.length; i++) {
    const mark = values[i] === selected ? "selected" : "";
    html += `<option value="${values[i]}" ${mark}>${names[i]}</option>`;
  }
  return html;
}

function generatorHtml() {
  const meterValues = [];
  const meterNames = [];
  for (let i = 0; i < EDITOR_METERS.length; i++) {
    meterValues.push(i);
    meterNames.push(EDITOR_METERS[i].name);
  }

  const restValues = [];
  const restNames = [];
  for (let i = 0; i < GEN_RESTS.length; i++) {
    restValues.push(i);
    restNames.push(GEN_RESTS[i].name);
  }

  const exampleValues = [];
  for (let i = 1; i <= EDITOR_MAX_EXAMPLES; i++) exampleValues.push(i);

  let kinds = "";
  for (let i = 0; i < EDITOR_PIECES.length; i++) {
    const checked = generatorForm.kinds.includes(i) ? "checked" : "";
    kinds += `<label class="toggle"><input type="checkbox" data-kind="${i}" ${checked}> ${EDITOR_PIECES[i].name}</label>`;
  }

  return `
    <div class="topbar">
      <button class="back" data-back>‹ Отказ</button>
      <b class="lesson-name">Генерирай урок</b>
      <span></span>
    </div>
    <div class="editor-fields">
      <label>Размер <select id="genMeter">${genOptions(meterValues, meterNames, generatorForm.meter)}</select></label>
      <label>Паузи <select id="genRests">${genOptions(restValues, restNames, generatorForm.rests)}</select></label>
      <label>Брой примери <select id="genExamples">${genOptions(exampleValues, exampleValues, generatorForm.examples)}</select></label>
      <label>Тактове в пример <select id="genBars">${genOptions(GEN_BAR_CHOICES, GEN_BAR_CHOICES, generatorForm.bars)}</select></label>
      <label>Темпо <input type="number" id="genTempo" min="${EDITOR_MIN_TEMPO}" max="${EDITOR_MAX_TEMPO}" value="${generatorForm.tempo}"></label>
    </div>
    <p class="muted editor-row">Кои ноти да се използват</p>
    <div class="editor-row">${kinds}</div>
    <div class="editor-row">
      <label class="toggle"><input type="checkbox" id="genHands" ${generatorForm.hands ? "checked" : ""}> Редувай ръцете (R/L)</label>
    </div>
    <p class="error student-error">${esc(generatorForm.error)}</p>
    <div class="editor-row">
      <button class="primary" data-run>Генерирай</button>
    </div>`;
}

function renderGenerator() {
  appEl.style.setProperty("--lesson", CUSTOM_COLOR);
  appEl.innerHTML = generatorHtml();

  $("#genMeter").onchange = event => { generatorForm.meter = Number(event.target.value); };
  $("#genRests").onchange = event => { generatorForm.rests = Number(event.target.value); };
  $("#genExamples").onchange = event => { generatorForm.examples = Number(event.target.value); };
  $("#genBars").onchange = event => { generatorForm.bars = Number(event.target.value); };
  $("#genTempo").onchange = event => {
    const tempo = Number(event.target.value) || 60;
    generatorForm.tempo = Math.min(EDITOR_MAX_TEMPO, Math.max(EDITOR_MIN_TEMPO, tempo));
    event.target.value = generatorForm.tempo;
  };
  $("#genHands").onchange = event => { generatorForm.hands = event.target.checked; };

  onClickAll("[data-kind]", () => {
    generatorForm.kinds = [];
    for (const box of appEl.querySelectorAll("[data-kind]")) {
      if (box.checked) generatorForm.kinds.push(Number(box.dataset.kind));
    }
  });
  onClickAll("[data-back]", () => {
    generatorForm.error = "";
    go("instrument");
  });
  onClickAll("[data-run]", generateLesson);
}
