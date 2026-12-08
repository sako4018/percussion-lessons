import json
import tempfile
import unittest
from pathlib import Path

import main

OLD = [["q:bd:", "q:sd:", "q:bd:", "q:sd:"], ["8d:r", "16:sd:", "t8:sd:", "t8:r", "t8:sd:", "h:r"]]
NEW = [["w:r"], ["h:sd:R", "h:bd:"]]


class SongUpdateTest(unittest.TestCase):
    def setUp(self):
        # всичко е във временна папка, истинската база не се пипа
        self.folder = tempfile.TemporaryDirectory()
        self.saved = (main.DB_FILE, main.SQL_FILE, main.SONGS_FOLDER)
        folder = Path(self.folder.name)
        main.DB_FILE = folder / "progress.db"
        main.SQL_FILE = folder / "progress.sql"
        main.SONGS_FOLDER = folder / "my_songs"
        audio = folder / "song.mp3"
        audio.write_bytes(b"audio")
        self.api = main.Api()
        self.api._song_path = audio
        self.id = self.api.song_save({"name": "Песен", "tempo": 100, "bars": OLD, "barTimes": [0, 2.4, 4.8]})

    def tearDown(self):
        main.DB_FILE, main.SQL_FILE, main.SONGS_FOLDER = self.saved
        self.folder.cleanup()

    def test_only_the_notes_change(self):
        self.assertTrue(self.api.song_update(self.id, NEW))
        result = self.api.song_open(self.id)
        self.assertEqual(result["bars"], NEW)
        self.assertEqual(result["barTimes"], [0, 2.4, 4.8])
        self.assertEqual(result["tempo"], 100)
        self.assertEqual(result["name"], "Песен")
        self.assertIn(json.dumps(NEW), main.SQL_FILE.read_text(encoding="utf-8"))

    def test_bar_count_cannot_change(self):
        self.assertFalse(self.api.song_update(self.id, NEW[:1]))
        self.assertFalse(self.api.song_update(self.id, NEW + [["w:r"]]))
        self.assertEqual(self.api.song_open(self.id)["bars"], OLD)

    def test_missing_song(self):
        self.assertFalse(self.api.song_update(self.id + 1, NEW))


if __name__ == "__main__":
    unittest.main()
