"""Микрофонът: записва, намира ударите по барабана и ги сравнява с нотите.

Всички времена са в секунди от началото на записа.
"""
import time

import numpy as np

FRAME_SECONDS = 0.005   # силата на звука се мери на парченца от 5 ms
MIN_GAP = 0.06          # два удара не могат да са по-близо от това
MIN_LEVEL = 0.01        # по-тих звук никога не е удар
NOISE_TIMES = 5         # ударът е поне толкова пъти над шума в стаята
LOUD_PART = 0.1         # и поне такава част от най-силния удар
RISE_TIMES = 2          # и рязко по-силен от последните 30 ms (отзвукът само затихва)
LOOK_BACK = 6           # колко парченца назад гледаме (30 ms)

START_WAIT = 2.0        # колко да чакаме микрофона да тръгне

LATENCY_BEFORE = 0.25   # ударът за един клик се търси от толкова преди него
LATENCY_AFTER = 0.5     # до толкова след него
LATENCY_MIN_COUNT = 4
LATENCY_MAX_SPREAD = 0.08

GOOD = 0.05             # до 50 ms разлика ударът е точен
BEFORE_FIRST = 0.3      # ударите преди първата нота (при отброяването) не се броят
AFTER_LAST = 0.5


class Recorder:
    """Записва от микрофона, докато не се извика stop()."""

    def __init__(self):
        self._stream = None
        self._blocks = []
        self._rate = 44100
        self._frames = 0
        self._block_frames = 0
        self._block_time = 0.0

    def start(self):
        import sounddevice

        self._stream = sounddevice.InputStream(channels=1, dtype="float32", callback=self._add)
        self._rate = int(self._stream.samplerate)
        self._stream.start()
        # чакаме първото парче звук, за да е вярно времето още от началото
        deadline = time.monotonic() + START_WAIT
        while self._frames == 0:
            if time.monotonic() > deadline:
                self.stop()
                raise RuntimeError("няма звук от микрофона")
            time.sleep(0.01)

    def _add(self, data, frames, time_info, status):
        self._blocks.append(data[:, 0].copy())
        self._frames += frames
        self._block_frames = frames
        self._block_time = time.monotonic()

    def time(self):
        """Колко секунди е записано (плюс изминалото след последното парче)."""
        if self._frames == 0:
            return 0.0
        extra = 0.0
        if self._stream is not None:
            extra = min(time.monotonic() - self._block_time, self._block_frames / self._rate)
        return self._frames / self._rate + extra

    def stop(self):
        if self._stream is not None:
            self._stream.stop()
            self._stream.close()
            self._stream = None
        if self._blocks:
            samples = np.concatenate(self._blocks)
        else:
            samples = np.zeros(0, dtype=np.float32)
        return samples, self._rate


def detect_onsets(samples, rate):
    """Връща списък с моментите, в които започва удар."""
    size = int(rate * FRAME_SECONDS)
    if size == 0 or len(samples) < size:
        return []
    count = len(samples) // size
    frames = np.asarray(samples[:count * size], dtype=np.float64).reshape(count, size)
    frames = frames - np.mean(frames)
    levels = np.sqrt(np.mean(frames ** 2, axis=1))

    noise = np.percentile(levels, 20)
    threshold = max(MIN_LEVEL, noise * NOISE_TIMES, np.max(levels) * LOUD_PART)

    onsets = []
    for i in range(count):
        if levels[i] < threshold:
            continue
        # предишното парче не се гледа - ударът може да е започнал в него
        before = levels[max(0, i - LOOK_BACK):max(0, i - 1)]
        if len(before) > 0 and levels[i] < np.max(before) * RISE_TIMES:
            continue
        # точното начало: първата силна точка в това или предишното парче
        start = max(0, i - 1) * size
        piece = np.abs(frames.ravel()[start:(i + 1) * size])
        first = int(np.argmax(piece >= np.max(piece) * 0.3))
        moment = (start + first) / rate
        if onsets and moment - onsets[-1] < MIN_GAP:
            continue
        onsets.append(float(moment))
    return onsets


def find_latency(click_times, onsets):
    """Колко закъсняват ударите спрямо кликовете (средната стойност по средата)."""
    free = sorted(onsets)
    differences = []
    for click in sorted(click_times):
        near = [t for t in free if -LATENCY_BEFORE <= t - click <= LATENCY_AFTER]
        if not near:
            continue
        best = min(near, key=lambda t: abs(t - click))
        free.remove(best)
        differences.append(best - click)

    if len(differences) < LATENCY_MIN_COUNT:
        return {"error": "Чух твърде малко удари. Удряй заедно с всеки клик и опитай пак."}
    latency = float(np.median(differences))
    spread = float(np.median([abs(d - latency) for d in differences]))
    if spread > LATENCY_MAX_SPREAD:
        return {"error": "Ударите бяха много неравни. Опитай пак, точно заедно с кликовете."}
    return {"latency": round(latency, 4), "count": len(differences)}


def match(expected, onsets, tolerance):
    """Двойки (нота, удар) - всеки участва най-много веднъж.

    Търсим най-много двойки, а при равен брой - най-малка обща разлика.
    """
    rows = len(expected)
    columns = len(onsets)
    # best[i][j] = (брой двойки, минус общата разлика) за първите i ноти и j удара
    best = [[(0, 0.0)] * (columns + 1) for _ in range(rows + 1)]
    taken = [[False] * (columns + 1) for _ in range(rows + 1)]
    for i in range(1, rows + 1):
        for j in range(1, columns + 1):
            best[i][j] = max(best[i - 1][j], best[i][j - 1])
            difference = abs(onsets[j - 1] - expected[i - 1])
            if difference <= tolerance:
                count, error = best[i - 1][j - 1]
                with_pair = (count + 1, error - difference)
                if with_pair > best[i][j]:
                    best[i][j] = with_pair
                    taken[i][j] = True

    pairs = []
    i = rows
    j = columns
    while i > 0 and j > 0:
        if taken[i][j]:
            pairs.append((expected[i - 1], onsets[j - 1]))
            i -= 1
            j -= 1
        elif best[i][j] == best[i - 1][j]:
            i -= 1
        else:
            j -= 1
    return pairs


def score(expected_times, onsets, tolerance=0.12):
    """Оценка на изсвиреното. Точен удар носи цяла точка, ранен или късен - половин."""
    expected = sorted(float(t) for t in expected_times)
    hits = []
    if expected:
        first = expected[0] - BEFORE_FIRST
        last = expected[-1] + AFTER_LAST
        hits = sorted(float(t) for t in onsets if first <= t <= last)

    pairs = match(expected, hits, tolerance)
    good = 0
    early = 0
    late = 0
    total_error = 0.0
    for note, hit in pairs:
        difference = hit - note
        total_error += abs(difference)
        if difference < -GOOD:
            early += 1
        elif difference > GOOD:
            late += 1
        else:
            good += 1

    extra = len(hits) - len(pairs)
    percent = 0
    if expected:
        percent = int(round(100 * (good + 0.5 * (early + late)) / (len(expected) + extra)))
    average = 0
    if pairs:
        average = int(round(1000 * total_error / len(pairs)))
    return {
        "percent": percent,
        "total": len(expected),
        "good": good,
        "early": early,
        "late": late,
        "missed": len(expected) - len(pairs),
        "extra": extra,
        "average_ms": average,
    }
