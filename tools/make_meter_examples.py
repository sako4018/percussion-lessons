"""Прави примерни барабанни записи за всеки размер, за да се пробва „От песен“.

Пускане: .venv/bin/python tools/make_meter_examples.py
"""
import wave
from pathlib import Path

import numpy as np

RATE = 44100
BARS = 12
FOLDER = Path(__file__).resolve().parent.parent / "meter_examples"
random = np.random.default_rng(1)

# Всеки ред е едно място (осмина) от такта: K каса, S малък, "." само хай-хет
EXAMPLES = {
    "2/4": ("K . S .", 100),
    "3/4": ("K . S . S .", 100),
    "4/4": ("K . S . K K S .", 100),
    "5/8 (2+3)": ("K . S . .", 110),
    "5/8 (3+2)": ("K . . S .", 110),
    "6/8 (3+3)": ("K . . S . .", 110),
    "7/8 (2+2+3)": ("K . S . K . .", 110),
    "7/8 (3+2+2)": ("K . . S . K .", 110),
    "8/8 (3+2+3)": ("K . . S . K . .", 110),
    "9/8 (2+2+2+3)": ("K . S . K . S . .", 120),
    "9/8 (3+3+3)": ("K . . S . . K . .", 110),
    "11/8 (2+2+3+2+2)": ("K . S . K . . S . S .", 130),
    "12/8 (3+3+3+3)": ("K . . S . . K . K S . .", 110),
}


def envelope(seconds, fall):
    times = np.arange(int(seconds * RATE)) / RATE
    return times, np.exp(-times / fall)


def kick():
    times, fade = envelope(0.25, 0.08)
    pitch = 50 + 100 * np.exp(-times / 0.03)
    return 0.9 * np.sin(2 * np.pi * np.cumsum(pitch) / RATE) * fade


def snare():
    times, fade = envelope(0.2, 0.05)
    return 0.4 * random.uniform(-1, 1, len(times)) * fade + 0.4 * np.sin(2 * np.pi * 190 * times) * fade


def hihat():
    times, fade = envelope(0.08, 0.015)
    noise = np.diff(random.uniform(-1, 1, len(times) + 1))  # само високите честоти
    return 0.15 * noise * fade


def make(pattern, tempo):
    places = pattern.split()
    eighth = 60 / tempo / 2
    samples = np.zeros(int(RATE * (BARS * len(places) * eighth + 1)))
    for i in range(BARS * len(places)):
        place = places[i % len(places)]
        sounds = [hihat()]
        if place == "K":
            sounds.append(kick())
        if place == "S":
            sounds.append(snare())
        start = int(i * eighth * RATE)
        for sound in sounds:
            samples[start:start + len(sound)] += sound
    return np.clip(samples, -1, 1)


def file_name(meter):
    return meter.split()[0].replace("/", "-") + meter[len(meter.split()[0]):].replace("+", "_") + ".wav"


if __name__ == "__main__":
    FOLDER.mkdir(exist_ok=True)
    for meter, (pattern, tempo) in EXAMPLES.items():
        with wave.open(str(FOLDER / file_name(meter)), "wb") as out:
            out.setnchannels(1)
            out.setsampwidth(2)
            out.setframerate(RATE)
            out.writeframes((make(pattern, tempo) * 32000).astype(np.int16).tobytes())
        print(file_name(meter))
