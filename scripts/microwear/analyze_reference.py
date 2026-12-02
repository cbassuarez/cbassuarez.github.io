#!/usr/bin/env python3
"""Align passive IOReport samples with exported browser phase records.

Example: python3 scripts/microwear/analyze_reference.py --trace trace.jsonl \
  --records run-1.json run-2.json run-3.json --output summary.json

The bracketing-baseline subtraction is a reference contrast, not a
calibration for other visitors and not an estimate of device-life loss.
"""
import argparse
import datetime as dt
import hashlib
import json
import statistics
from pathlib import Path

POWER_FIELDS = ('cpu_power', 'chip_power', 'gpu_power', 'sys_power')


def epoch_ms(iso):
    return dt.datetime.fromisoformat(iso.replace('Z', '+00:00')).timestamp() * 1000


def finite_values(samples, field):
    return [(s[field], s['_duration_s']) for s in samples
            if isinstance(s.get(field), (float, int)) and not isinstance(s.get(field), bool)]


def summarize(samples):
    result = {'samples': len(samples), 'covered_s': sum(s['_duration_s'] for s in samples)}
    for field in POWER_FIELDS + ('cpu_temp_c', 'gpu_temp_c'):
        pairs = finite_values(samples, field)
        if pairs:
            seconds = sum(duration for _, duration in pairs)
            result[field] = {
                'mean': sum(value * duration for value, duration in pairs) / seconds,
                'min': min(value for value, _ in pairs),
                'max': max(value for value, _ in pairs),
                'covered_s': seconds,
            }
            if field in POWER_FIELDS:
                result[field]['integral_j'] = sum(value * duration for value, duration in pairs)
    return result


def canonical_phases(record):
    origin = record['epochOriginMs']
    raw = record['phases']
    if isinstance(raw, dict):
        raw = [dict(value, name=name) for name, value in raw.items()]
    result = []
    for phase in raw:
        name = phase.get('name', phase.get('phase'))
        start = phase.get('startMs')
        end = phase.get('endMs')
        if start is None or end is None:
            raise ValueError(f'phase {name} needs startMs/endMs offsets')
        result.append({'name': name, 'start_epoch_ms': origin + start,
                       'end_epoch_ms': origin + end})
    return result


def replay(record):
    work = record.get('workload', record.get('work', record))
    count = work.get('rounds')
    expected = work.get('digest')
    if count is None or expected is None:
        return {'available': False, 'reason': 'rounds/digest absent from record'}
    if not isinstance(count, int) or count < 0:
        raise ValueError('invalid round count')
    suffix = hashlib.sha256(b'microwear/v6').digest()
    digest = suffix
    for _ in range(count):
        digest = hashlib.sha256(digest + suffix).digest()
    return {'available': True, 'rounds': count, 'replayed_digest': digest.hex(),
            'recorded_digest': expected, 'matches': digest.hex() == expected}


def analyze(record, samples, filename):
    phases = canonical_phases(record)
    result = {'record': filename, 'phases': [], 'chain_replay': replay(record)}
    selected = {}
    for phase in phases:
        # Retain only complete telemetry intervals inside a phase. Never assign
        # a sample spanning idle/load or load/recovery to either condition.
        rows = [sample for sample in samples
                if sample['_start_ms'] >= phase['start_epoch_ms']
                and sample['_end_ms'] <= phase['end_epoch_ms']]
        selected[phase['name']] = rows
        result['phases'].append(dict(phase, **summarize(rows)))
    by_name = {phase['name']: phase for phase in result['phases']}
    idle, load, recovery = (by_name.get(name) for name in ('baseline', 'load', 'recovery'))
    contrasts = {}
    if idle and load and recovery:
        for field in POWER_FIELDS:
            if not all(field in phase for phase in (idle, load, recovery)):
                continue
            p0, p1 = idle[field]['mean'], recovery[field]['mean']
            t0 = (idle['start_epoch_ms'] + idle['end_epoch_ms']) / 2
            t1 = (recovery['start_epoch_ms'] + recovery['end_epoch_ms']) / 2
            net = 0.0
            for sample in selected['load']:
                if sample.get(field) is None:
                    continue
                midpoint = (sample['_start_ms'] + sample['_end_ms']) / 2
                baseline = p0 + (p1 - p0) * (midpoint - t0) / (t1 - t0)
                net += (sample[field] - baseline) * sample['_duration_s']
            load_energy = load[field]['integral_j']
            duration = load[field]['covered_s']
            contrasts[field] = {
                'load_minus_baseline_w': load[field]['mean'] - p0,
                'load_minus_recovery_w': load[field]['mean'] - p1,
                'net_j_linear_bracketing_baseline': net,
                'net_j_baseline_only': load_energy - p0 * duration,
                'net_j_recovery_only': load_energy - p1 * duration,
                'note': 'whole-machine firmware estimate; reference contrast, background activity is not isolated',
            }
        if all('cpu_temp_c' in phase for phase in (idle, load, recovery)):
            result['temperature'] = {
                'load_peak_minus_baseline_mean_c': load['cpu_temp_c']['max'] - idle['cpu_temp_c']['mean'],
                'recovery_mean_minus_baseline_mean_c': recovery['cpu_temp_c']['mean'] - idle['cpu_temp_c']['mean'],
                'note': 'mean CPU sensor values; not battery-cell or solder-joint temperature',
            }
    result['reference_contrasts'] = contrasts
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--trace', type=Path, required=True)
    parser.add_argument('--records', type=Path, nargs='+', required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    entries = [json.loads(line) for line in args.trace.read_text().splitlines() if line.strip()]
    samples = []
    previous = None
    for entry in entries:
        if entry.get('type') != 'sample':
            continue
        end = epoch_ms(entry['timestamp'])
        if previous is not None:
            duration = (end - previous) / 1000
            if duration <= 0:
                raise ValueError('nonmonotonic telemetry timestamps')
            # A missing interval must not masquerade as a continuously observed
            # average; drop gaps larger than three requested sample intervals.
            interval_ms = entries[0]['sample_interval_ms']
            if duration * 1000 <= interval_ms * 3:
                samples.append(dict(entry, _start_ms=previous, _end_ms=end, _duration_s=duration))
        previous = end
    records = [analyze(json.loads(path.read_text()), samples, path.name) for path in args.records]
    cpu_j = [r['reference_contrasts']['cpu_power']['net_j_linear_bracketing_baseline']
             for r in records if 'cpu_power' in r['reference_contrasts']]
    result = {
        'schema': 1, 'capture_metadata': [e for e in entries if e.get('type') in ('metadata', 'hardware', 'completion')],
        'method': 'Duration-weighted samples; intervals crossing phase boundaries excluded. CPU net joules subtract a line between mean idle and recovery powers at phase midpoints.',
        'limits': [
            'Power counters are OS/firmware estimates for all machine activity; no external meter validation.',
            'Background processes, display, charging and ambient temperature are not controlled.',
            'Repeat range and alternative baselines describe observed variability, not a metrological confidence interval.',
            'No calibration is applied to visitors; browser-reported worker time is not CPU time, joules or wear.',
            'CPU sensor temperature is not battery-cell or solder-joint exposure. No device-life loss is inferred.',
        ],
        'runs': records,
        'repeated_cpu_net_j': {'count': len(cpu_j), 'mean': statistics.mean(cpu_j),
                              'min': min(cpu_j), 'max': max(cpu_j)} if cpu_j else None,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2, allow_nan=False) + '\n')
    print(json.dumps({'runs': len(records), 'repeated_cpu_net_j': result['repeated_cpu_net_j'],
                      'chain_replays': [r['chain_replay'].get('matches') for r in records]}, indent=2))

if __name__ == '__main__':
    main()
