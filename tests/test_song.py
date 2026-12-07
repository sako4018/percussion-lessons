import unittest

from songs.song_to_drums import build_result

# 100 удара в минута: едно време е 0.6 секунди
BEAT = 0.6


def beats(first, count):
    return [first + i * BEAT for i in range(count)]


def rock(start, bars):
    """Каса на 1 и 3, соло на 2 и 4."""
    events = []
    for i in range(bars * 4):
        events.append((start + i * BEAT, "bd" if i % 2 == 0 else "sd"))
    return events


BAR = ["q:bd:", "q:sd:", "q:bd:", "q:sd:"]


class BuildResultTest(unittest.TestCase):
    def test_simple(self):
        result = build_result(rock(0, 2), beats(0, 9))
        self.assertEqual(result["tempo"], 100)
        self.assertEqual(result["bars"], [BAR, BAR])
        self.assertEqual(result["barTimes"], [0.0, 2.4, 4.8])

    def test_beats_miss_the_start(self):
        result = build_result(rock(0, 3), beats(3 * BEAT, 8))
        self.assertEqual(result["bars"], [BAR, BAR, BAR])
        self.assertEqual(result["barTimes"][0], 0.0)

    def test_empty_bars_are_trimmed(self):
        result = build_result(rock(4.8, 2), beats(0, 30))
        self.assertEqual(result["bars"], [BAR, BAR])
        self.assertEqual(result["barTimes"], [4.8, 7.2, 9.6])

    def test_downbeat_is_not_the_first_beat(self):
        # librosa почва от второто време, а първият удар е на "едно"
        result = build_result(rock(1.8, 2), beats(0.6, 12))
        self.assertEqual(result["bars"], [BAR, BAR])
        self.assertEqual(result["barTimes"][0], 1.8)

    def test_no_drums(self):
        with self.assertRaises(ValueError):
            build_result([], beats(0, 9))

    def test_no_beats(self):
        with self.assertRaises(ValueError):
            build_result(rock(0, 1), [1.0])


if __name__ == "__main__":
    unittest.main()
