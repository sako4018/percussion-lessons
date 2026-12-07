#!/bin/sh
# Прави наново .venv-songs с библиотеките за песните (само за този проект).
set -e
cd "$(dirname "$0")/.."

PYTHON="${PYTHON:-$HOME/.local/bin/python3.11}"
[ -x "$PYTHON" ] || PYTHON=python3.11

"$PYTHON" -m venv --clear .venv-songs
.venv-songs/bin/pip install --upgrade pip
.venv-songs/bin/pip install -r songs/requirements.txt
# ADTOF: лиценз CC BY-NC-SA 4.0 (само за нетърговска употреба)
.venv-songs/bin/pip install --no-deps "git+https://github.com/xavriley/ADTOF-pytorch@85c192e78f716ea0b111cc8a5ee4a8f6a3a4f8a9"
# сваляме модела на Demucs отсега, за да не чака първата песен
.venv-songs/bin/python -c "from demucs.pretrained import get_model; get_model('htdemucs')"
echo "Готово."
