import random
import unittest

from songs.song_to_drums import METERS, also_possible, build_result, prepare

EIGHTH = 0.3  # 100 четвъртини в минута


def song(unit, length, pattern, bars=12):
    """pattern: {място в такта: [барабани]}; unit е едно място в секунди."""
    events = []
    for bar in range(bars):
        for place, voices in pattern.items():
            for voice in voices:
                events.append(((bar * length + place) * unit, voice))
    return events


def tracked(step, end):
    return [i * step for i in range(int(end / step) + 2)]


class MeterTest(unittest.TestCase):
    def check(self, pattern, length, meter, unit=EIGHTH, step=2 * EIGHTH):
        events = song(unit, length, pattern)
        result = build_result(events, tracked(step, events[-1][0]))
        self.assertEqual(result["meter"], meter)
        self.assertEqual(len(result["bars"]), 12)
        self.assertAlmostEqual(result["barTimes"][0], 0.0, places=2)
        return result

    def test_four_four(self):
        pattern = {i: ["hh"] for i in range(8)}
        for place, voice in ((0, "bd"), (2, "sd"), (4, "bd"), (5, "bd"), (6, "sd")):
            pattern[place] = ["hh", voice]
        self.check(pattern, 8, "4/4")

    def test_waltz(self):
        result = self.check({0: ["bd"], 2: ["sd"], 4: ["sd"]}, 6, "3/4")
        self.assertEqual(result["bars"][0], ["q:bd:", "q:sd:", "q:sd:"])

    def test_seven_eight(self):
        result = self.check({0: ["bd", "hh"], 1: ["hh"], 2: ["sd"], 3: ["hh"], 4: ["bd"], 5: ["hh"], 6: ["hh"]},
                            7, "7/8 (2+2+3)")
        self.assertEqual(result["tempo"], 100)
        self.assertEqual(len(result["bars"][0]), 7)

    def test_five_eight(self):
        self.check({0: ["bd"], 1: ["hh"], 2: ["sd"], 3: ["hh"], 4: ["hh"]}, 5, "5/8 (2+3)")

    def test_six_eight(self):
        pattern = {0: ["bd", "hh"], 1: ["hh"], 2: ["hh"], 3: ["sd", "hh"], 4: ["hh"], 5: ["hh"]}
        self.check(pattern, 6, "6/8 (3+3)", step=3 * EIGHTH)

    def test_chosen_meter_wins(self):
        events = song(EIGHTH, 6, {0: ["bd"], 2: ["sd"], 4: ["sd"]})
        result = build_result(events, tracked(0.6, events[-1][0]), "4/4")
        self.assertEqual((result["meter"], result["timeSignature"]), ("4/4", "4/4"))

    def test_every_meter_gives_full_bars(self):
        random.seed(1)
        events = sorted((random.randrange(200) * 0.15, random.choice(["bd", "sd", "hh"])) for _ in range(150))
        lengths = {"q": 1.0, "8": 0.5, "8d": 0.75, "16": 0.25, "t8": 1 / 3}
        for name, (ts, _) in METERS.items():
            num, den = [int(n) for n in ts.split("/")]
            for bar in build_result(events, tracked(0.6, 30), name)["bars"]:
                total = sum(lengths[word.split(":")[0]] for word in bar)
                self.assertAlmostEqual(total, num * 4 / den, msg=name)


    def test_eight_eight(self):
        pattern = {i: ["hh"] for i in range(8)}
        for place, voice in ((0, "bd"), (3, "sd"), (5, "bd")):
            pattern[place] = ["hh", voice]
        self.check(pattern, 8, "8/8 (3+2+3)")

    def test_blues_twelve_eight(self):
        pattern = {i: ["hh"] for i in range(12)}
        for place, voice in ((0, "bd"), (3, "sd"), (6, "bd"), (8, "bd"), (9, "sd")):
            pattern[place] = ["hh", voice]
        self.check(pattern, 12, "12/8 (3+3+3+3)", step=3 * EIGHTH)

    def test_same_sounding_meters_are_offered(self):
        events, beats = prepare(song(EIGHTH, 4, {0: ["bd"], 2: ["sd"]}), tracked(0.6, 15))[:2]
        self.assertEqual(also_possible(events, beats, "4/4"), "2/4")
        events, beats = prepare(song(EIGHTH, 6, {0: ["bd"], 1: ["hh"], 2: ["hh"], 3: ["sd"], 4: ["hh"], 5: ["hh"]}),
                                tracked(0.9, 22))[:2]
        self.assertEqual(also_possible(events, beats, "6/8 (3+3)"), "12/8 (3+3+3+3)")


if __name__ == "__main__":
    unittest.main()
