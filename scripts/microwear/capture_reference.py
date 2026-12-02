#!/usr/bin/env python3
"""Passively collect selected macmon counters; never drives or loads a browser."""
import argparse
import datetime as dt
import json
import hashlib
import math
import platform
import subprocess
import sys
import time
from pathlib import Path

FIELDS = (
    'cpu_power', 'gpu_power', 'chip_power', 'sys_power',
    'cpu_active_ratio', 'cpu_scaled_ratio',
    'battery_charging', 'battery_plugged', 'battery_percent',
)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--macmon', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--duration', type=float, default=190)
    parser.add_argument('--interval', type=int, default=500, help='milliseconds')
    args = parser.parse_args()
    if args.duration <= 0 or args.interval < 100:
        parser.error('positive duration and interval >=100 ms required')
    version = subprocess.check_output([str(args.macmon), '--version'], text=True).strip()
    source_root = Path(__file__).resolve().parents[2]
    source_files = ['public/labs/morts/index.html', 'public/labs/morts/script.js',
                    'public/labs/morts/workload.js', 'public/labs/morts/accounting.js',
                    'scripts/microwear/capture_reference.py', 'scripts/microwear/analyze_reference.py']
    source_hashes = {name: hashlib.sha256((source_root / name).read_bytes()).hexdigest()
                     for name in source_files if (source_root / name).exists()}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    command = [str(args.macmon), 'pipe', '--soc-info', '-s',
               str(math.ceil(args.duration * 1000 / args.interval)), '-i', str(args.interval)]
    process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    count = 0
    try:
        with args.output.open('w') as target:
            def emit(value):
                target.write(json.dumps(value, separators=(',', ':'), allow_nan=False) + '\n')
                target.flush()
            emit({'type': 'metadata', 'schema': 1, 'tool': version,
                  'started_at': dt.datetime.now(dt.timezone.utc).isoformat(),
                  'os': platform.mac_ver()[0], 'architecture': platform.machine(),
                  'sample_interval_ms': args.interval,
                  'tool_binary_sha256': hashlib.sha256(args.macmon.read_bytes()).hexdigest(),
                  'source_files_sha256': source_hashes,
                  'measurement_boundary': 'macmon IOReport/firmware estimates for the whole CPU/chip, all processes; not external metrology',
                  'source': 'https://github.com/vladkens/macmon/tree/v0.12.2'})
            for line in process.stdout:
                data = json.loads(line)
                if count == 0:
                    emit({'type': 'hardware', 'soc': data.get('soc')})
                value = {'type': 'sample', 'timestamp': data['timestamp'],
                         'received_epoch_ms': round(time.time() * 1000, 3)}
                value.update({key: data.get(key) for key in FIELDS})
                value['cpu_temp_c'] = data.get('temp', {}).get('cpu_temp_avg')
                value['gpu_temp_c'] = data.get('temp', {}).get('gpu_temp_avg')
                emit(value)
                count += 1
                if count % 20 == 0:
                    print(f'{count} samples saved', flush=True)
            error = process.stderr.read().strip()
            code = process.wait()
            emit({'type': 'completion', 'samples': count, 'exit_code': code,
                  'stderr': error or None})
            if code:
                raise SystemExit(f'macmon failed ({code}): {error}')
    except KeyboardInterrupt:
        print('Capture interrupted; samples already flushed.', file=sys.stderr)
    finally:
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
    if count == 0:
        raise SystemExit('No samples captured.')
    print(f'Saved {count} samples to {args.output}')

if __name__ == '__main__':
    main()
