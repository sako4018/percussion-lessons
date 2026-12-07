"""Песен -> ноти за барабани (JSON).

Пускане: .venv-songs/bin/python songs/song_to_drums.py ПЕСЕН ИЗХОД.json
Тежките библиотеки се зареждат вътре във функциите, за да може
build_result да се тества и без тях.
"""

import json
import subprocess
import sys
import tempfile
import traceback
from pathlib import Path

# rhythm.py е в горната папка
sys.path.append(str(Path(__file__).resolve().parent.parent))

from rhythm import quantize

BEATS_PER_BAR = 4  # приемаме, че размерът е 4/4
PAD_FRAMES = 50    # ADTOF дава по 100 кадъра в секунда

# номерата на ADTOF -> нашите имена на барабаните
VOICES = {35: "bd", 38: "sd", 47: "tm", 42: "hh", 49: "cy"}


def step(text):
    """Съобщение, което програмата показва, докато чака."""
    print("STEP: " + text, flush=True)


# ---------- Чиста логика (без тежки библиотеки) ----------

def extend_beats(beats, first, last):
    """Продължава времената назад и напред, за да покрият всички удари."""
    gaps = sorted(beats[i + 1] - beats[i] for i in range(len(beats) - 1))
    length = gaps[len(gaps) // 2]  # средната (медианната) дължина на едно време
    beats = list(beats)
    while beats[0] > first:
        beats.insert(0, beats[0] - length)
    while beats[-1] <= last:
        beats.append(beats[-1] + length)
    # по един такт запас от двете страни
    for _ in range(BEATS_PER_BAR):
        beats.insert(0, beats[0] - length)
        beats.append(beats[-1] + length)
    return beats, length


def find_downbeat(events, beats, length):
    """Кое време е "едно": каса на 1 и 3, соло барабан на 2 и 4, чинел на 1."""
    scores = [0] * BEATS_PER_BAR
    first_beat = None
    for time, voice in events:
        nearest = min(range(len(beats)), key=lambda i: abs(beats[i] - time))
        if first_beat is None:
            first_beat = nearest
        if abs(beats[nearest] - time) > 0.25 * length:
            continue
        for phase in range(BEATS_PER_BAR):
            place = (nearest - phase) % BEATS_PER_BAR
            if voice == "bd" and place in (0, 2):
                scores[phase] += 1
            if voice == "sd" and place in (1, 3):
                scores[phase] += 1
            if voice == "cy" and place == 0:
                scores[phase] += 1
    # при равенство: тактът започва с първия удар
    best = first_beat % BEATS_PER_BAR
    for phase in range(BEATS_PER_BAR):
        if scores[phase] > scores[best]:
            best = phase
    return best


def is_empty(bar):
    return all(word.endswith(":r") for word in bar)


def build_result(events, beat_times):
    """Удари [(секунди, "bd"), ...] и времена -> {"tempo", "bars", "barTimes"}."""
    if not events:
        raise ValueError("Не открих барабани в песента.")
    if len(beat_times) < 2:
        raise ValueError("Не успях да намеря ритъма на песента.")
    events = sorted(events)
    beats, length = extend_beats(beat_times, events[0][0], events[-1][0])

    # режем така, че да започваме от "едно" и да имаме само цели тактове
    beats = beats[find_downbeat(events, beats, length):]
    count = (len(beats) - 1) // BEATS_PER_BAR
    beats = beats[:count * BEATS_PER_BAR + 1]

    bars = quantize(events, beats, BEATS_PER_BAR)
    bar_times = beats[::BEATS_PER_BAR]

    # махаме празните тактове в началото и в края
    start = 0
    end = len(bars)
    while start < end and is_empty(bars[start]):
        start += 1
    while end > start and is_empty(bars[end - 1]):
        end -= 1
    if start == end:
        raise ValueError("Не открих барабани в песента.")

    return {
        "tempo": int(round(60 / length)),
        "bars": bars[start:end],
        "barTimes": [round(max(float(t), 0.0), 3) for t in bar_times[start:end + 1]],
    }


# ---------- Тежката работа ----------

def convert(source, target):
    """Прави WAV с вградения в macOS afconvert."""
    done = subprocess.run(
        ["/usr/bin/afconvert", "-f", "WAVE", "-d", "LEI16@44100", str(source), str(target)],
        capture_output=True)
    if done.returncode != 0:
        raise ValueError("Файлът не може да се прочете като песен.")


def separate_drums(wav_file, drums_file):
    """Отделя само барабаните с Demucs."""
    import soundfile
    import torch
    from demucs.apply import apply_model
    from demucs.pretrained import get_model

    data, rate = soundfile.read(str(wav_file), dtype="float32", always_2d=True)
    if len(data) < rate:
        raise ValueError("Песента е прекалено кратка.")
    wav = torch.from_numpy(data.T.copy())
    if wav.shape[0] == 1:
        wav = wav.repeat(2, 1)
    wav = wav[:2]

    model = get_model("htdemucs")  # първия път се тегли от интернет
    mean = wav.mean()
    std = wav.std() + 1e-8
    mix = ((wav - mean) / std)[None]

    devices = ["cpu"]
    if torch.backends.mps.is_available():
        devices.insert(0, "mps")  # графичният чип на Mac е по-бърз
    for device in devices:
        try:
            with torch.no_grad():
                sources = apply_model(model, mix, device=device, shifts=0)[0]
            break
        except Exception:
            if device == "cpu":
                raise
            print("mps не тръгна, минавам на cpu", flush=True)

    drums = sources[model.sources.index("drums")].cpu() * std + mean
    if drums.abs().max() < 0.01:
        raise ValueError("Не открих барабани в песента.")
    soundfile.write(str(drums_file), drums.numpy().T, model.samplerate, subtype="FLOAT")


def transcribe(drums_file):
    """ADTOF: кой барабан кога е ударен."""
    import torch
    import adtof_pytorch as adtof

    model = adtof.create_frame_rnn_model(adtof.calculate_n_bins())
    adtof.load_pytorch_weights(model, adtof.get_default_weights_path(), strict=True)
    model.eval()
    # половин секунда тишина отпред, иначе удар в самото начало се изпуска
    audio = adtof.load_audio_for_model(str(drums_file))
    silence = torch.zeros(1, PAD_FRAMES, audio.shape[2], audio.shape[3])
    with torch.no_grad():
        activations = model(torch.cat([silence, audio], dim=1)).numpy()
    picker = adtof.PeakPicker(thresholds=adtof.FRAME_RNN_THRESHOLDS, fps=100)
    peaks = picker.pick(activations, labels=adtof.LABELS_5)[0]

    events = []
    for number, times in peaks.items():
        for time in times:
            events.append((max(time - PAD_FRAMES / 100, 0.0), VOICES[number]))
    return sorted(events)


def find_beats(wav_file):
    """Кога са времената в песента."""
    import librosa

    audio, rate = librosa.load(str(wav_file), sr=22050, mono=True)
    _, beats = librosa.beat.beat_track(y=audio, sr=rate, units="time")
    return [float(t) for t in beats]


def process(source, output):
    with tempfile.TemporaryDirectory() as folder:
        wav_file = Path(folder) / "song.wav"
        drums_file = Path(folder) / "drums.wav"
        step("Подготвям песента…")
        convert(source, wav_file)
        step("Отделям барабаните (това отнема най-дълго)…")
        separate_drums(wav_file, drums_file)
        step("Разпознавам ударите…")
        events = transcribe(drums_file)
        step("Намирам ритъма и пиша нотите…")
        result = build_result(events, find_beats(wav_file))
    Path(output).write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")


def main():
    if len(sys.argv) != 3:
        print("Употреба: song_to_drums.py ПЕСЕН ИЗХОД.json")
        sys.exit(2)
    try:
        process(sys.argv[1], sys.argv[2])
    except ValueError as error:
        print(str(error), flush=True)
        sys.exit(1)
    except Exception as error:
        # подробностите първо, краткият ред накрая (програмата показва него)
        traceback.print_exc()
        sys.stderr.flush()
        print("Грешка: " + type(error).__name__ + ": " + str(error)[:150].replace("\n", " "), flush=True)
        sys.exit(1)


if __name__ == "__main__":
    main()
