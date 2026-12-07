// Ключовете за нещата, които могат да разсейват. Изборът се помни след затваряне.

const PREF_NAMES = ["sound", "metronome", "ball", "colors", "countIn", "party"];

// Показват се на екрана на урока (звукът и метрономът вече си имат ключове там)
const CALM_TOGGLES = [
  { key: "ball", name: "Топче" },
  { key: "colors", name: "Оцветяване на нотата" },
  { key: "countIn", name: "Отброяване" },
  { key: "party", name: "Конфети и анимации" },
];

async function loadPrefs() {
  const saved = await state.api.get_prefs();
  for (const name of PREF_NAMES) {
    if (typeof saved[name] === "boolean") state[name] = saved[name];
  }
  applyPrefs();
}

function savePrefs() {
  const prefs = {};
  for (const name of PREF_NAMES) prefs[name] = state[name];
  state.api.save_prefs(prefs);
}

// Скриването е с CSS, така че свиренето си върви по същия начин
function applyPrefs() {
  document.body.classList.toggle("no-ball", !state.ball);
  document.body.classList.toggle("no-party", !state.party);
  if (master) master.gain.value = state.sound ? SOUND_ON_VOLUME : 0;
  if (metroBus) metroBus.gain.value = state.metronome ? 1 : 0; // спира веднага
}

function setPref(name, value) {
  state[name] = value;
  applyPrefs();
  savePrefs();
}

// „Без разсейване“: остава само звукът на барабана. „Включи всичко“ връща останалото.
function setCalm(calm) {
  for (const name of PREF_NAMES) {
    if (name !== "sound") state[name] = !calm;
  }
  if (!calm) state.sound = true;
  applyPrefs();
  savePrefs();
}

function calmHtml() {
  let html = "";
  for (const toggle of CALM_TOGGLES) {
    const checked = state[toggle.key] ? "checked" : "";
    html += `<label class="toggle"><input type="checkbox" data-pref="${toggle.key}" ${checked}> ${toggle.name}</label>`;
  }
  return `
    <div class="options">
      ${html}
      <button class="pill" data-calm="1">Без разсейване</button>
      <button class="back" data-calm="0">Включи всичко</button>
    </div>`;
}

function connectCalm() {
  for (const box of appEl.querySelectorAll("[data-pref]")) {
    box.onchange = () => {
      setPref(box.dataset.pref, box.checked);
      drawBig();
    };
  }
  for (const button of appEl.querySelectorAll("[data-calm]")) {
    button.onclick = () => {
      setCalm(button.dataset.calm === "1");
      for (const box of appEl.querySelectorAll("[data-pref]")) box.checked = state[box.dataset.pref];
      $("#metro").checked = state.metronome;
      $("#sound").checked = state.sound;
      drawBig();
    };
  }
}
