"""Песен -> удари, времена и познат размер (JSON). Нотите прави build_result.

Пускане: .venv-songs/bin/python songs/song_to_drums.py ПЕСЕН ИЗХОД.json
Тежките библиотеки се зареждат вътре във функциите, за да може
build_result да се тества и без тях.
"""

import cmath
import json
import math
import subprocess
import sys
import tempfile
import traceback
from pathlib import Path

# rhythm.py е в горната папка
sys.path.append(str(Path(__file__).resolve().parent.parent))

from rhythm import quantize

BEATS_PER_BAR = 4  # времената в един такт при 4/4

# размерите, които разпознаваме: име (като в редактора) -> (размер, дялове)
METERS = {
    "2/4": ("2/4", None),
    "3/4": ("3/4", None),
    "4/4": ("4/4", None),
    "5/8 (2+3)": ("5/8", [2, 3]),
    "5/8 (3+2)": ("5/8", [3, 2]),
    "6/8 (3+3)": ("6/8", [3, 3]),
    "7/8 (2+2+3)": ("7/8", [2, 2, 3]),
    "7/8 (3+2+2)": ("7/8", [3, 2, 2]),
    "8/8 (3+2+3)": ("8/8", [3, 2, 3]),
    "9/8 (2+2+2+3)": ("9/8", [2, 2, 2, 3]),
    "9/8 (3+3+3)": ("9/8", [3, 3, 3]),
    "11/8 (2+2+3+2+2)": ("11/8", [2, 2, 3, 2, 2]),
    "12/8 (3+3+3+3)": ("12/8", [3, 3, 3, 3]),
}
# колко тежи всеки барабан, когато търсим какво се повтаря (хай-хетът е навсякъде)
WEIGHTS = {"bd": 1.0, "sd": 1.0, "tm": 0.5, "cy": 0.5, "hh": 0.25}
METER_MARGIN = 0.15  # толкова по-добре от 4/4 трябва да се повтаря друг размер
METER_REPEAT = 0.6   # и поне толкова да си прилича от такт на такт
PAD_FRAMES = 50    # ADTOF дава по 100 кадъра в секунда
MIN_TEMPO = 70     # извън тези граници темпото е хванато двойно или наполовина
MAX_TEMPO = 140
GOOD_FIT = 0.8     # колко точно трябва да лягат ударите, за да вярваме на напасването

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
    for _ in range(3 * BEATS_PER_BAR):
        beats.insert(0, beats[0] - length)
        beats.append(beats[-1] + length)
    return beats, length


def grid_fit(times, step):
    """Колко точно ударите лягат на решетка със стъпка step (0 до 1) и къде започва тя."""
    total = sum(cmath.exp(2j * math.pi * t / step) for t in times) / len(times)
    start = (cmath.phase(total) / (2 * math.pi) * step) % step
    return abs(total), start


def refine_beats(events, beat_times):
    """Напасва темпото по самите удари: librosa често хваща двойно темпо и малко неточно.

    Ако ударите не лягат на равна решетка (темпото се мени), остават времената от librosa.
    """
    gaps = sorted(beat_times[i + 1] - beat_times[i] for i in range(len(beat_times) - 1))
    tempo = 60 / gaps[len(gaps) // 2]
    halve = tempo > MAX_TEMPO
    if halve:
        tempo = tempo / 2
    elif tempo < MIN_TEMPO:
        tempo = tempo * 2

    times = [t for t, voice in events if voice in ("bd", "sd")]
    if len(times) >= 8:
        best = (0, 0, 0)
        # търсим близо до намереното (±4%), през 0.05 удара в минута
        for i in range(int(tempo * 0.96 * 20), int(tempo * 1.04 * 20) + 1):
            bpm = i / 20
            fit, start = grid_fit(times, 60 / bpm / 4)
            if fit > best[0]:
                best = (fit, bpm, start)
        fit, bpm, start = best
        if fit >= GOOD_FIT:
            length = 60 / bpm
            # коя от четирите шестнайсетини е времето: там, където пада най-много каса
            kicks = [t for t, voice in events if voice == "bd"] or times
            phases = [start + n * length / 4 for n in range(4)]
            phase = max(phases, key=lambda p: sum(
                1 for t in kicks if abs((t - p + length / 2) % length - length / 2) < length / 8))
            first = phase % length
            count = int((max(t for t, _ in events) - first) / length) + 2
            return [first + n * length for n in range(count)]

    if halve:
        return beat_times[::2]
    return beat_times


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


# ---------- Кой е размерът ----------

def split_beats(beats, parts):
    """Дели всяко време на равни части."""
    result = []
    for i in range(len(beats) - 1):
        length = (beats[i + 1] - beats[i]) / parts
        for n in range(parts):
            result.append(beats[i] + n * length)
    result.append(beats[-1])
    return result


def is_compound(events, beats):
    """Дели ли се времето на три (6/8, 9/8, 12/8). Шафълът не се брои: средната трета е празна."""
    middle = 0
    thirds = 0
    total = 0
    for i in range(len(beats) - 1):
        length = beats[i + 1] - beats[i]
        for time, _ in events:
            position = (time - beats[i]) / length
            if 0 <= position < 1:
                total += 1
                if abs(position - 1 / 3) < 0.06:
                    middle += 1
                    thirds += 1
                elif abs(position - 2 / 3) < 0.06:
                    thirds += 1
    return total > 0 and middle >= total * 0.15 and thirds >= total * 0.4


def make_slots(events, grid):
    """Кои барабани звучат на всяко място от решетката."""
    slots = [set() for _ in range(len(grid) - 1)]
    for time, voice in events:
        nearest = min(range(len(grid)), key=lambda i: abs(grid[i] - time))
        if nearest < len(slots):
            slots[nearest].add(voice)
    # без празното в началото и в края
    while slots and not slots[0]:
        slots.pop(0)
    while slots and not slots[-1]:
        slots.pop()
    return slots


def repeat_score(slots, lag):
    """Колко си прилича свиреното със себе си след lag места (0 до 1)."""
    same = 0
    total = 0
    for i in range(len(slots) - lag):
        same += sum(WEIGHTS[v] for v in slots[i] & slots[i + lag])
        total += sum(WEIGHTS[v] for v in slots[i] | slots[i + lag])
    return same / total if total else 0


def find_start(events, units, num, parts):
    """От кое време започва тактът и колко добре пасват дяловете. Връща (отместване, точки).

    units са времената на размера (четвъртини или осмини).
    """
    marks = [{} for _ in units]
    first = None
    for time, voice in sorted(events):
        nearest = min(range(len(units)), key=lambda i: abs(units[i] - time))
        if first is None:
            first = nearest
        marks[nearest][voice] = 1
    starts = [sum(parts[:n]) for n in range(len(parts))]
    bar_count = max(1, (len(units) - first) // num)
    best = None
    # първо пробваме от първия удар, за да спечели при равенство
    for shift in range(num):
        phase = (first + shift) % num
        points = 0
        for i, mark in enumerate(marks):
            place = (i - phase) % num
            if place == 0:
                points += 1.5 * mark.get("bd", 0) + mark.get("cy", 0)
            elif place in starts:
                points += max(mark.get("bd", 0), mark.get("sd", 0))
            else:
                points -= 0.25 * (mark.get("bd", 0) + mark.get("sd", 0))
        points = points / bar_count
        if best is None or points > best[1] + 0.000001:
            best = (phase, points)
    return best


def best_grouping(events, units, names):
    """Кой начин на деление на дялове пасва най-добре."""
    best = None
    for name in names:
        ts, parts = METERS[name]
        points = find_start(events, units, int(ts.split("/")[0]), parts)[1]
        if best is None or points > best[1]:
            best = (name, points)
    return best[0]


def three_or_six(events, eighths):
    """6 осмини в такт: 3/4 (ударения на 1, 3, 5) или 6/8 (на 1 и 4)."""
    six = find_start(events, eighths, 6, [3, 3])[1]
    three = find_start(events, eighths, 6, [2, 2, 2])[1]
    return "6/8 (3+3)" if six > three else "3/4"


def is_eight_eight(events, eighths):
    """8/8 (3+2+3): касата и малкият падат на 1, 4 и 6 осмина, а не на четвъртините."""
    phase = find_start(events, eighths, 8, [3, 2, 3])[0]
    hits = []
    first = None
    for time, voice in events:
        nearest = min(range(len(eighths)), key=lambda i: abs(eighths[i] - time))
        if first is None:
            first = nearest
        if voice in ("bd", "sd"):
            hits.append((nearest - phase) % 8)
    # тактът трябва да почва с песента, иначе е синкоп в 4/4
    if not hits or first % 8 != phase:
        return False
    inside = sum(1 for place in hits if place in (0, 3, 5))
    # малко излишни удари от разпознаването са нормални
    return (inside >= 0.85 * len(hits)
            and hits.count(3) >= hits.count(0) / 2 and hits.count(5) >= hits.count(0) / 2)


def also_possible(events, beats, meter):
    """Друг размер, който по барабаните звучи точно така (или None)."""
    if meter == "4/4" and repeat_score(make_slots(events, split_beats(beats, 4)), 8) >= 0.9:
        return "2/4"
    if meter == "6/8 (3+3)" and repeat_score(make_slots(events, split_beats(beats, 3)), 6) >= 0.9:
        return "12/8 (3+3+3+3)"
    return None


def detect_meter(events, beats):
    """Познава размера по това след колко време се повтаря свиреното.

    Връща (име, сигурен ли съм). 2/4 звучи като 4/4 и не се познава (виж also_possible).
    """
    if is_compound(events, beats):
        slots = make_slots(events, split_beats(beats, 3))
        two = repeat_score(slots, 6)
        three = repeat_score(slots, 9)
        four = repeat_score(slots, 12)
        if three > max(two, four) + METER_MARGIN:
            return "9/8 (3+3+3)", three >= METER_REPEAT
        # блус в 12/8: четирите времена заедно се повтарят точно, а по две — не съвсем
        if four > two + METER_MARGIN or (four >= 0.9 and four > two + 0.05):
            return "12/8 (3+3+3+3)", four >= METER_REPEAT
        return "6/8 (3+3)", two >= METER_REPEAT

    slots = make_slots(events, split_beats(beats, 4))  # шестнайсетини
    scores = {}
    for eighths in (8, 6, 5, 7, 9, 11):
        # трябват поне три такта, за да има какво да сравняваме
        if len(slots) >= 3 * eighths * 2:
            scores[eighths] = repeat_score(slots, eighths * 2)
    if not scores:
        return "4/4", False
    best = max(scores, key=lambda n: scores[n])
    four = scores.get(8, 0)
    if four >= METER_REPEAT and is_eight_eight(events, split_beats(beats, 2)):
        return "8/8 (3+2+3)", True
    if best == 8 or scores[best] < max(four + METER_MARGIN, METER_REPEAT):
        return "4/4", four >= METER_REPEAT

    eighths = split_beats(beats, 2)
    if best == 6:
        return three_or_six(events, eighths), True
    names = [name for name, (ts, _) in METERS.items() if ts == str(best) + "/8"]
    return best_grouping(events, eighths, names), True


def is_empty(bar):
    return all(word.endswith(":r") for word in bar)


def prepare(events, beat_times):
    """Проверява и подрежда ударите и напасва времената."""
    if not events:
        raise ValueError("Не открих барабани в песента.")
    if len(beat_times) < 2:
        raise ValueError("Не успях да намеря ритъма на песента.")
    events = sorted((float(t), v) for t, v in events)
    # при време, делено на три, напасването по шестнайсетини би объркало темпото
    beats = beat_times if is_compound(events, beat_times) else refine_beats(events, beat_times)
    beats, length = extend_beats(beats, events[0][0], events[-1][0])
    return events, beats, length


def build_result(events, beat_times, meter=None):
    """Удари [(секунди, "bd"), ...] и времена -> {"tempo", "bars", "barTimes", "meter", ...}.

    meter е име от METERS; без него се познава.
    """
    events, beats, length = prepare(events, beat_times)
    if meter is None:
        meter = detect_meter(events, beats)[0]
    ts, parts = METERS[meter]
    num, den = [int(n) for n in ts.split("/")]
    compound = is_compound(events, beats)

    # времената на размера: четвъртини или осмини
    if den == 4:
        units = beats
        quarter = length
    else:
        pulse = 3 if compound else 2
        units = split_beats(beats, pulse)
        quarter = 2 * length / pulse

    # режем така, че да започваме от "едно" и да имаме само цели тактове
    if meter == "4/4":
        start = find_downbeat(events, units, length)
    elif meter == "2/4":
        start = find_downbeat(events, units, length) % 2
    else:
        start = find_start(events, units, num, parts or [1] * num)[0]
    units = units[start:]
    count = (len(units) - 1) // num
    units = units[:count * num + 1]

    bars = quantize(events, units, num, 4 / den)
    bar_times = units[::num]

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
        "tempo": int(round(60 / quarter)),
        "meter": meter,
        "timeSignature": ts,
        "parts": parts,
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
        step("Намирам ритъма и размера…")
        beat_times = find_beats(wav_file)
    # нотите се пишат после, когато размерът е потвърден (виж build_result)
    ready_events, beats = prepare(events, beat_times)[:2]
    meter, sure = detect_meter(ready_events, beats)
    result = {"also": also_possible(ready_events, beats, meter),
              "events": events, "beats": beat_times, "meter": meter, "sure": sure,
              "meters": list(METERS)}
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
