// „От песен“: Python разпознава барабаните в песен, а тук свирим заедно с нея такт по такт.

const SONG_POLL_MS = 1000;      // през колко питаме докъде е стигнало разпознаването
const SONG_TICK_MS = 30;        // през колко гледаме коя нота звучи
const SONG_START_DELAY = 0.05;
const SONG_TITLE_LENGTH = 80;
const SONG_AHEAD = 0.25;        // ударите на барабаните се насрочват толкова секунди предварително
const SONG_MUSIC_VOLUME = 0.8;

// Помни се, докато програмата е отворена, за да не се смята пак
const song = {
  ready: false,    // инсталирана ли е частта за песни
  name: "",        // избраният файл
  working: false,  // разпознава ли в момента
  message: "",
  error: "",
  found: null,     // след разпознаването: { meter, sure, meters } — чака „Напиши нотите“
  result: null,    // { tempo, bars, barTimes, name, meter, timeSignature, parts }
  buffer: null,    // самата песен, готова за свирене
  loading: false,
  bar: 0,
  note: -1,
  saved: [],       // „Моите песни“: { id, name }
  music: true,     // да се чува ли песента
  drums: true,     // да се чуват ли барабаните по нотите
  click: false,    // метроном върху песента
};

let songSource = null;  // свирещата песен (null = не свири)
let songGain = null;    // силата на песента
let songHits = [];      // всички удари и кликове: { time, voices, click }
let songNextHit = 0;    // кой е следващият за насрочване
let songStartedAt = 0;  // кога по часовника на звука е пусната
let songOffset = 0;     // от коя секунда на песента
let songTimer = null;   // следи нотите
let songPoll = null;    // пита за напредъка
let songVisit = 0;      // расте при напускане, за да не се пипа чужд екран

/* ---------- Сметки ---------- */

// Размерът на песента като "урок" (старите запазени песни са в 4/4)
function songLesson(result) {
  return { timeSignature: result.timeSignature || "4/4", parts: result.parts };
}

// Колко четвъртини е един такт
function songBarQuarters(result) {
  return getMeter(songLesson(result), 0).beats;
}

// Кой такт звучи в секунда time: -1 преди първия, times.length - 1 след последния
function songBarAt(times, time) {
  let bar = -1;
  for (let i = 0; i < times.length; i++) {
    if (time >= times[i]) bar = i;
  }
  return bar;
}

// Коя нота звучи на позиция position (в четвъртини от началото на такта)
function songNoteAt(notes, position) {
  let end = 0;
  for (let i = 0; i < notes.length; i++) {
    end += notes[i].beats;
    if (position < end - BEAT_TOLERANCE) return i;
  }
  return notes.length - 1;
}

function songTempo(tempo) {
  return Math.min(EDITOR_MAX_TEMPO, Math.max(EDITOR_MIN_TEMPO, Math.round(tempo)));
}

// Всички тактове на песента, разчетени, с вилките
function parsedSongBars(result) {
  const bars = result.bars.map(parseWords);
  applyHairpins(bars);
  return bars;
}

// Всички удари по нотите (със силата им) и по един клик на всяко време, подредени по време в песента
function songHitList(result) {
  const hits = [];
  const parsed = parsedSongBars(result);
  for (let i = 0; i < result.bars.length; i++) {
    const start = result.barTimes[i];
    const quarter = (result.barTimes[i + 1] - start) / songBarQuarters(result);
    let position = 0;
    for (const note of parsed[i]) {
      if (!note.rest) hits.push({ time: start + position * quarter, voices: note.voices, mark: note.mark, ramp: note.ramp, click: null });
      position += note.beats;
    }
    for (const click of getClicks(songLesson(result))) {
      hits.push({ time: start + click.at * quarter, voices: null, click: click.level });
    }
  }
  hits.sort((a, b) => a.time - b.time);
  return hits;
}

// Насрочва ударите, чието време идва, по часовника на звука — така вървят точно с песента
function scheduleSongHits() {
  const until = audio.currentTime + SONG_AHEAD;
  while (songNextHit < songHits.length) {
    const hit = songHits[songNextHit];
    const when = songStartedAt + hit.time - songOffset;
    if (when > until) return;
    if (hit.voices && song.drums) playNote(hit, when, 1);
    if (!hit.voices && song.click) playClick(when, hit.click);
    songNextHit++;
  }
}

/* ---------- Запазените песни ---------- */

async function saveSong() {
  const visit = songVisit;
  const id = await state.api.song_save(song.result);
  if (id === null) song.error = "Не успях да запазя песента.";
  else song.result.id = id;
  song.saved = await state.api.song_list();
  if (visit === songVisit) drawSongScreen();
}

async function openSavedSong(id) {
  if (song.working) return;
  const visit = songVisit;
  stopSong();
  const result = await state.api.song_open(id);
  if (!result) {
    song.error = "Файлът на тази песен липсва.";
  } else {
    Object.assign(song, { name: result.name, result: result, found: null, buffer: null, error: "", bar: 0, note: -1 });
  }
  if (visit === songVisit) drawSongScreen();
}

function deleteSavedSong(id, name) {
  const dialog = createDialog(`
    <div class="dialog">
      <h2>Изтриване</h2>
      <p class="muted">Да изтрия ли „${esc(name)}“ от моите песни?</p>
      <div class="dialog-actions">
        <button class="pill" data-no>Не</button>
        <button class="primary danger" data-yes>Изтрий</button>
      </div>
    </div>`);
  connectDialogButton(dialog, "[data-no]", () => {});
  connectDialogButton(dialog, "[data-yes]", async () => {
    await state.api.song_delete(id);
    if (song.result && song.result.id === id) {
      stopSong();
      Object.assign(song, { name: "", result: null, found: null, buffer: null, bar: 0 });
    }
    song.saved = await state.api.song_list();
    drawSongScreen();
  });
}

function savedSongsHtml() {
  if (song.saved.length === 0) return "";
  let rows = "";
  for (const item of song.saved) {
    const active = song.result && song.result.id === item.id ? "active" : "";
    rows += `<div class="editor-row">
      <button class="note-chip ${active}" data-song-open="${item.id}">${esc(item.name)}</button>
      <button class="back" data-song-delete="${item.id}">Изтрий</button>
    </div>`;
  }
  return `<div class="panel"><h2>Моите песни</h2>${rows}</div>`;
}

/* ---------- Екранът ---------- */

async function renderSong() {
  const visit = songVisit;
  appEl.style.setProperty("--lesson", CUSTOM_COLOR);
  drawSongScreen();
  const status = await state.api.song_status();
  if (visit !== songVisit) return;
  song.ready = status.ready;
  song.saved = await state.api.song_list();
  if (visit !== songVisit) return;
  drawSongScreen();
  if (song.working) pollSong();
}

function songSetupHtml() {
  if (!song.ready) {
    return `<p class="editor-row">Частта за песни още не е инсталирана. Пусни в терминала файла songs/setup.sh и отвори този екран пак.</p>`;
  }
  const disabled = song.working ? "disabled" : "";
  const startButton = song.name && !song.working && !song.result && !song.found
    ? `<button class="primary" data-song-start>Разпознай барабаните</button>` : "";
  return `
    <div class="editor-row">
      <button class="pill" data-song-choose ${disabled}>Избери песен</button>
      <span>${esc(song.name)}</span>
      ${startButton}
    </div>
    <p class="status">${esc(song.working ? song.message : "")}</p>
    ${songMeterHtml()}`;
}

// Познатият размер: може да се смени и чак тогава се пишат нотите
function songMeterHtml() {
  const found = song.found;
  if (!found || (song.result && song.result.id)) return "";
  const chosen = song.result ? song.result.meter : found.meter;
  let options = "";
  for (const name of found.meters) {
    options += `<option ${name === chosen ? "selected" : ""}>${name}</option>`;
  }
  const text = found.sure ? "Познах размер " + found.meter + "."
    : "Не съм сигурен за размера — предполагам " + found.meter + ".";
  const also = found.also ? " По барабаните може да е и " + found.also + " — звучат еднакво." : "";
  return `
    <div class="editor-row">
      <span>${esc(text + also)}</span>
      <label>Размер <select id="songMeter">${options}</select></label>
      <button class="${song.result ? "pill" : "primary"}" data-song-write>${song.result ? "Напиши наново" : "Напиши нотите"}</button>
    </div>`;
}

async function writeSongNotes() {
  const visit = songVisit;
  const meter = $("#songMeter").value;
  stopSong();
  const result = await state.api.song_write(meter);
  if (visit !== songVisit) return;
  if (result.error) song.error = result.error;
  else Object.assign(song, { result: result, error: "", bar: 0, note: -1 });
  drawSongScreen();
}

function songPlayerHtml() {
  if (!song.result) return "";
  const count = song.result.bars.length;
  if (count === 0) return `<p class="editor-row">В тази песен не открих барабани.</p>`;
  return `
    <p class="counter editor-row" id="songCounter"></p>
    <div class="panel" id="songBar"></div>
    <p class="muted editor-row">Следващ такт</p>
    <div class="panel" id="songNext"></div>
    <div class="controls">
      <button class="pill" data-song-prev>‹ <span class="lbl">Предишен такт</span></button>
      <button class="primary" data-song-play></button>
      <button class="pill" data-song-next><span class="lbl">Следващ такт</span> ›</button>
    </div>
    <div class="editor-row">
      <label class="toggle"><input type="checkbox" data-song-music ${song.music ? "checked" : ""}> Музика</label>
      <label class="toggle"><input type="checkbox" data-song-drums ${song.drums ? "checked" : ""}> Барабани по нотите</label>
      <label class="toggle"><input type="checkbox" data-song-click ${song.click ? "checked" : ""}> Метроном</label>
    </div>
    <div class="editor-row">
      ${song.result.id ? `<span class="muted">✓ Запазена в „Моите песни“</span>` : `<button class="primary" data-song-save>Запази песента</button>`}
      <button class="pill" data-song-here>Пусни от този такт</button>
      ${song.result.id ? `<button class="pill" data-song-fix>Поправи нотите</button>` : ""}
      <button class="pill" data-song-edit>Редактирай и запази</button>
      <label class="toggle"><input type="checkbox" data-song-colors ${state.colors ? "checked" : ""}> Оцветяване на нотата</label>
    </div>`;
}

function drawSongScreen() {
  appEl.innerHTML = `
    <div class="topbar">
      <button class="back" data-back>‹ Уроци</button>
      <b class="lesson-name">Свири с песен</b>
      <span></span>
    </div>
    <p class="muted editor-row">Разпознаването прави грешки – провери нотите на слух и ги поправи в редактора.</p>
    ${savedSongsHtml()}
    ${songSetupHtml()}
    <p class="error student-error">${esc(song.error)}</p>
    ${songPlayerHtml()}`;

  onClickAll("[data-back]", () => go("instrument"));
  onClickAll("[data-song-choose]", chooseSong);
  onClickAll("[data-song-start]", startSong);
  onClickAll("[data-song-write]", writeSongNotes);
  onClickAll("[data-song-prev]", () => jumpSongBar(song.bar - 1));
  onClickAll("[data-song-next]", () => jumpSongBar(song.bar + 1));
  onClickAll("[data-song-play]", toggleSong);
  onClickAll("[data-song-here]", () => playSongFrom(song.result.barTimes[song.bar]));
  onClickAll("[data-song-edit]", editSong);
  onClickAll("[data-song-fix]", fixSongNotes);
  onClickAll("[data-song-save]", button => {
    button.disabled = true; // да не се запази два пъти
    saveSong();
  });
  onClickAll("[data-song-open]", button => openSavedSong(Number(button.dataset.songOpen)));
  onClickAll("[data-song-delete]", button => {
    const id = Number(button.dataset.songDelete);
    deleteSavedSong(id, song.saved.find(item => item.id === id).name);
  });
  onClickAll("[data-song-music]", box => {
    song.music = box.checked;
    if (songGain) songGain.gain.value = song.music ? SONG_MUSIC_VOLUME : 0;
  });
  onClickAll("[data-song-drums]", box => {
    song.drums = box.checked;
    if (songSource) master.gain.value = song.drums ? SOUND_ON_VOLUME : 0;
  });
  onClickAll("[data-song-click]", box => { song.click = box.checked; });
  onClickAll("[data-song-colors]", box => {
    setPref("colors", box.checked);
    drawSongBars();
  });
  drawSongBars();
}

// Текущият такт голям, следващият отдолу
function drawSongBars() {
  const box = $("#songBar");
  if (!box) return;
  const bars = song.result.bars;
  $("#songCounter").textContent = "Такт " + (song.bar + 1) + " от " + bars.length;

  box.innerHTML = "";
  if (bars[song.bar].length > 0) {
    const parsed = parsedSongBars(song.result);
    const notes = parsed[song.bar];
    drawMeasure(box, songLesson(song.result), notes, Object.assign({}, bigSizeFor(notes), { active: state.colors ? song.note : -1 }));
  }
  const next = $("#songNext");
  next.innerHTML = "";
  const nextWords = bars[song.bar + 1];
  if (nextWords && nextWords.length > 0) {
    drawMeasure(next, songLesson(song.result), parsedSongBars(song.result)[song.bar + 1], { width: BIG.width, height: 150, top: 20 });
  }

  const playButton = $("[data-song-play]");
  playButton.textContent = songSource ? "■ Спри" : "▶ Пусни";
  playButton.classList.toggle("playing", songSource !== null);
}

/* ---------- Избор и разпознаване ---------- */

async function chooseSong() {
  const visit = songVisit;
  const name = await state.api.song_choose();
  if (!name) return;
  stopSong();
  // новият файл: старите ноти вече не важат
  Object.assign(song, { name: name, result: null, found: null, buffer: null, error: "", bar: 0, note: -1 });
  if (visit === songVisit) drawSongScreen();
}

async function startSong() {
  if (song.working) return;
  const visit = songVisit;
  Object.assign(song, { working: true, message: "Подготвям песента…", error: "" });
  drawSongScreen();
  await state.api.song_start();
  if (visit === songVisit) pollSong();
}

// Пита всяка секунда, докато стане готово или гръмне
async function pollSong() {
  const visit = songVisit;
  clearTimeout(songPoll);
  const progress = await state.api.song_progress();
  if (visit !== songVisit) return;
  song.message = progress.message;
  if (progress.state === "working") {
    songPoll = setTimeout(pollSong, SONG_POLL_MS);
  } else {
    song.working = false;
    if (progress.state === "done") song.found = progress.result;
    if (progress.state === "error") song.error = "Не успях: " + progress.message;
  }
  drawSongScreen();
}

/* ---------- Свирене ---------- */

function toggleSong() {
  if (songSource) {
    stopSong();
    drawSongBars();
  } else {
    playSongFrom(0);
  }
}

// Зарежда песента (само първия път)
async function loadSongAudio() {
  const url = await state.api.song_audio();
  const response = await fetch(url);
  return audio.decodeAudioData(await response.arrayBuffer());
}

async function playSongFrom(seconds) {
  if (song.loading) return;
  const visit = songVisit;
  startAudio();
  stopSong();
  if (!song.buffer) {
    song.loading = true;
    try {
      song.buffer = await loadSongAudio();
    } catch (error) {
      song.error = "Не мога да пусна тази песен.";
    }
    song.loading = false;
    if (visit !== songVisit) return;
    if (!song.buffer) {
      drawSongScreen();
      return;
    }
  }
  songSource = audio.createBufferSource();
  songSource.buffer = song.buffer;
  songGain = audio.createGain();
  songGain.gain.value = song.music ? SONG_MUSIC_VOLUME : 0;
  songGain.connect(audio.destination);
  songSource.connect(songGain);
  // тук барабаните следват ключа на този екран, а не „Звук“ от уроците
  master.gain.value = song.drums ? SOUND_ON_VOLUME : 0;
  songSource.onended = () => {
    stopSong();
    drawSongBars();
  };
  songOffset = Math.max(0, seconds);
  songStartedAt = audio.currentTime + SONG_START_DELAY;
  songSource.start(songStartedAt, songOffset);
  songHits = songHitList(song.result);
  songNextHit = 0;
  while (songNextHit < songHits.length && songHits[songNextHit].time < songOffset - 0.001) songNextHit++;
  scheduleSongHits();
  songTimer = setInterval(followSong, SONG_TICK_MS);
  song.note = -1;
  const bar = songBarAt(song.result.barTimes, songOffset);
  song.bar = Math.min(Math.max(bar, 0), song.result.bars.length - 1);
  drawSongBars();
}

// Кой такт и коя нота се чуват сега
function followSong() {
  scheduleSongHits();
  const times = song.result.barTimes;
  const time = songOffset + Math.max(0, heardNow() - songStartedAt);
  let bar = songBarAt(times, time);
  let note = -1;
  if (bar >= song.result.bars.length) return; // след последния такт песента си довършва
  if (bar < 0) {
    bar = 0; // увод преди първия такт
  } else {
    const position = (time - times[bar]) / (times[bar + 1] - times[bar]) * songBarQuarters(song.result);
    note = songNoteAt(parseWords(song.result.bars[bar]), position);
  }
  if (bar === song.bar && note === song.note) return;
  song.bar = bar;
  song.note = note;
  drawSongBars();
}

function stopSong() {
  clearInterval(songTimer);
  song.note = -1;
  if (!songSource) return;
  songSource.onended = null;
  songSource.stop();
  songSource = null;
  stopAllSounds(); // вече насрочените удари
  applyPrefs();    // връща силата на барабаните за уроците
}

function jumpSongBar(index) {
  const bar = Math.min(Math.max(index, 0), song.result.bars.length - 1);
  if (songSource) {
    playSongFrom(song.result.barTimes[bar]);
  } else {
    song.bar = bar;
    song.note = -1;
    drawSongBars();
  }
}

/* ---------- Към редактора и напускане ---------- */

function editSong() {
  const result = song.result;
  openEditor(null);
  draft.title = result.name.slice(0, SONG_TITLE_LENGTH);
  draft.meter = EDITOR_METERS.findIndex(meter => meter.name === (result.meter || "4/4"));
  draft.tempo = songTempo(result.tempo);
  draft.examples = [result.bars.map(bar => bar.slice())];
  renderEditor();
}

// Поправя нотите на самата запазена песен
function fixSongNotes() {
  const result = song.result;
  openEditor(null);
  draft.songId = result.id;
  draft.title = result.name;
  draft.meter = EDITOR_METERS.findIndex(meter => meter.name === (result.meter || "4/4"));
  draft.tempo = songTempo(result.tempo);
  draft.examples = [result.bars.map(bar => bar.slice())]; // копие, за да работи „Отказ“
  renderEditor();
}

// Вика се от saveDraft(), когато тактовете вече са проверени
async function saveSongNotes() {
  const bars = draft.examples[0];
  saving = true;
  try {
    if (await state.api.song_update(draft.songId, bars)) {
      song.result.bars = bars;
      go("song");
    } else {
      draft.error = "Не успях да запиша нотите.";
      renderEditor();
    }
  } finally {
    saving = false;
  }
}

// Вика се от go() при всяка смяна на екрана
function leaveSong() {
  songVisit++;
  clearTimeout(songPoll);
  stopSong();
}
