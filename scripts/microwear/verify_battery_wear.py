#!/usr/bin/env python3
"""Recalculate battery receipts with stdlib arithmetic; import no app/helper code."""
import argparse
import bisect
from decimal import Decimal, localcontext
import hashlib
import json
import math
from pathlib import Path

NAMES = ('baseline', 'load', 'recovery')


def require(condition, message):
    if not condition:
        raise ValueError(message)


def close(recorded, calculated, label):
    require(type(recorded) in (float, int) and math.isfinite(recorded), label + ': nonfinite value')
    require(math.isclose(recorded, calculated, rel_tol=1e-9, abs_tol=1e-20),
            f'{label}: recorded {recorded!r}; recalculated {calculated!r}')


def load(path):
    def reject(value):
        raise ValueError('Nonfinite JSON constant: ' + value)
    return json.loads(path.read_bytes(), parse_constant=reject)


def no_credentials(value):
    if isinstance(value, dict):
        for key, child in value.items():
            key = ''.join(c for c in key.lower() if c.isalnum())
            require(key not in ('token', 'sessiontoken', 'authorization', 'accesstoken',
                                'refreshtoken', 'xmicroweartoken'), 'Credential in receipt')
            no_credentials(child)
    elif isinstance(value, list):
        for child in value:
            no_credentials(child)


def intersections(samples, phase):
    if not phase:
        return []
    return [(s, max(s['startMs'], phase['startMs']), min(s['endMs'], phase['endMs']))
            for s in samples if min(s['endMs'], phase['endMs']) > max(s['startMs'], phase['startMs'])]


def statistics(parts):
    dt = [(b - a) / 1000 for _, a, b in parts]
    seconds = math.fsum(dt)
    if not seconds:
        return {'seconds': 0, 'chargeAh': 0, 'energyJ': 0, 'meanCurrentA': None,
                'meanPowerW': None, 'meanTempC': None, 'minTempC': None, 'maxTempC': None}
    charge = math.fsum(s['batteryCurrentA'] * t / 3600 for (s, _, _), t in zip(parts, dt))
    energy = math.fsum(s['batteryCurrentA'] * s['batteryVoltageV'] * t for (s, _, _), t in zip(parts, dt))
    return {'seconds': seconds, 'chargeAh': charge, 'energyJ': energy,
            'meanCurrentA': charge * 3600 / seconds, 'meanPowerW': energy / seconds,
            'meanTempC': math.fsum(s['batteryTempC'] * t for (s, _, _), t in zip(parts, dt)) / seconds,
            'minTempC': min(s['batteryTempC'] for s, _, _ in parts),
            'maxTempC': max(s['batteryTempC'] for s, _, _ in parts)}


def linear_integral(v0, v1, t0, t1, a, b):
    """Analytic integral in value*milliseconds, independent of midpoint summing."""
    return v0 * (b - a) + (v1 - v0) / (t1 - t0) * ((b - t0)**2 - (a - t0)**2) / 2


def verify(path, model, source_root):
    receipt = load(path)
    version = receipt.get('version')
    require(receipt.get('mode') != 'browser',
            'Browser computation records contain no measured battery dose or wear; '
            'they cannot be verified as battery receipts.')
    require(type(version) is int and version in (9, 10), 'Unsupported battery receipt version')
    require((version == 9 and 'mode' not in receipt)
            or (version == 10 and receipt.get('mode') == 'metered'),
            'Expected a legacy version 9 battery receipt or version 10 mode: metered.')
    no_credentials(receipt)
    meter, wear = receipt.get('meter'), receipt.get('wear')
    require(isinstance(meter, dict) and isinstance(wear, dict), 'Battery meter and wear accounts are required')
    require(receipt.get('errors') == [], 'Receipt errors')
    require(meter['protocol'] == 'microwear-battery/1' and meter['state'] == 'finished'
            and meter['provisional'] is False and meter['gateFault'] is None, 'Nonfinal/faulted meter')
    require(wear['runId'] == meter['runId'] and wear['provisional'] is False, 'Wear run identity/final flag')
    require(wear['modelId'] == model['modelId'] and wear['status'] == 'estimated', 'Unexpected wear model/status')
    phases = {p['name']: p for p in meter['phases']}
    previous = 0
    for index, phase in enumerate(meter['phases']):
        require(phase['name'] == NAMES[index] and phase['startMs'] == previous
                and phase['endMs'] >= phase['startMs'], 'Phase order/continuity')
        previous = phase['endMs']
    cursor = 0
    for s in meter['samples']:
        require(s['startMs'] >= cursor and s['endMs'] > s['startMs'] and s['endMs'] <= previous,
                'Overlapping/out-of-run samples')
        require(s['externalConnected'] is False and s['charging'] is False and s['batteryCurrentA'] > 0,
                'Not known battery-only discharge')
        require(all(type(s[k]) in (int, float) and math.isfinite(s[k]) for k in
                    ('batteryCurrentA', 'batteryVoltageV', 'batteryTempC', 'soc'))
                and s['batteryVoltageV'] > 0 and 0 <= s['soc'] <= 1, 'Invalid native measurement')
        cursor = s['endMs']
    require(meter['sampleCount'] == len(meter['samples']), 'Sample count')
    parts = {name: intersections(meter['samples'], phases.get(name)) for name in NAMES}
    stats = {name: statistics(parts[name]) for name in NAMES}
    for name in NAMES:
        duration = (phases[name]['endMs'] - phases[name]['startMs']) / 1000 if name in phases else 0
        coverage = stats[name]['seconds'] / duration if duration else 0
        close(meter['phaseCoverage'][name], coverage, name + ' coverage')
        require(meter['phaseSampleCount'][name] == len(parts[name]), name + ' sample count')
    hashes = receipt['meterMetadata']['sourceHashes']
    comparisons = {}
    for key, expected in hashes.items():
        captured = version == 9 and key in ('labs/morts/script.js', 'labs/morts/meter.js')
        candidate = source_root / ('scripts/microwear/serve_metered.py' if key == 'helper' else
                                   'scripts/microwear/battery_meter.c' if key == 'instrumentSource' else
                                   'public/labs/morts/evidence/battery-captured-controller.js' if captured and key == 'labs/morts/script.js' else
                                   'public/labs/morts/evidence/battery-captured-meter.js' if captured and key == 'labs/morts/meter.js' else
                                   'public/' + key)
        if candidate.is_file():
            actual = hashlib.sha256(candidate.read_bytes()).hexdigest()
            require(actual == expected, 'Source hash mismatch: ' + key)
            comparisons[key] = 'matched captured file' if captured else 'matched current source file'
        else:
            comparisons[key] = 'recorded; artifact not available for local comparison'
    result = {'file': path.name, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest(),
              'runId': meter['runId'], 'verification': 'passed', 'hardware': meter['hardware'],
              'battery': meter['battery'], 'sourceHashes': hashes, 'sourceHashChecks': comparisons,
              'phaseStatistics': stats, 'loadSeconds': stats['load']['seconds']}
    if 'load' not in phases:
        for key in ('grossBatteryEnergyJ', 'backgroundBatteryEnergyJ', 'incrementalBatteryEnergyJ',
                    'grossBatteryDischargeAh', 'backgroundBatteryDischargeAh', 'incrementalBatteryDischargeAh'):
            close(meter[key], 0, key)
        close(wear['microwear'], 0, 'No-load assigned wear')
        require(receipt['workers'] == [] and receipt['workload']['rounds'] == 0, 'No-load worker count')
        return {**result, 'microwear': 0, 'boundary': 'No load was assigned; baseline/page expenditure is not zero.'}
    require(all(meter['phaseCoverage'][n] >= .999 and len(parts[n]) >= 2 for n in NAMES), 'Incomplete bracketing coverage')
    close(meter['loadSeconds'], (phases['load']['endMs'] - phases['load']['startMs']) / 1000, 'Load duration')
    close(meter['coveredLoadSeconds'], stats['load']['seconds'], 'Covered duration')
    close(meter['coverage'], 1, 'Load coverage')
    t0 = (phases['baseline']['startMs'] + phases['baseline']['endMs']) / 2
    t1 = (phases['recovery']['startMs'] + phases['recovery']['endMs']) / 2
    def background(field, divisor):
        return math.fsum(linear_integral(stats['baseline'][field], stats['recovery'][field], t0, t1, a, b)
                         / divisor for _, a, b in parts['load'])
    physical = {'grossBatteryEnergyJ': stats['load']['energyJ'],
                'backgroundBatteryEnergyJ': background('meanPowerW', 1000),
                'grossBatteryDischargeAh': stats['load']['chargeAh'],
                'backgroundBatteryDischargeAh': background('meanCurrentA', 3600000)}
    physical['incrementalBatteryEnergyJ'] = physical['grossBatteryEnergyJ'] - physical['backgroundBatteryEnergyJ']
    physical['incrementalBatteryDischargeAh'] = physical['grossBatteryDischargeAh'] - physical['backgroundBatteryDischargeAh']
    for key, value in physical.items():
        close(meter[key], value, key)
    p, table = model['parameters'], model['ocvTable']
    def ocv(soc):
        require(0 <= soc <= 1, 'Projected SOC outside model')
        i = min(len(table['soc']) - 2, max(0, bisect.bisect_right(table['soc'], soc) - 1))
        a, b = table['soc'][i:i+2]; va, vb = table['voltageV'][i:i+2]
        return va + (vb - va) * (soc - a) / (b - a)
    design = meter['battery']['designCapacityAh']
    prior = max(0, 1 - meter['battery']['fullChargeCapacityAh'] / design)
    def profile(charge, rms):
        dod = charge / design
        return {'dischargeAh': charge, 'nominalDOD': dod, 'rmsOcvV': rms,
                'referenceThroughputAh': charge / design * p['referenceCapacityAh'],
                'beta': p['betaVoltageCoefficient'] * (rms - p['betaVoltageReferenceV'])**2
                        + p['betaOffset'] + p['betaDodCoefficient'] * dod}
    seconds = stats['load']['seconds']
    actual = profile(stats['load']['chargeAh'], math.sqrt(math.fsum(ocv(s['soc'])**2 * (b-a)/1000
                                       for s, a, b in parts['load']) / seconds))
    def idle_profile(before, after):
        charge, weighted = 0, []
        for _, a, b in parts['load']:
            mid = (a+b)/2
            midpoint_charge = charge + linear_integral(before, after, t0, t1, a, mid) / 3600000
            weighted.append(ocv(parts['load'][0][0]['soc'] - midpoint_charge / design)**2 * (b-a)/1000)
            charge += linear_integral(before, after, t0, t1, a, b) / 3600000
        return profile(charge, math.sqrt(math.fsum(weighted)/seconds))
    before, after = stats['baseline']['meanCurrentA'], stats['recovery']['meanCurrentA']
    idle = idle_profile(before, after)
    def compare(idle_use, initial):
        # High-precision direct subtraction, independent of JS rationalization.
        def loss(use):
            with localcontext() as ctx:
                ctx.prec = 50
                x, beta, q = map(lambda x: Decimal(str(x)), (initial, use['beta'], use['referenceThroughputAh']))
                return float((x*x + beta*beta*q).sqrt() - x)
        gross, idle_loss = loss(actual), loss(idle_use)
        return {'priorLoss': initial, 'grossCapacityLoss': gross, 'idleCapacityLoss': idle_loss,
                'incrementalCapacityLoss': gross-idle_loss, 'grossMicrowear': gross/.20*1e6,
                'idleMicrowear': idle_loss/.20*1e6, 'signedMicrowear': (gross-idle_loss)/.20*1e6}
    calculated = compare(idle, prior)
    for name, value in calculated.items():
        close(wear[name], value, name)
    close(wear['microwear'], calculated['signedMicrowear'], 'Primary microwear')
    close(wear['serviceCapacityLoss'], .20, 'Unit service budget')
    for name, use in (('actual', actual), ('idle', idle)):
        for key, value in use.items():
            close(wear[name][key], value, name + '.' + key)
    sensitivity = []
    for recorded, allocation in zip(wear['sensitivity']['allocation'], (1, .5, .25)):
        close(recorded['cyclingAllocation'], allocation, 'Allocation')
        alt = compare(idle, prior * allocation)
        for key, value in alt.items():
            close(recorded[key], value, 'Sensitivity.' + key)
        sensitivity.append({'cyclingAllocation': allocation, 'microwear': alt['signedMicrowear']})
    for key, current in (('baselineOnlyMicrowear', before), ('recoveryOnlyMicrowear', after)):
        close(wear['sensitivity'][key], compare(idle_profile(current, current), prior)['signedMicrowear'], key)
    app = wear['applicability']
    require(app['cellMatched'] is False and app['referenceMicrocycleValidated'] is False, 'Unjustified applicability claim')
    close(app['meanBatteryTempC'], stats['load']['meanTempC'], 'Measured temperature')
    close(app['meanDischargeCrate'], actual['dischargeAh'] * 3600 / seconds / design, 'Measured C-rate')
    close(app['calibrationTemperatureC'], 35, 'Published calibration temperature')
    close(app['calibrationCrate'], 1, 'Published calibration C-rate')
    seed = hashlib.sha256(receipt['seedText'].encode()).digest()
    require(seed.hex() == receipt['seedDigest'], 'Seed digest')
    witnesses = 0
    for worker in receipt['workers']:
        require(worker['done'] is True and worker['verified'] is True, 'Worker final flags')
        for checkpoint in worker['checkpoints']:
            if checkpoint['rounds']:
                require(hashlib.sha256(bytes.fromhex(checkpoint['previousDigest']) + seed).hexdigest()
                        == checkpoint['digest'], 'Final SHA operation witness')
                witnesses += 1
    require(sum(w['snapshot']['rounds'] for w in receipt['workers']) == receipt['workload']['rounds'], 'Aggregate worker count')
    gauge = [min(meter['samples'], key=lambda s: abs(s['endMs']-phases['load'][edge]))
             for edge in ('startMs', 'endMs')]
    return {**result, **physical, 'microwear': calculated['signedMicrowear'],
            'grossMicrowear': calculated['grossMicrowear'], 'idleMicrowear': calculated['idleMicrowear'],
            'sharedPriorLoss': prior, 'allocationSensitivity': sensitivity,
            'actualProfile': actual, 'idleProfile': idle, 'applicability': app,
            'reportedHashSteps': receipt['workload']['rounds'], 'nonzeroCheckpointFinalOperationsVerified': witnesses,
            'gaugeComparison': {'nearestStoredEndpointMs': [s['endMs'] for s in gauge],
                'chargeDropAh': gauge[0]['remainingChargeAh']-gauge[1]['remainingChargeAh'],
                'integratedLoadAh': physical['grossBatteryDischargeAh'],
                'differenceAh': gauge[0]['remainingChargeAh']-gauge[1]['remainingChargeAh']-physical['grossBatteryDischargeAh'],
                'limit': 'Same battery controller, 1 mAh quantization and off-boundary/assigned interval endpoints; not independent calibration. The recorded gauge changes do not corroborate the current integrals; the cause is not established.'}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--records', nargs='+', type=Path, required=True)
    parser.add_argument('--model', type=Path, default=Path('public/labs/morts/evidence/battery-wear-model.json'))
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    model = load(args.model)
    require(model['parameters'] == {'referenceCapacityAh': 2.15, 'betaVoltageCoefficient': .007348,
        'betaVoltageReferenceV': 3.667, 'betaOffset': .000760, 'betaDodCoefficient': .004081,
        'cycleExponent': .5, 'serviceCapacityLoss': .20, 'calibrationTemperatureC': 35,
        'calibrationCrate': 1}, 'Published model coefficients changed')
    root = Path(__file__).resolve().parents[2]
    records = [verify(path, model, root) for path in args.records]
    summary = {'verification': 'passed', 'modelId': model['modelId'],
        'verifierSha256': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        'modelEvidenceSha256': hashlib.sha256(args.model.read_bytes()).hexdigest(),
        'publishedSource': model['sourceProvenance'], 'records': records,
        'limits': ['Independent receipt arithmetic, not independent instrument calibration or hardware attestation.',
            'Battery current is an endpoint reading held over its preceding interval; no unobserved tail is added.',
            'The published Sanyo cycling model is transferred to an unmatched laptop battery and tiny excursion; this transfer is not validated.',
            'Reported capacity shortfall is an assumed initial state; allocation sensitivity is not a confidence interval.',
            'Remaining-charge gauge changes disagree with the integrated current in these runs; no calibration correction is inferred.',
            'Final SHA operations are checked, not the intervening full chains or counts by replay.',
            'No irreversible capacity loss, fatigue endpoint, or machine failure was physically measured.']}
    args.output.write_text(json.dumps(summary, indent=2, allow_nan=False)+'\n')
    for record in records:
        print(f"{record['file']}: PASS, {record['loadSeconds']:.6f}s, {record['microwear']:.12f} modeled microwear")


if __name__ == '__main__':
    main()
