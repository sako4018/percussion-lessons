// Екраните на програмата: начален и списък с уроци.
// Упражнението е в practice.js, прозорецът „Браво“ е в bravo.js.

// Размер на голямия такт горе (отгоре има място за подскоците на топчето).
// На телефон тактът е по-тесен, за да се мащабира по-голям и нотите да се виждат.
const PHONE_MAX_WIDTH = 600;
const isPhone = window.matchMedia("(max-width: " + PHONE_MAX_WIDTH + "px)").matches;
const BIG = { width: 640, height: 170, top: 50, showSig: true };
const PHONE_BIG_MIN_WIDTH = 380;
const PHONE_BIG_BASE_WIDTH = 40;
const PHONE_BIG_WIDTH_PER_NOTE = 18;

// Размерът на големия такт. На телефон е по-тесен, но с много ноти му трябва повече място.
function bigSizeFor(bar) {
  if (!isPhone) return BIG;
  const needed = PHONE_BIG_BASE_WIDTH + PHONE_BIG_WIDTH_PER_NOTE * bar.length;
  const width = Math.min(BIG.width, Math.max(PHONE_BIG_MIN_WIDTH, needed));
  return Object.assign({}, BIG, { width: width });
}

// Размери на малката фигура в кутията на урока
const LESSON_FIGURE_HEIGHT = 100;
const LESSON_FIGURE_TOP = 20;
const FIGURE_BASE_WIDTH = 50;
const FIGURE_WIDTH_PER_NOTE = 26;
const FIGURE_METER_EXTRA_WIDTH = 60;

// Сменя екрана. patch са промени по state, които се правят преди рисуването.
function go(view, patch) {
  stop();
  leaveMic();
  leaveSong();
  Object.assign(state, patch || {});
  state.view = view;
  if (view === "students") renderStudents();
  if (view === "home") renderHome();
  if (view === "instrument") renderInstrument();
  if (view === "practice") renderPractice();
  if (view === "editor") renderEditor();
  if (view === "generator") renderGenerator();
  if (view === "record") renderRecord();
  if (view === "calibrate") renderCalibrate();
  if (view === "song") renderSong();
  window.scrollTo(0, 0);
}

// Отваря списъка с уроци (с един инструмент — направо неговите уроци)
function openLessons() {
  if (state.data.instruments.length === 1) {
    go("instrument", { instId: state.data.instruments[0].id });
  } else {
    go("home");
  }
}

// Лентата горе с името на ученика (или „Гост“) и бутона „Смени ученик“
function studentBar() {
  if (!state.student && !state.guest) return "";
  const who = state.guest ? "Гост" : esc(state.student);
  return `
    <div class="student-bar">
      <span class="student-name">Ученик: <b>${who}</b></span>
      <button class="back" data-change-student>Смени ученик</button>
    </div>`;
}

// Оживява бутона „Смени ученик“, ако го има на екрана
function bindStudentBar() {
  const button = $("[data-change-student]");
  if (button) button.onclick = () => go("students", { studentError: "" });
}

// Отваря урок с дадения номер от първия му пример
function openLesson(lessonIndex) {
  go("practice", {
    lessonIdx: lessonIndex,
    example: 0,
    measure: 0,
    active: -1,
    tempo: getInstrument().lessons[lessonIndex].tempo,
  });
}

/* ---------- Начален екран (само ако има повече от един инструмент) ---------- */

function instrumentCardHtml(instrument) {
  return `
      <button class="card" data-inst="${esc(instrument.id)}">
        <span class="card-title">${esc(instrument.name)}</span>
        <span class="muted">${esc(instrument.subtitle)}</span>
        <span class="muted small">${instrument.lessons.length} урока</span>
      </button>`;
}

function renderHome() {
  let cardsHtml = "";
  for (const instrument of state.data.instruments) {
    cardsHtml += instrumentCardHtml(instrument);
  }
  appEl.innerHTML = `
    ${studentBar()}
    <header class="hero">
      <h1>Уроци по перкусии</h1>
      <p class="muted">Избери инструмент и започни от първия урок.</p>
    </header>
    <div class="cards">${cardsHtml}</div>`;

  bindStudentBar();

  for (const button of appEl.querySelectorAll("[data-inst]")) {
    button.onclick = () => go("instrument", { instId: button.dataset.inst });
  }
}

/* ---------- Списък с уроци ---------- */

// Колко примера от урока е изсвирил избраният ученик
function doneInLesson(lesson, lessonIndex) {
  let count = 0;
  for (let i = 0; i < lesson.examples.length; i++) {
    if (state.stars[starKey(lesson, lessonIndex, i)]) count++;
  }
  return count;
}

// Едно ✓ в кутията на урока, когато са изсвирени всичките му примери
function tickHtml(lesson, lessonIndex) {
  if (doneInLesson(lesson, lessonIndex) < lesson.examples.length) return "";
  return `<span class="tick">✓</span>`;
}

// Ред под заглавието: докъде е стигнал ученикът
function progressText(instrument) {
  if (!state.student && !state.guest) return "";
  let finished = 0;
  for (let i = 0; i < instrument.lessons.length; i++) {
    const lesson = instrument.lessons[i];
    if (doneInLesson(lesson, i) === lesson.examples.length) finished++;
  }
  return `Завършени уроци: ${finished} от ${instrument.lessons.length}`;
}

function lessonRowHtml(lesson, lessonIndex) {
  return `
        <button class="row" data-lesson="${lessonIndex}">
          <span class="badge">${lessonIndex + 1}</span>
          <span class="row-title">${esc(lesson.title)}</span>
          <div class="row-notes"></div>
          ${tickHtml(lesson, lessonIndex)}
        </button>`;
}

// Разделът свършва там, където започва следващият (или с последния урок)
function sectionEnd(sectionIndex, lessonCount) {
  const nextIndex = sectionIndex + 1;
  if (nextIndex < SECTIONS.length) return SECTIONS[nextIndex].from;
  return lessonCount;
}

// Колко са готовите уроци (моите стоят след тях)
function builtInCount(instrument) {
  let count = 0;
  for (const lesson of instrument.lessons) {
    if (lesson.customId === undefined) count++;
  }
  return count;
}

// Разделът „Моите уроци“ с бутона за нов урок. Редакторът го има само в програмата на Mac.
function customSectionHtml(instrument) {
  if (!canEditLessons()) return "";
  let rowsHtml = "";
  for (let i = builtInCount(instrument); i < instrument.lessons.length; i++) {
    rowsHtml += lessonRowHtml(instrument.lessons[i], i);
  }
  return `
      <section class="section" style="--lesson:${CUSTOM_COLOR}">
        <h2 class="section-title">Моите уроци</h2>
        <p><button class="primary" data-new-lesson>+ Нов урок</button> <button class="pill" data-generate>Генерирай урок</button> <button class="pill" data-record>Запиши с микрофон</button> <button class="pill" data-song>От песен</button> <button class="back" data-calibrate>Настрой микрофона</button></p>
        <div class="list">${rowsHtml}</div>
      </section>`;
}

// Връща "" за празен раздел
function sectionHtml(instrument, sectionIndex) {
  const section = SECTIONS[sectionIndex];
  const lessonCount = builtInCount(instrument);
  const end = sectionEnd(sectionIndex, lessonCount);
  if (section.from >= end) return "";

  let rowsHtml = "";
  for (let i = section.from; i < end && i < lessonCount; i++) {
    rowsHtml += lessonRowHtml(instrument.lessons[i], i);
  }
  return `
      <section class="section" style="--lesson:${sectionColor(sectionIndex)}">
        <h2 class="section-title">${esc(section.title)}</h2>
        <div class="list">${rowsHtml}</div>
      </section>`;
}

function allSectionsHtml(instrument) {
  let html = "";
  for (let i = 0; i < SECTIONS.length; i++) {
    html += sectionHtml(instrument, i);
  }
  return html + customSectionHtml(instrument);
}

function instrumentHtml(instrument, hasBackButton) {
  const backHtml = hasBackButton ? `<button class="back" data-back>‹ Инструменти</button>` : "";
  return `
    ${studentBar()}
    ${backHtml}
    <header class="hero">
      <h1>${esc(instrument.name)}</h1>
      <p class="muted">${esc(instrument.subtitle)}</p>
      <p class="progress-line">${progressText(instrument)}</p>
    </header>
    ${allSectionsHtml(instrument)}`;
}

// Само уроците с размер (/8) показват и размера до нотите
function isMeterLesson(lesson) {
  return lesson.title.includes("/8");
}

// Ширината следва броя ноти, за да стои фигурата в средата
function lessonFigureWidth(figure, showMeter) {
  let width = FIGURE_BASE_WIDTH + figure.length * FIGURE_WIDTH_PER_NOTE;
  if (showMeter) width += FIGURE_METER_EXTRA_WIDTH;
  return width;
}

function drawLessonFigure(instrument, lesson, container) {
  // за моите уроци малката фигура е самият първи такт
  const isCustom = lesson.customId !== undefined;
  const showMeter = isCustom ? lesson.timeSignature.endsWith("/8") : isMeterLesson(lesson);
  let figure;
  if (isCustom) {
    // без надписите R / L — не се събират в малката картичка
    figure = lesson.parsedExamples[0][0].map(note => Object.assign({}, note, { label: "" }));
  } else {
    figure = figureOf(instrument, lesson);
  }
  drawMeasure(container, lesson, figure, {
    width: lessonFigureWidth(figure, showMeter),
    height: LESSON_FIGURE_HEIGHT,
    top: LESSON_FIGURE_TOP,
    showSig: showMeter,
  });
}

// Рисува малката фигура във всяка кутия и оживява кликването
function connectLessonRows(instrument) {
  for (const button of appEl.querySelectorAll("[data-lesson]")) {
    const lessonIndex = Number(button.dataset.lesson);
    drawLessonFigure(instrument, instrument.lessons[lessonIndex], button.querySelector(".row-notes"));
    button.onclick = () => openLesson(lessonIndex);
  }
}

function renderInstrument() {
  const instrument = getInstrument();
  const hasBackButton = state.data.instruments.length !== 1;
  for (const lesson of instrument.lessons) prepareLesson(instrument, lesson);

  appEl.innerHTML = instrumentHtml(instrument, hasBackButton);

  bindStudentBar();
  if (hasBackButton) $("[data-back]").onclick = () => go("home");
  connectLessonRows(instrument);
  const newButton = $("[data-new-lesson]");
  if (newButton) newButton.onclick = () => openEditor(null);
  const generateButton = $("[data-generate]");
  if (generateButton) generateButton.onclick = () => go("generator");
  for (const view of ["record", "song", "calibrate"]) {
    const button = $("[data-" + view + "]");
    if (button) button.onclick = () => go(view);
  }
}
