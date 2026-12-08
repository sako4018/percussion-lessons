"""Уроци по ударни инструменти — програма с прозорец.

Прозорецът е малък „браузър“ (pywebview), който показва страницата от папка app.
Тук е само Python частта: зарежда уроците и пази напредъка на всеки ученик в база данни.

Базата е SQLite — един файл progress.db до програмата, без сървър. Таблиците:
    students — учениците (id, име)
    done     — кой ученик кой пример е изсвирил докрай и кога (урок и пример се броят от 0)
    settings — общи настройки, засега само последно избраният ученик ("last")
    custom_lessons — уроците, направени с редактора (самият урок е текст във формат JSON)
    songs — запазените песни: име, файл в папка my_songs и разпознатите ноти (JSON)

След всяка промяна програмата сама записва и progress.sql — същите данни като файл за MySQL,
като „Export“ от phpMyAdmin. Ако искаш да ги видиш там: XAMPP → phpMyAdmin → Import → progress.sql.
"""
import base64
import json
import mimetypes
import shutil
import sqlite3
import subprocess
import tempfile
import threading
from datetime import datetime
from pathlib import Path

import webview

FOLDER = Path(__file__).resolve().parent
LESSONS_FILE = FOLDER / "app" / "lessons.json"
DB_FILE = FOLDER / "progress.db"
SQL_FILE = FOLDER / "progress.sql"  # копие на базата за phpMyAdmin (записва се само)
SQL_DATABASE = "percussion_lessons"  # името на базата при Import в phpMyAdmin
OLD_FILE = FOLDER / "progress.json"  # напредъкът от старата версия без база
OLD_NAME = "Без име"  # ученикът, който получава отметките от старата версия без ученици
# Напредъкът се пази по номер на урока. Готовите уроци са 0, 1, 2…, а моите започват от 1000,
# за да не се разместват тикчетата, когато се добави или изтрие урок.
CUSTOM_START = 1000

# Тук се пазят копия на запазените песни (не се качват в GitHub)
SONGS_FOLDER = FOLDER / "my_songs"

# Барабаните от комплекта (за уроците от песни). Малкият барабан "sd" си остава първи.
KIT_VOICES = {
    "bd": {"name": "Каса", "key": "f/4", "sound": "kick"},
    "hh": {"name": "Хай-хет", "key": "g/5/x2", "sound": "hihat"},
    "tm": {"name": "Том", "key": "e/5", "sound": "tom_high"},
    "cy": {"name": "Чинел", "key": "a/5/x2", "sound": "crash"},
}

# Песните се обработват от отделен Python (големите библиотеки са в .venv-songs)
SONG_PYTHON = FOLDER / ".venv-songs" / "bin" / "python"
SONG_SCRIPT = FOLDER / "songs" / "song_to_drums.py"


def connect():
    """Отваря базата и създава таблиците, ако ги няма (при първо пускане)."""
    db = sqlite3.connect(DB_FILE)
    db.execute("""
        CREATE TABLE IF NOT EXISTS students (
            id   INTEGER PRIMARY KEY,
            name TEXT NOT NULL UNIQUE
        )""")
    db.execute("""
        CREATE TABLE IF NOT EXISTS done (
            student_id INTEGER NOT NULL,
            lesson     INTEGER NOT NULL,
            example    INTEGER NOT NULL,
            done_at    TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
            PRIMARY KEY (student_id, lesson, example)
        )""")
    db.execute("""
        CREATE TABLE IF NOT EXISTS settings (
            key   TEXT PRIMARY KEY,
            value TEXT
        )""")
    # AUTOINCREMENT: номерът на изтрит урок не се дава втори път
    db.execute("""
        CREATE TABLE IF NOT EXISTS custom_lessons (
            id   INTEGER PRIMARY KEY AUTOINCREMENT,
            data TEXT NOT NULL
        )""")
    db.execute("""
        CREATE TABLE IF NOT EXISTS songs (
            id   INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            file TEXT NOT NULL,
            data TEXT NOT NULL
        )""")
    return db


def find_student(db, name):
    """Връща id на ученика или None, ако няма такъв."""
    row = db.execute("SELECT id FROM students WHERE name = ?", (name,)).fetchone()
    if row is None:
        return None
    return row[0]


def get_last(db):
    row = db.execute("SELECT value FROM settings WHERE key = 'last'").fetchone()
    if row is None:
        return None
    return row[0]


def set_last(db, name):
    db.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('last', ?)", (name,))


def add_done(db, student_id, stars):
    """Записва изсвирените примери. stars е {"урок/пример": true}. Вече записаните не се пипат."""
    for key in stars:
        lesson, example = key.split("/")
        db.execute(
            "INSERT OR IGNORE INTO done (student_id, lesson, example) VALUES (?, ?, ?)",
            (student_id, int(lesson), int(example)),
        )


def sql_text(value):
    """Текст в кавички за MySQL ('O'Neil' -> 'O''Neil'), а None -> NULL."""
    if value is None:
        return "NULL"
    return "'" + str(value).replace("\\", "\\\\").replace("'", "''") + "'"


def export_sql():
    """Записва цялата база в progress.sql във вида, в който phpMyAdmin прави Export."""
    db = connect()
    students = db.execute("SELECT id, name FROM students ORDER BY id").fetchall()
    done = db.execute(
        "SELECT student_id, lesson, example, done_at FROM done ORDER BY student_id, lesson, example"
    ).fetchall()
    settings = db.execute("SELECT key, value FROM settings ORDER BY key").fetchall()
    custom = db.execute("SELECT id, data FROM custom_lessons ORDER BY id").fetchall()
    songs = db.execute("SELECT id, name, file, data FROM songs ORDER BY id").fetchall()
    db.close()

    now = datetime.now().strftime("%d.%m.%Y в %H:%M")
    lines = [
        "-- Уроци по ударни инструменти — SQL Dump",
        "-- Записва се автоматично от програмата след всяка промяна. Не го редактирай на ръка.",
        "-- Време на генериране: " + now,
        "--",
        "-- Как се отваря в phpMyAdmin: пусни XAMPP (MySQL), отвори phpMyAdmin → Import → този файл.",
        "-- Базата `" + SQL_DATABASE + "` се създава сама; старите таблици в нея се заменят.",
        "",
        'SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";',
        "START TRANSACTION;",
        "SET NAMES utf8mb4;",
        "",
        "CREATE DATABASE IF NOT EXISTS `" + SQL_DATABASE + "` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;",
        "USE `" + SQL_DATABASE + "`;",
        "",
        "-- --------------------------------------------------------",
        "-- Структура на таблица `students` — учениците",
        "",
        "DROP TABLE IF EXISTS `students`;",
        "CREATE TABLE `students` (",
        "  `id` int(11) NOT NULL,",
        "  `name` varchar(100) NOT NULL,",
        "  PRIMARY KEY (`id`),",
        "  UNIQUE KEY `name` (`name`)",
        ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;",
        "",
    ]
    if students:
        lines.append("INSERT INTO `students` (`id`, `name`) VALUES")
        rows = []
        for student_id, name in students:
            rows.append("(" + str(student_id) + ", " + sql_text(name) + ")")
        lines.append(",\n".join(rows) + ";")
        lines.append("")

    lines += [
        "-- --------------------------------------------------------",
        "-- Структура на таблица `done` — кой ученик кой пример е изсвирил докрай и кога",
        "-- (урок и пример се броят от 0: lesson 0, example 0 = урок 1, пример 1)",
        "",
        "DROP TABLE IF EXISTS `done`;",
        "CREATE TABLE `done` (",
        "  `student_id` int(11) NOT NULL,",
        "  `lesson` int(11) NOT NULL,",
        "  `example` int(11) NOT NULL,",
        "  `done_at` datetime NOT NULL,",
        "  PRIMARY KEY (`student_id`, `lesson`, `example`)",
        ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;",
        "",
    ]
    if done:
        lines.append("INSERT INTO `done` (`student_id`, `lesson`, `example`, `done_at`) VALUES")
        rows = []
        for student_id, lesson, example, done_at in done:
            rows.append("(" + str(student_id) + ", " + str(lesson) + ", " + str(example) + ", " + sql_text(done_at) + ")")
        lines.append(",\n".join(rows) + ";")
        lines.append("")

    lines += [
        "-- --------------------------------------------------------",
        "-- Структура на таблица `settings` — последно избраният ученик",
        "",
        "DROP TABLE IF EXISTS `settings`;",
        "CREATE TABLE `settings` (",
        "  `key` varchar(50) NOT NULL,",
        "  `value` varchar(500) DEFAULT NULL,",
        "  PRIMARY KEY (`key`)",
        ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;",
        "",
    ]
    if settings:
        lines.append("INSERT INTO `settings` (`key`, `value`) VALUES")
        rows = []
        for key, value in settings:
            rows.append("(" + sql_text(key) + ", " + sql_text(value) + ")")
        lines.append(",\n".join(rows) + ";")
        lines.append("")

    lines += [
        "-- --------------------------------------------------------",
        "-- Структура на таблица `custom_lessons` — уроците, направени с редактора",
        "",
        "DROP TABLE IF EXISTS `custom_lessons`;",
        "CREATE TABLE `custom_lessons` (",
        "  `id` int(11) NOT NULL,",
        "  `data` text NOT NULL,",
        "  PRIMARY KEY (`id`)",
        ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;",
        "",
    ]
    if custom:
        lines.append("INSERT INTO `custom_lessons` (`id`, `data`) VALUES")
        rows = []
        for lesson_id, data in custom:
            rows.append("(" + str(lesson_id) + ", " + sql_text(data) + ")")
        lines.append(",\n".join(rows) + ";")
        lines.append("")

    lines += [
        "-- --------------------------------------------------------",
        "-- Структура на таблица `songs` — запазените песни (самите файлове са в папка my_songs)",
        "",
        "DROP TABLE IF EXISTS `songs`;",
        "CREATE TABLE `songs` (",
        "  `id` int(11) NOT NULL,",
        "  `name` varchar(255) NOT NULL,",
        "  `file` varchar(255) NOT NULL,",
        "  `data` mediumtext NOT NULL,",
        "  PRIMARY KEY (`id`)",
        ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;",
        "",
    ]
    if songs:
        lines.append("INSERT INTO `songs` (`id`, `name`, `file`, `data`) VALUES")
        rows = []
        for song_id, name, file, data in songs:
            rows.append("(" + str(song_id) + ", " + sql_text(name) + ", " + sql_text(file) + ", " + sql_text(data) + ")")
        lines.append(",\n".join(rows) + ";")
        lines.append("")

    lines.append("COMMIT;")
    SQL_FILE.write_text("\n".join(lines) + "\n", encoding="utf-8")


def import_old_file():
    """Прехвърля progress.json от старата версия в базата (само ако базата още я няма)."""
    if DB_FILE.exists() or not OLD_FILE.exists():
        return
    try:
        data = json.loads(OLD_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return

    # най-старата версия пазеше само {"урок/пример": true}, без ученици
    if "students" not in data:
        data = {"last": OLD_NAME, "students": {OLD_NAME: data}} if data else {"students": {}}

    with connect() as db:
        for name in data["students"]:
            cursor = db.execute("INSERT INTO students (name) VALUES (?)", (name,))
            add_done(db, cursor.lastrowid, data["students"][name])
        if data.get("last"):
            set_last(db, data["last"])


def get_latency():
    """Закъснението на микрофона в секунди (от калибрирането)."""
    with connect() as db:
        row = db.execute("SELECT value FROM settings WHERE key = 'latency'").fetchone()
    if row is None:
        return 0.0
    return float(row[0])


class Api:
    """Функциите тук могат да се викат от JavaScript през window.pywebview.api.
    Всяка функция отваря базата наново — pywebview може да ги вика от различни нишки."""

    def __init__(self):
        # с долна черта, за да не ги вижда JavaScript
        self._recorder = None
        self._song_path = None
        self._song = {"state": "idle", "message": "", "result": None}

    # ---------- Ключовете (метроном, топче…) ----------

    def get_prefs(self):
        with connect() as db:
            row = db.execute("SELECT value FROM settings WHERE key = 'prefs'").fetchone()
        if row is None:
            return {}
        return json.loads(row[0])

    def save_prefs(self, prefs):
        with connect() as db:
            db.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('prefs', ?)", (json.dumps(prefs),))
        export_sql()

    # ---------- Микрофон ----------

    def mic_start(self):
        """Пуска записа. Връща празен текст или текст с грешка."""
        try:
            import practice_audio
            self.mic_cancel()
            self._recorder = practice_audio.Recorder()
            self._recorder.start()
        except Exception as error:
            self._recorder = None
            return "Микрофонът не тръгна: " + str(error)
        return ""

    def mic_time(self):
        """Колко секунди е записано досега."""
        if self._recorder is None:
            return 0.0
        return self._recorder.time()

    def mic_cancel(self):
        if self._recorder is not None:
            self._recorder.stop()
            self._recorder = None

    def _mic_onsets(self):
        """Спира записа и връща кога са ударите (секунди от началото на записа)."""
        import practice_audio
        if self._recorder is None:
            return []
        samples, rate = self._recorder.stop()
        self._recorder = None
        return practice_audio.detect_onsets(samples, rate)

    def mic_calibrate(self, click_times):
        """Ученикът е удрял заедно с кликовете: намира закъснението и го запомня."""
        import practice_audio
        result = practice_audio.find_latency(click_times, self._mic_onsets())
        if "latency" in result:
            with connect() as db:
                db.execute("INSERT OR REPLACE INTO settings (key, value) VALUES ('latency', ?)",
                           (str(result["latency"]),))
            export_sql()
        return result

    def mic_stop_score(self, expected_times):
        """expected_times — кога е трябвало да има удар (секунди от началото на записа)."""
        import practice_audio
        latency = get_latency()
        onsets = [t - latency for t in self._mic_onsets()]
        return practice_audio.score(expected_times, onsets)

    def mic_stop_transcribe(self, first_beat_time, beat_seconds, beats_per_bar, beat_quarters, bars):
        """Превръща изсвиреното под метроном в тактове с ноти."""
        from rhythm import quantize
        latency = get_latency()
        onsets = [t - latency for t in self._mic_onsets()]
        if not onsets:
            return {"error": "Не чух нито един удар."}
        beat_times = [first_beat_time + i * beat_seconds for i in range(beats_per_bar * bars + 1)]
        events = [(t, "sd") for t in onsets]
        return {"bars": quantize(events, beat_times, beats_per_bar, beat_quarters, hands=True)}

    # ---------- Песни ----------

    def song_status(self):
        return {"ready": SONG_PYTHON.exists()}

    def song_choose(self):
        """Прозорец за избор на песен. Връща името на файла или null."""
        chosen = webview.windows[0].create_file_dialog(
            webview.FileDialog.OPEN, file_types=("Песни (*.mp3;*.m4a;*.wav;*.aif;*.aiff;*.flac)",))
        if not chosen:
            return None
        self._song_path = Path(chosen[0])
        return self._song_path.name

    def song_start(self):
        """Започва разпознаването на барабаните на заден фон."""
        if self._song_path is None or self._song["state"] == "working":
            return
        self._song = {"state": "working", "message": "Подготвям песента…", "result": None}
        threading.Thread(target=self._song_work, args=(self._song_path,), daemon=True).start()

    def _song_work(self, path):
        try:
            with tempfile.TemporaryDirectory() as folder:
                output = Path(folder) / "drums.json"
                process = subprocess.Popen(
                    [str(SONG_PYTHON), str(SONG_SCRIPT), str(path), str(output)],
                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
                last_line = ""
                for line in process.stdout:
                    if line.startswith("STEP: "):
                        self._song["message"] = line[6:].strip()
                    elif line.strip():
                        last_line = line.strip()
                if process.wait() != 0:
                    raise RuntimeError(last_line or "неизвестна грешка")
                result = json.loads(output.read_text(encoding="utf-8"))
            result["name"] = path.stem
            self._song = {"state": "done", "message": "", "result": result}
        except Exception as error:
            self._song = {"state": "error", "message": str(error), "result": None}

    def song_progress(self):
        """Докъде е стигнало разпознаването. Ударите си остават тук, към екрана отива само размерът."""
        result = self._song["result"]
        if result is not None:
            result = {key: result[key] for key in ("name", "meter", "sure", "meters", "also")}
        return {"state": self._song["state"], "message": self._song["message"], "result": result}

    def song_write(self, meter):
        """Втората стъпка: пише нотите в избрания размер."""
        from songs.song_to_drums import build_result

        found = self._song["result"]
        if found is None:
            return {"error": "Първо разпознай песента."}
        try:
            result = build_result(found["events"], found["beats"], meter)
        except ValueError as error:
            return {"error": str(error)}
        result["name"] = found["name"]
        return result

    def song_save(self, result):
        """Копира песента в my_songs и записва нотите. Връща номера ѝ или null."""
        if self._song_path is None or not self._song_path.exists():
            return None
        keys = ("tempo", "bars", "barTimes", "meter", "timeSignature", "parts")
        data = json.dumps({key: result.get(key) for key in keys}, ensure_ascii=False)
        SONGS_FOLDER.mkdir(exist_ok=True)
        with connect() as db:
            song_id = db.execute("INSERT INTO songs (name, file, data) VALUES (?, '', ?)",
                                 (result["name"], data)).lastrowid
            file = str(song_id) + self._song_path.suffix.lower()
            shutil.copyfile(self._song_path, SONGS_FOLDER / file)  # при грешка записът се отменя
            db.execute("UPDATE songs SET file = ? WHERE id = ?", (file, song_id))
        export_sql()
        return song_id

    def song_list(self):
        with connect() as db:
            rows = db.execute("SELECT id, name FROM songs ORDER BY id").fetchall()
        songs = []
        for song_id, name in rows:
            songs.append({"id": song_id, "name": name})
        return songs

    def song_open(self, song_id):
        """Отваря запазена песен: връща нотите ѝ или null, ако файлът го няма."""
        with connect() as db:
            row = db.execute("SELECT name, file, data FROM songs WHERE id = ?", (song_id,)).fetchone()
        if row is None or not (SONGS_FOLDER / row[1]).is_file():
            return None
        self._song_path = SONGS_FOLDER / row[1]
        result = json.loads(row[2])
        result["name"] = row[0]
        result["id"] = song_id
        return result

    def song_update(self, song_id, bars):
        """Записва поправените ноти. Броят тактове трябва да е същият (вързани са с barTimes)."""
        with connect() as db:
            row = db.execute("SELECT data FROM songs WHERE id = ?", (song_id,)).fetchone()
            if row is None:
                return False
            data = json.loads(row[0])
            if len(bars) != len(data["bars"]):
                return False
            data["bars"] = bars
            db.execute("UPDATE songs SET data = ? WHERE id = ?",
                       (json.dumps(data, ensure_ascii=False), song_id))
        export_sql()
        return True

    def song_delete(self, song_id):
        with connect() as db:
            row = db.execute("SELECT file FROM songs WHERE id = ?", (song_id,)).fetchone()
            if row is None:
                return
            db.execute("DELETE FROM songs WHERE id = ?", (song_id,))
        if row[0]:
            (SONGS_FOLDER / row[0]).unlink(missing_ok=True)
        export_sql()

    def song_audio(self):
        """Самата песен като data: адрес, за да я свири страницата."""
        if self._song_path is None:
            return None
        kind = mimetypes.guess_type(self._song_path.name)[0] or "audio/mpeg"
        text = base64.b64encode(self._song_path.read_bytes()).decode("ascii")
        return "data:" + kind + ";base64," + text

    def get_lessons(self):
        """Готовите уроци от lessons.json, а след тях — моите уроци от базата."""
        text = LESSONS_FILE.read_text(encoding="utf-8")
        data = json.loads(text)
        with connect() as db:
            rows = db.execute("SELECT id, data FROM custom_lessons ORDER BY id").fetchall()
        data["instruments"][0]["voices"].update(KIT_VOICES)
        for lesson_id, lesson_text in rows:
            lesson = json.loads(lesson_text)
            lesson["customId"] = lesson_id
            lesson["progressId"] = CUSTOM_START + lesson_id
            data["instruments"][0]["lessons"].append(lesson)
        return data

    def save_lesson(self, lesson_id, lesson):
        """Записва мой урок. lesson_id е None за нов урок. Връща номера му."""
        text = json.dumps(lesson, ensure_ascii=False)
        with connect() as db:
            if lesson_id is None:
                lesson_id = db.execute("INSERT INTO custom_lessons (data) VALUES (?)", (text,)).lastrowid
            else:
                old = db.execute("SELECT data FROM custom_lessons WHERE id = ?", (lesson_id,)).fetchone()
                db.execute("UPDATE custom_lessons SET data = ? WHERE id = ?", (text, lesson_id))
                # при сменени ноти старите тикчета вече не важат
                if old is not None and json.loads(old[0])["examples"] != lesson["examples"]:
                    db.execute("DELETE FROM done WHERE lesson = ?", (CUSTOM_START + lesson_id,))
        export_sql()
        return lesson_id

    def delete_lesson(self, lesson_id):
        with connect() as db:
            db.execute("DELETE FROM custom_lessons WHERE id = ?", (lesson_id,))
            db.execute("DELETE FROM done WHERE lesson = ?", (CUSTOM_START + lesson_id,))
        export_sql()

    def get_students(self):
        """Списък с учениците (име и брой изсвирени примери) и последно избрания."""
        with connect() as db:
            rows = db.execute("""
                SELECT students.name, COUNT(done.lesson)
                FROM students LEFT JOIN done ON done.student_id = students.id
                GROUP BY students.id
                ORDER BY students.id""").fetchall()
            students = []
            for name, count in rows:
                students.append({"name": name, "done": count})
            return {"students": students, "last": get_last(db)}

    def add_student(self, name):
        """Добавя ученик. Връща текст с грешка или празен текст, ако е наред."""
        name = name.strip()
        if name == "":
            return "Напиши име."
        with connect() as db:
            if find_student(db, name) is not None:
                return "Вече има ученик с това име."
            db.execute("INSERT INTO students (name) VALUES (?)", (name,))
        export_sql()
        return ""

    def rename_student(self, old_name, new_name):
        """Преименува ученик. Връща текст с грешка или празен текст, ако е наред."""
        new_name = new_name.strip()
        if new_name == "":
            return "Напиши име."
        if new_name == old_name:
            return ""
        with connect() as db:
            if find_student(db, new_name) is not None:
                return "Вече има ученик с това име."
            db.execute("UPDATE students SET name = ? WHERE name = ?", (new_name, old_name))
            if get_last(db) == old_name:
                set_last(db, new_name)
        export_sql()
        return ""

    def delete_student(self, name):
        with connect() as db:
            student_id = find_student(db, name)
            if student_id is None:
                return
            db.execute("DELETE FROM done WHERE student_id = ?", (student_id,))
            db.execute("DELETE FROM students WHERE id = ?", (student_id,))
            if get_last(db) == name:
                db.execute("DELETE FROM settings WHERE key = 'last'")
        export_sql()

    def select_student(self, name):
        """Запомня ученика като последно избран и връща неговия напредък: {"урок/пример": true}."""
        with connect() as db:
            student_id = find_student(db, name)
            if student_id is None:
                return {}
            set_last(db, name)
            stars = {}
            for lesson, example in db.execute(
                "SELECT lesson, example FROM done WHERE student_id = ?", (student_id,)
            ):
                stars[str(lesson) + "/" + str(example)] = True
        export_sql()
        return stars

    def save_progress(self, name, stars):
        with connect() as db:
            student_id = find_student(db, name)
            if student_id is not None:
                add_done(db, student_id, stars)
        export_sql()


def main():
    import_old_file()
    export_sql()  # файлът да го има още от първото пускане
    webview.create_window(
        "Уроци по ударни инструменти",
        str(FOLDER / "app" / "index.html"),
        js_api=Api(),
        width=1200,
        height=860,
        min_size=(900, 650),
    )
    webview.start(http_server=True)


if __name__ == "__main__":
    main()
