// Микрофонът: оценка на свиренето, запис на нов урок и настройка на закъснението.
// Самият запис е в Python. В сайта няма mic_start и тук нищо не се показва.

const MIC_DELAY = 0.3;          // пауза преди първия клик
const MIC_TAIL = 600;           // изчакване (ms) след края, за да се запише и последният удар
const MIC_CHECK = 100;          // колко често (ms) проверяваме дали свиренето е свършило
const CALIBRATE_STEP = 0.8;     // секунди между кликовете при настройка
const CALIBRATE_COUNT_IN = 4;
const CALIBRATE_CLICKS = 8;
const RECORD_BARS = [1, 2, 4, 8];
const HEADPHONES_TEXT = "Сложи слушалки, за да не чува микрофонът метронома.";

let micSession = 0;      // номер на текущия запис; сменя се при всяко спиране
let micOn = false;       // дали има пуснат запис
let micTimers = [];
let micRestore = null;   // връща настройките, сменени по време на оценяването

const recordForm = { meter: 2, tempo: 60, bars: 2, message: "" };

function micAvailable() {
  return Boolean(state.api.mic_start);
}

// Спира записа и таймерите. Вика се и при всяка смяна на екрана.
function leaveMic() {
  micSession++;
  for (const timer of micTimers) clearTimeout(timer); // спира и setInterval
  micTimers = [];
  if (micRestore) micRestore();
  if (micOn) {
    micOn = false;
    state.api.mic_cancel();
  }
}

// Пуска записа. Връща { session, error } или null, ако междувременно сме отказали.
async function micBegin() {
  leaveMic();
  startAudio();
  const session = micSession;
  micOn = true;
  const error = await state.api.mic_start();
  if (session !== micSession) {
    if (!micOn) state.api.mic_cancel();
    return null;
  }
  if (error) micOn = false;
  return { session: session, error: error };
}

// Колко трябва да се добави към време от звука, за да стане време от записа
async function micOffset() {
  const recorded = await state.api.mic_time();
  return recorded - heardNow();
}

function micRunAt(time, action) {
  const wait = Math.max(0, (time - heardNow()) * 1000);
  micTimers.push(setTimeout(action, wait));
}

function micMessage(title, text) {
  const dialog = createDialog(`
    <div class="dialog">
      <h2>${esc(title)}</h2>
      <p class="muted">${esc(text)}</p>
      <div class="dialog-actions"><button class="primary" data-ok>Добре</button></div>
    </div>`);
  connectDialogButton(dialog, "[data-ok]", () => {});
}

/* ---------- Оценка на упражнението ---------- */

function micButtonHtml() {
  if (!micAvailable()) return "";
  return `<button class="pill" data-mic>🎤 Оцени ме</button>`;
}

function connectMicButton() {
  const button = $("[data-mic]");
  if (!button) return;
  button.onclick = () => {
    stop();
    button.blur(); // за да не го натиска пак интервалът
    const dialog = createDialog(`
      <div class="dialog">
        <h2>🎤 Оцени ме</h2>
        <p class="muted">${HEADPHONES_TEXT}</p>
        <p class="muted">Ще чуеш един такт отброяване, после свири примера заедно с метронома.</p>
        <div class="dialog-actions">
          <button class="pill" data-no>Отказ</button>
          <button class="primary" data-yes>Започни</button>
        </div>
      </div>`);
    connectDialogButton(dialog, "[data-no]", () => {});
    connectDialogButton(dialog, "[data-yes]", scoreExample);
  };
}

// Кога трябва да има удар: началото на всяка нота, която не е пауза
function expectedHits(firstStart) {
  const quarter = secondsPerQuarter();
  const times = [];
  let barStart = firstStart;
  for (const bar of getBars()) {
    let position = 0;
    for (const note of bar) {
      if (!note.rest) times.push(barStart + position * quarter);
      position += note.beats;
    }
    barStart += beatsPerMeasure() * quarter;
  }
  return times;
}

// По време на оценяването: без барабан, с метроном, автоматично и без пипане на настройките
function prepareScoring() {
  const old = { sound: state.sound, metronome: state.metronome, mode: state.mode };
  state.sound = false;
  state.mode = "auto";
  master.gain.value = 0;
  const controls = appEl.querySelectorAll("#tempo, #sound, #metro, [data-mode], [data-mic]");
  for (const control of controls) control.disabled = true;

  micRestore = () => {
    micRestore = null;
    state.sound = old.sound;
    state.metronome = old.metronome;
    state.mode = old.mode;
    master.gain.value = state.sound ? SOUND_ON_VOLUME : 0;
    for (const control of controls) control.disabled = false;
  };
}

async function scoreExample() {
  const started = await micBegin();
  if (!started) return;
  if (started.error) {
    micMessage("Микрофон", started.error);
    return;
  }
  const session = started.session;
  stop();
  prepareScoring();

  // същото като play(), но fromStart = false, за да няма звезда и „Браво“
  showMeasure(0);
  state.playing = true;
  state.fromStart = false;
  playId++;
  const id = playId;
  updatePlayButton();
  const barSeconds = beatsPerMeasure() * secondsPerQuarter();
  const countInStart = audio.currentTime + MIC_DELAY;
  const firstStart = countInStart + barSeconds;
  const end = firstStart + getBars().length * barSeconds;
  resetTrack();
  scheduleCountIn(id, countInStart);
  scheduleMeasure(id, firstStart, 0);

  const offset = await micOffset();
  if (session !== micSession) return;
  const expected = expectedHits(firstStart).map(time => time + offset);

  const check = setInterval(() => {
    if (playId === id) return; // още свири
    clearInterval(check);
    if (heardNow() < end - 0.05) { // спрян е преди края
      leaveMic();
      setStatus("Оценяването е спряно.");
      return;
    }
    micRestore();
    setStatus("Проверявам…");
    micTimers.push(setTimeout(() => finishScoring(session, expected), MIC_TAIL));
  }, MIC_CHECK);
  micTimers.push(check);
}

async function finishScoring(session, expected) {
  micOn = false;
  const result = await state.api.mic_stop_score(expected);
  if (session !== micSession) return;
  setStatus("");
  showScore(result);
}

function showScore(result) {
  let body;
  if (result.good + result.early + result.late + result.extra === 0) {
    body = `<p class="muted">Не чух нито един удар. Провери дали програмата има достъп до микрофона.</p>`;
  } else {
    body = `
      <p><b>${result.percent}%</b></p>
      <p class="muted">Точни: ${result.good} от ${result.total} · Рано: ${result.early} · Късно: ${result.late}</p>
      <p class="muted">Пропуснати: ${result.missed} · Излишни: ${result.extra}</p>
      <p class="muted">Средно отклонение: ${result.average_ms} ms</p>`;
  }
  const dialog = createDialog(`
    <div class="dialog">
      <h2>Резултат</h2>
      ${body}
      <div class="dialog-actions">
        <button class="pill" data-ok>Затвори</button>
        <button class="pill" data-tune>Настрой микрофона</button>
        <button class="primary" data-again>Още веднъж</button>
      </div>
    </div>`);
  connectDialogButton(dialog, "[data-ok]", () => setMeasure(0));
  connectDialogButton(dialog, "[data-tune]", () => go("calibrate"));
  connectDialogButton(dialog, "[data-again]", scoreExample);
}

/* ---------- Запис на нов урок ---------- */

function recordHtml() {
  let meters = "";
  for (let i = 0; i < EDITOR_METERS.length; i++) {
    const selected = i === recordForm.meter ? "selected" : "";
    meters += `<option value="${i}" ${selected}>${EDITOR_METERS[i].name}</option>`;
  }
  let bars = "";
  for (const count of RECORD_BARS) {
    const selected = count === recordForm.bars ? "selected" : "";
    bars += `<option value="${count}" ${selected}>${count}</option>`;
  }
  return `
    <div class="topbar">
      <button class="back" data-back>‹ Всички уроци</button>
      <b class="lesson-name">Запиши с микрофон</b>
      <span></span>
    </div>
    <p class="muted editor-row">${HEADPHONES_TEXT} Един такт е отброяване, после свири.</p>
    <div class="editor-fields">
      <label>Размер <select id="recMeter">${meters}</select></label>
      <label>Темпо <input type="number" id="recTempo" min="${EDITOR_MIN_TEMPO}" max="${EDITOR_MAX_TEMPO}" value="${recordForm.tempo}"></label>
      <label>Тактове <select id="recBars">${bars}</select></label>
    </div>
    <div class="editor-row">
      <label class="toggle"><input type="checkbox" id="recMetro" ${state.metronome ? "checked" : ""}> Метроном по време на записа</label>
    </div>
    <p id="status" class="status">${esc(recordForm.message)}</p>
    <div class="controls">
      <button class="primary" data-run>● Запиши</button>
      <button class="pill" data-cancel disabled>■ Спри</button>
    </div>`;
}

function renderRecord() {
  if (!micAvailable()) return;
  appEl.style.setProperty("--lesson", CUSTOM_COLOR);
  appEl.innerHTML = recordHtml();

  $("#recMeter").onchange = event => { recordForm.meter = Number(event.target.value); };
  $("#recMetro").onchange = event => { setPref("metronome", event.target.checked); };
  $("#recBars").onchange = event => { recordForm.bars = Number(event.target.value); };
  $("#recTempo").onchange = event => {
    const tempo = Number(event.target.value) || 60;
    recordForm.tempo = Math.min(EDITOR_MAX_TEMPO, Math.max(EDITOR_MIN_TEMPO, tempo));
    event.target.value = recordForm.tempo;
  };
  $("[data-back]").onclick = () => {
    recordForm.message = "";
    go("instrument");
  };
  $("[data-run]").onclick = startRecording;
  $("[data-cancel]").onclick = () => {
    leaveMic();
    stopAllSounds();
    recordForm.message = "Записът е спрян.";
    renderRecord();
  };
}

// Докато записва, може само „Спри“ и „Назад“
function lockRecordScreen() {
  for (const control of appEl.querySelectorAll("select, input, [data-run]")) control.disabled = true;
  $("[data-cancel]").disabled = false;
}

async function startRecording() {
  lockRecordScreen();
  const started = await micBegin();
  if (!started) return;
  if (started.error) {
    recordForm.message = started.error;
    renderRecord();
    return;
  }
  const session = started.session;
  const meter = EDITOR_METERS[recordForm.meter];
  const lesson = { timeSignature: meter.ts, parts: meter.parts };
  const info = getMeter(lesson, 0);
  const quarter = 60 / recordForm.tempo;
  const barSeconds = info.beats * quarter;
  const bars = recordForm.bars;

  // такт 0 е отброяването, следващите се записват
  const countInStart = audio.currentTime + MIC_DELAY;
  for (let bar = 0; bar <= bars; bar++) {
    const barStart = countInStart + bar * barSeconds;
    for (const click of getClicks(lesson)) {
      const when = barStart + click.at * quarter;
      // отброяването е задължително, а после метрономът следва ключа
      if (bar === 0 || state.metronome) playClick(when, click.level);
      if (!click.label) continue;
      const text = bar === 0 ? "Отброяване… " + click.label : "Такт " + bar + " · " + click.label;
      micRunAt(when, () => setStatus(text));
    }
  }

  const offset = await micOffset();
  if (session !== micSession) return;
  const firstStart = countInStart + barSeconds;
  const end = firstStart + bars * barSeconds;
  micRunAt(end, () => {
    setStatus("Разпознавам…");
    micTimers.push(setTimeout(async () => {
      micOn = false;
      const result = await state.api.mic_stop_transcribe(
        firstStart + offset, info.step * quarter, info.num, info.step, bars);
      if (session !== micSession) return;
      if (result.error) {
        recordForm.message = result.error;
        renderRecord();
        return;
      }
      openRecorded(result.bars);
    }, MIC_TAIL));
  });
}

// Отваря записаното в редактора, за да се поправи и запази
function openRecorded(bars) {
  recordForm.message = "";
  openEditor(null);
  draft.meter = recordForm.meter;
  draft.tempo = recordForm.tempo;
  draft.title = "Мой запис";
  draft.examples = [bars];
  renderEditor();
}

/* ---------- Настройка на микрофона ---------- */

function renderCalibrate() {
  if (!micAvailable()) return;
  appEl.style.setProperty("--lesson", CUSTOM_COLOR);
  appEl.innerHTML = `
    <div class="topbar">
      <button class="back" data-back>‹ Всички уроци</button>
      <b class="lesson-name">Настрой микрофона</b>
      <span></span>
    </div>
    <p class="muted editor-row">${HEADPHONES_TEXT}</p>
    <p class="muted editor-row">Ще чуеш ${CALIBRATE_COUNT_IN} тихи клика за отброяване и после ${CALIBRATE_CLICKS} силни. Удряй заедно със силните.</p>
    <p id="status" class="status"></p>
    <div class="controls"><button class="primary" data-run>▶ Започни</button></div>`;

  $("[data-back]").onclick = () => go("instrument");
  $("[data-run]").onclick = calibrate;
}

async function calibrate() {
  const button = $("[data-run]");
  button.disabled = true;
  const started = await micBegin();
  if (!started) return;
  if (started.error) {
    setStatus(started.error);
    button.disabled = false;
    return;
  }
  const session = started.session;
  const start = audio.currentTime + MIC_DELAY;
  const clicks = [];
  for (let i = 0; i < CALIBRATE_COUNT_IN + CALIBRATE_CLICKS; i++) {
    const when = start + i * CALIBRATE_STEP;
    const number = i - CALIBRATE_COUNT_IN + 1; // отрицателно или 0 = отброяване
    playClick(when, number > 0 ? STRONGEST_CLICK : PLAIN_CLICK);
    if (number > 0) clicks.push(when);
    const text = number > 0 ? "Удар " + number : "Отброяване… " + (i + 1);
    micRunAt(when, () => setStatus(text));
  }

  const offset = await micOffset();
  if (session !== micSession) return;
  const end = clicks[clicks.length - 1] + CALIBRATE_STEP;
  micRunAt(end, async () => {
    micOn = false;
    const result = await state.api.mic_calibrate(clicks.map(time => time + offset));
    if (session !== micSession) return;
    if (result.error) setStatus(result.error);
    else setStatus("Готово! Закъснението е " + Math.round(result.latency * 1000) + " ms и е запомнено.");
    button.disabled = false;
  });
}
