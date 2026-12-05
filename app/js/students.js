// Учениците: екранът „Кой свири?“ и напредъкът на всеки ученик.
// Пази го Python (progress.db) в програмата или браузърът (browser-api.js) в сайта.

// Зарежда списъка с ученици. Връща името на последно избрания ученик (или null).
async function loadStudents() {
  const info = await state.api.get_students();
  state.students = info.students;
  return info.last;
}

// Дали има ученик с това име
function hasStudent(name) {
  for (const student of state.students) {
    if (student.name === name) return true;
  }
  return false;
}

// Избира ученик, зарежда неговите отметки и отваря уроците
async function selectStudent(name) {
  state.stars = await state.api.select_student(name);
  state.student = name;
  state.guest = false;
  openLessons();
}

// Влиза като гост: всички уроци, но отметките не се записват никъде
function enterAsGuest() {
  state.stars = {};
  state.student = null;
  state.guest = true;
  openLessons();
}

// Преначертава екрана с учениците след промяна (ново име, изтриване…)
async function refreshStudents(patch) {
  await loadStudents();
  go("students", patch);
}

/* ---------- Екран за вход ---------- */

// Намира ученик по име (без значение дали е с главни или малки букви)
function findStudent(name) {
  const wanted = name.trim().toLocaleLowerCase("bg");
  for (const student of state.students) {
    if (student.name.toLocaleLowerCase("bg") === wanted) return student;
  }
  return null;
}

function renderStudents() {
  let back = "";
  if (state.guest) {
    back = `<button class="back" data-back>‹ Обратно към уроците (гост)</button>`;
  } else if (state.student && hasStudent(state.student)) {
    back = `<button class="back" data-back>‹ Обратно към уроците на ${esc(state.student)}</button>`;
  }

  appEl.innerHTML = `
    ${back}
    <header class="hero">
      <h1>Въведи име</h1>
    </header>
    <form class="login-form" id="loginForm">
      <input class="name-input" id="nameInput" placeholder="Твоето име" maxlength="40" autocomplete="off">
      <button class="primary" type="submit">Влез</button>
    </form>
    <p class="error student-error">${esc(state.studentError)}</p>
    <div class="login-extra">
      <button class="pill" data-add>+ Добави нов</button>
      <button class="pill" data-guest>Влез като гост</button>
    </div>
    <p class="muted small login-hint">Като гост всички уроци са отворени, но отметките ✓ не се запазват.</p>`;

  if (back) $("[data-back]").onclick = () => openLessons();
  $("[data-guest]").onclick = enterAsGuest;

  // „Влез“: ученикът трябва вече да съществува
  $("#loginForm").onsubmit = event => {
    event.preventDefault();
    const name = $("#nameInput").value.trim();
    if (name === "") {
      go("students", { studentError: "Напиши името си." });
      return;
    }
    const student = findStudent(name);
    if (!student) {
      go("students", { studentError: "Няма ученик с това име. Натисни „Добави нов“." });
      return;
    }
    selectStudent(student.name);
  };

  // „Добави нов“: прави нов ученик в базата и влиза в него
  $("[data-add]").onclick = async () => {
    const name = $("#nameInput").value.trim();
    if (name !== "" && findStudent(name)) {
      go("students", { studentError: "Вече има ученик с това име. Натисни „Влез“." });
      return;
    }
    const error = await state.api.add_student(name);
    if (error) {
      go("students", { studentError: error });
      return;
    }
    await loadStudents();
    const added = findStudent(name);
    selectStudent(added ? added.name : name);
  };

  $("#nameInput").focus();
}
