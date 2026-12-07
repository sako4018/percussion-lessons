import json
import unittest

import numpy as np

from practice_audio import Recorder, detect_onsets, find_latency, score

RATE = 44100


def make_audio(hit_times, seconds=4.0, volume=0.6, noise=0.002, decay=0.05):
    """Тих шум и върху него затихващи удари в дадените моменти."""
    random = np.random.RandomState(1)
    samples = random.normal(0, noise, int(seconds * RATE))
    for moment in hit_times:
        start = int(moment * RATE)
        length = min(int(0.5 * RATE), len(samples) - start)
        fade = np.exp(-np.arange(length) / (decay * RATE))
        samples[start:start + length] += random.uniform(-1, 1, length) * fade * volume
    return samples.astype(np.float32)


class OnsetTests(unittest.TestCase):
    def check(self, hits, **options):
        found = detect_onsets(make_audio(hits, **options), RATE)
        self.assertEqual(len(found), len(hits), found)
        for expected, real in zip(hits, found):
            self.assertAlmostEqual(expected, real, delta=0.008)

    def test_finds_hits(self):
        self.check([0.5, 1.0, 1.5, 2.25])

    def test_long_ringing_is_one_hit(self):
        self.check([0.5], decay=0.3)

    def test_fast_hits(self):
        self.check([0.5, 0.6, 0.7, 0.8], decay=0.025)

    def test_quiet_hits(self):
        self.check([0.5, 1.5], volume=0.08)

    def test_noise_only(self):
        self.check([])
        self.check([], noise=0.02)

    def test_empty(self):
        self.assertEqual(detect_onsets(np.zeros(0, dtype=np.float32), RATE), [])
        self.assertEqual(detect_onsets(np.zeros(RATE, dtype=np.float32), RATE), [])


class LatencyTests(unittest.TestCase):
    def test_median(self):
        clicks = [1.0 + 0.8 * i for i in range(8)]
        result = find_latency(clicks, [t + 0.1 for t in clicks])
        self.assertAlmostEqual(result["latency"], 0.1, places=3)
        self.assertEqual(result["count"], 8)
        json.dumps(result)

    def test_too_few(self):
        self.assertIn("error", find_latency([1.0, 2.0, 3.0, 4.0], [1.1]))
        self.assertIn("error", find_latency([], []))

    def test_uneven(self):
        clicks = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0]
        hits = [0.8, 2.3, 2.85, 4.4, 4.8, 6.35]
        self.assertIn("error", find_latency(clicks, hits))


class ScoreTests(unittest.TestCase):
    def test_perfect(self):
        result = score([1.0, 2.0], [1.01, 1.99])
        self.assertEqual((result["percent"], result["good"], result["average_ms"]), (100, 2, 10))
        json.dumps(result)

    def test_early_late_missed_extra(self):
        result = score([1.0, 2.0, 3.0], [0.92, 2.08, 2.5])
        self.assertEqual((result["early"], result["late"], result["missed"], result["extra"]), (1, 1, 1, 1))
        self.assertEqual(result["percent"], 25)

    def test_extra_lowers_percent(self):
        self.assertEqual(score([1.0, 2.0], [1.0, 1.5, 2.0])["percent"], 67)

    def test_one_to_one(self):
        result = score([1.0, 1.1], [1.09, 1.19])
        self.assertEqual((result["missed"], result["extra"]), (0, 0))
        result = score([1.0, 1.1], [1.05])
        self.assertEqual((result["missed"], result["extra"]), (1, 0))

    def test_count_in_hits_ignored(self):
        self.assertEqual(score([2.0], [0.5, 1.0, 2.0])["percent"], 100)

    def test_empty(self):
        self.assertEqual(score([], [1.0])["percent"], 0)
        self.assertEqual(score([1.0], [])["missed"], 1)


class RecorderTests(unittest.TestCase):
    def test_stop_without_start(self):
        recorder = Recorder()
        self.assertEqual(recorder.time(), 0.0)
        samples, rate = recorder.stop()
        self.assertEqual(len(samples), 0)


if __name__ == "__main__":
    unittest.main()
