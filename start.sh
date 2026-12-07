#!/bin/zsh
# Стартира програмата. При първо пускане сама си инсталира каквото трябва (иска интернет).
cd "$(dirname "$0")"

# инсталира и когато requirements.txt е сменен след последното инсталиране
if [ ! -x .venv/bin/python ] || [ ! -f .venv/.installed ] || [ requirements.txt -nt .venv/.installed ]; then
  [ -x .venv/bin/python ] || python3 -m venv .venv
  .venv/bin/pip install --upgrade pip
  .venv/bin/pip install -r requirements.txt && touch .venv/.installed
fi

exec .venv/bin/python main.py
