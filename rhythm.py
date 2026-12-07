"""Превръща удари (време в секунди + кой барабан) в тактове с ноти като в lessons.json.

Ползва се и при записа от микрофона, и при песните.
"""

# Имената на нотите според дължината в шестнайсетини
SIXTEENTHS = {1: "16", 2: "8", 3: "8d", 4: "q"}


def note_word(duration, voices, hand):
    """Една нота като дума: "8:sd:R", "q:bd+hh:" или пауза "q:r"."""
    if not voices:
        return duration + ":r"
    return duration + ":" + "+".join(voices) + ":" + hand


def pick_grid(positions):
    """Дели ли се времето на 4 (шестнайсетини) или на 3 (триола) — което пасва по-добре."""
    errors = {}
    for grid in (4, 3):
        errors[grid] = 0
        for position in positions:
            errors[grid] += (position - round(position * grid) / grid) ** 2
    # триола само ако пасва осезаемо по-добре
    if errors[3] < errors[4] * 0.6:
        return 3
    return 4


def quantize(events, beat_times, beats_per_bar, beat_quarters=1.0, hands=False):
    """Връща списък от тактове, всеки такт е списък от думи.

    events        — [(време, "sd"), ...]
    beat_times    — кога започва всяко време; последното е краят на последното време
    beats_per_bar — колко времена има един такт
    beat_quarters — 1.0, ако времето е четвъртина; 0.5, ако е осмина (за размери /8)
    hands         — да се редуват ли R и L под нотите
    """
    beat_count = len(beat_times) - 1
    # кой удар в кое време попада
    inside = [[] for _ in range(beat_count)]
    for time, voice in events:
        for i in range(beat_count):
            length = beat_times[i + 1] - beat_times[i]
            position = (time - beat_times[i]) / length
            first_early = i == 0 and -0.2 < position < 0
            if 0 <= position < 1 or first_early:
                inside[i].append((max(position, 0), voice))
                break

    # решетката на всяко време и ударите по местата в нея
    grids = []
    for i in range(beat_count):
        if beat_quarters == 1.0:
            grids.append(pick_grid([p for p, _ in inside[i]]))
        else:
            grids.append(2)
    slots = [{} for _ in range(beat_count)]
    for i in range(beat_count):
        for position, voice in inside[i]:
            beat = i
            slot = round(position * grids[i])
            if slot >= grids[i]:  # закръглило се е към следващото време
                beat = i + 1
                slot = 0
            if beat >= beat_count:
                continue
            voices = slots[beat].setdefault(slot, [])
            if voice not in voices:
                voices.append(voice)

    hand = "R"
    bars = []
    for beat in range(beat_count):
        if beat % beats_per_bar == 0:
            bars.append([])
        grid = grids[beat]
        taken = sorted(slots[beat])
        # частите на времето: (начало, дължина, барабани)
        pieces = []
        if grid == 3 and any(slot != 0 for slot in taken):
            for slot in range(3):
                pieces.append(("t8", slots[beat].get(slot, [])))
        else:
            if grid == 3:
                grid = 4
            starts = taken if taken and taken[0] == 0 else [0] + taken
            for n, start in enumerate(starts):
                end = starts[n + 1] if n + 1 < len(starts) else grid
                size = end - start
                if beat_quarters == 1.0:
                    duration = SIXTEENTHS[size]
                else:
                    duration = "8" if size == 2 else "16"
                pieces.append((duration, slots[beat].get(start, [])))
        for duration, voices in pieces:
            words_hand = ""
            if hands and voices:
                words_hand = hand
                hand = "L" if hand == "R" else "R"
            bars[-1].append(note_word(duration, voices, words_hand))
    return bars
