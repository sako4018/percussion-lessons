import unittest

from rhythm import quantize

BEATS = [0, 1, 2, 3, 4]


def hits(*times):
    return [(t, "sd") for t in times]


class QuantizeTest(unittest.TestCase):
    def test_quarters(self):
        self.assertEqual(quantize(hits(0, 1.02, 1.97, 3), BEATS, 4),
                         [["q:sd:", "q:sd:", "q:sd:", "q:sd:"]])

    def test_rests_and_sixteenths(self):
        self.assertEqual(quantize(hits(0.5, 2, 2.25, 2.5, 2.75), BEATS, 4),
                         [["8:r", "8:sd:", "q:r", "16:sd:", "16:sd:", "16:sd:", "16:sd:", "q:r"]])

    def test_triplet(self):
        self.assertEqual(quantize(hits(0, 0.333, 0.667), [0, 1], 1),
                         [["t8:sd:", "t8:sd:", "t8:sd:"]])

    def test_late_hit_goes_to_next_beat_and_early_first_hit_stays(self):
        self.assertEqual(quantize(hits(-0.05, 0.96), [0, 1, 2], 2), [["q:sd:", "q:sd:"]])

    def test_two_voices_together_and_hands(self):
        self.assertEqual(quantize([(0, "bd"), (0, "hh")], [0, 1], 1), [["q:bd+hh:"]])
        self.assertEqual(quantize(hits(0, 0.5), [0, 1], 1, hands=True), [["8:sd:R", "8:sd:L"]])

    def test_eighth_beats(self):
        beats = [0, 1, 2, 3, 4, 5]
        self.assertEqual(quantize(hits(0, 2.5), beats, 5, beat_quarters=0.5),
                         [["8:sd:", "8:r", "16:r", "16:sd:", "8:r", "8:r"]])


if __name__ == "__main__":
    unittest.main()
