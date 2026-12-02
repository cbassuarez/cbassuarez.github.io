"""Small independent checks for the physical-reference calculations."""
import hashlib
import unittest
from analyze_reference import analyze, replay


def record():
    return {'epochOriginMs': 0, 'phases': [
        {'name': 'baseline', 'startMs': 0, 'endMs': 2000},
        {'name': 'load', 'startMs': 2000, 'endMs': 4000},
        {'name': 'recovery', 'startMs': 4000, 'endMs': 6000},
    ]}


def sample(start, end, watts):
    return {'_start_ms': start, '_end_ms': end,
            '_duration_s': (end - start) / 1000, 'cpu_power': watts}


class ReferenceCalculations(unittest.TestCase):
    def test_known_six_joule_contrast_and_excluded_transition(self):
        rows = [sample(0, 1000, 1), sample(1000, 2000, 1),
                sample(2000, 3000, 4), sample(3000, 4000, 4),
                sample(4000, 5000, 1), sample(5000, 6000, 1),
                sample(1900, 2100, 100)]
        result = analyze(record(), rows, 'fixture')
        load = result['phases'][1]
        self.assertEqual(load['samples'], 2)
        self.assertEqual(load['cpu_power']['integral_j'], 8)
        self.assertEqual(result['reference_contrasts']['cpu_power']['net_j_linear_bracketing_baseline'], 6)

    def test_drifting_idle_is_not_load_energy(self):
        rows = [sample(0, 2000, 2), sample(2000, 4000, 4), sample(4000, 6000, 6)]
        result = analyze(record(), rows, 'fixture')
        self.assertEqual(result['reference_contrasts']['cpu_power']['net_j_linear_bracketing_baseline'], 0)

    def test_negative_evidence_is_not_clamped(self):
        rows = [sample(0, 2000, 5), sample(2000, 4000, 4), sample(4000, 6000, 5)]
        result = analyze(record(), rows, 'fixture')
        self.assertEqual(result['reference_contrasts']['cpu_power']['net_j_linear_bracketing_baseline'], -2)

    def test_independent_hash_replay_accepts_and_rejects(self):
        suffix = hashlib.sha256(b'microwear/v6').digest()
        digest = suffix
        for _ in range(10):
            digest = hashlib.sha256(digest + suffix).digest()
        self.assertTrue(replay({'workload': {'rounds': 10, 'digest': digest.hex()}})['matches'])
        self.assertFalse(replay({'workload': {'rounds': 9, 'digest': digest.hex()}})['matches'])


if __name__ == '__main__':
    unittest.main()
