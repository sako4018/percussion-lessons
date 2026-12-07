// „От песен“: Python разпознава барабаните в песен, а тук свирим заедно с нея такт по такт.

const SONG_POLL_MS = 1000;      // през колко питаме докъде е стигнало разпознаването
const SONG_TICK_MS = 30;        // през колко гледаме коя нота звучи
const SONG_START_DELAY = 0.05;
const SONG_BAR_QUARTERS = 4;    // песните са в 4/4
const SONG_TITLE_LENGTH = 80;
const SONG_LESSON = { timeSignature: "4/4" };

// Помни се, докато програмата е отворена, за да не се смята пак
const song = {
  ready: false,    // инсталирана ли е частта за песни
  name: "",        // избраният файл
  working: false,  // разпознава ли в момента
  message: "",
  error: "",
  result: null,    // { tempo, bars, barTimes, name }
  buffer: null,    // самата песен, готова за свирене
  loading: false,
  bar: 0,
  note: -1,
};

let songSource = null;  // свирещата песен (null = не свири)
let songStartedAt = 0;  // кога по часовника на звука е пусната
let songOffset = 0;     // от коя секунда на песента
let songTimer = null;   // следи нотите
let songPoll = null;    // пита за напредъка
let songVisit = 0;      // расте при напускане, за да не се пипа чужд екран

/* ---------- Сметки ---------- */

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

/* ---------- Екранът ---------- */

async function renderSong() {
  const visit = songVisit;
  appEl.style.setProperty("--lesson", CUSTOM_COLOR);
  drawSongScreen();
  const status = await state.api.song_status();
  if (visit !== songVisit) return;
  song.ready = status.ready;
  drawSongScreen();
  if (song.working) pollSong();
}

function songSetupHtml() {
  if (!song.ready) {
    return `<p class="editor-row">Частта за песни още не е инсталирана. Пусни в терминала файла songs/setup.sh и отвори този екран пак.</p>`;
  }
  const disabled = song.working ? "disabled" : "";
  const startButton = song.name && !song.working && !song.result
    ? `<button class="primary" data-song-start>Разпознай барабаните</button>` : "";
  return `
    <div class="editor-row">
      <button class="pill" data-song-choose ${disabled}>Избери песен</button>
      <span>${esc(song.name)}</span>
      ${startButton}
    </div>
    <p class="status">${esc(song.working ? song.message : "")}</p>`;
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
      <button class="pill" data-song-here>Пусни от този такт</button>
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
    ${songSetupHtml()}
    <p class="error student-error">${esc(song.error)}</p>
    ${songPlayerHtml()}`;

  onClickAll("[data-back]", () => go("instrument"));
  onClickAll("[data-song-choose]", chooseSong);
  onClickAll("[data-song-start]", startSong);
  onClickAll("[data-song-prev]", () => jumpSongBar(song.bar - 1));
  onClickAll("[data-song-next]", () => jumpSongBar(song.bar + 1));
  onClickAll("[data-song-play]", toggleSong);
  onClickAll("[data-song-here]", () => playSongFrom(song.result.barTimes[song.bar]));
  onClickAll("[data-song-edit]", editSong);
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
    const notes = parseWords(bars[song.bar]);
    drawMeasure(box, SONG_LESSON, notes, Object.assign({}, bigSizeFor(notes), { active: state.colors ? song.note : -1 }));
  }
  const next = $("#songNext");
  next.innerHTML = "";
  const nextWords = bars[song.bar + 1];
  if (nextWords && nextWords.length > 0) {
    drawMeasure(next, SONG_LESSON, parseWords(nextWords), { width: BIG.width, height: 120, top: 20 });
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
  Object.assign(song, { name: name, result: null, buffer: null, error: "", bar: 0, note: -1 });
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
    if (progress.state === "done") song.result = progress.result;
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
  songSource.connect(audio.destination);
  songSource.onended = () => {
    stopSong();
    drawSongBars();
  };
  songOffset = Math.max(0, seconds);
  songStartedAt = audio.currentTime + SONG_START_DELAY;
  songSource.start(songStartedAt, songOffset);
  songTimer = setInterval(followSong, SONG_TICK_MS);
  song.note = -1;
  const bar = songBarAt(song.result.barTimes, songOffset);
  song.bar = Math.min(Math.max(bar, 0), song.result.bars.length - 1);
  drawSongBars();
}

// Кой такт и коя нота се чуват сега
function followSong() {
  const times = song.result.barTimes;
  const time = songOffset + Math.max(0, heardNow() - songStartedAt);
  let bar = songBarAt(times, time);
  let note = -1;
  if (bar >= song.result.bars.length) return; // след последния такт песента си довършва
  if (bar < 0) {
    bar = 0; // увод преди първия такт
  } else {
    const position = (time - times[bar]) / (times[bar + 1] - times[bar]) * SONG_BAR_QUARTERS;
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
  draft.meter = EDITOR_METERS.findIndex(meter => meter.ts === SONG_LESSON.timeSignature);
  draft.tempo = songTempo(result.tempo);
  draft.examples = [result.bars.map(bar => bar.slice())];
  renderEditor();
}

// Вика се от go() при всяка смяна на екрана
function leaveSong() {
  songVisit++;
  clearTimeout(songPoll);
  stopSong();
}
