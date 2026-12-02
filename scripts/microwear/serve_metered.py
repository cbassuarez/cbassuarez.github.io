#!/usr/bin/env python3
"""Same-origin loopback Microwear preview with selected native battery readings.

Run with --directory dist. If --battery-meter is omitted, compile the adjacent
battery_meter.c into an ephemeral directory using the existing Apple compiler.
No installation, charging changes, CPU-to-wear conversion, or device IDs.
"""
import argparse
from collections import deque
import hashlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import math
from pathlib import Path
import secrets
import subprocess
import tempfile
import threading
import time
from urllib.parse import parse_qs, unquote, urlsplit

PROTOCOL = 'microwear-battery/1'
INTERVAL_MS, COVERAGE_REQUIRED, MINIMUM_SAMPLES = 1000, 0.999, 2
FIELDS = ('batteryCurrentA', 'batteryVoltageV', 'batteryTempC', 'soc', 'remainingChargeAh',
          'batteryThermistorC', 'externalConnected', 'charging')


def finite(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def eligible(sample):
    return sample.get('externalConnected') is False and sample.get('charging') is False and sample.get('batteryCurrentA', 0) > 0


def phase_integral(samples, start, end):
    parts = [(max(start, s['startMs']), min(end, s['endMs']), s) for s in samples]
    parts = [(a, b, s) for a, b, s in parts if b > a]
    seconds = sum((b-a)/1000 for a, b, _ in parts)
    energy = sum((b-a)/1000*s['batteryCurrentA']*s['batteryVoltageV'] for a, b, s in parts)
    charge = sum((b-a)/3600000*max(0, s['batteryCurrentA']) for a, b, s in parts)
    return {'seconds': seconds, 'energy': energy, 'charge': charge, 'count': len(parts), 'parts': parts,
            'coverage': seconds/((end-start)/1000) if end > start else 0}


def calculate_account(samples, phases, cutoff, finished, meter_available=True, power_valid=True):
    stats = {p['name']: phase_integral(samples, p['startMs'], p['endMs'] if p['endMs'] is not None else cutoff) for p in phases}
    phase_map = {p['name']: p for p in phases}; load = stats.get('load')
    result = {key: None for key in ('grossBatteryEnergyJ', 'backgroundBatteryEnergyJ', 'incrementalBatteryEnergyJ',
                                    'grossBatteryDischargeAh', 'backgroundBatteryDischargeAh', 'incrementalBatteryDischargeAh')}
    result.update(loadSeconds=0, coveredLoadSeconds=0, coverage=0,
                  phaseCoverage={k: stats[k]['coverage'] if k in stats else 0 for k in ('baseline', 'load', 'recovery')},
                  phaseSampleCount={k: stats[k]['count'] if k in stats else 0 for k in ('baseline', 'load', 'recovery')},
                  status='unresolved' if meter_available else 'unavailable',
                  reason='Load has not started.' if meter_available else 'Battery instrument stopped or its readings are stale.')
    if not load:
        if finished:
            result.update({key: 0 for key in ('grossBatteryEnergyJ', 'backgroundBatteryEnergyJ', 'incrementalBatteryEnergyJ',
                                              'grossBatteryDischargeAh', 'backgroundBatteryDischargeAh', 'incrementalBatteryDischargeAh')})
            result.update(coverage=1, status='ok', reason='No load phase: assigned benchmark expenditure is zero.')
        return result
    phase = phase_map['load']; duration = ((phase['endMs'] if phase['endMs'] is not None else cutoff)-phase['startMs'])/1000
    result.update(grossBatteryEnergyJ=load['energy'], grossBatteryDischargeAh=load['charge'], loadSeconds=duration,
                  coveredLoadSeconds=load['seconds'], coverage=load['coverage'])
    baseline, recovery = stats.get('baseline'), stats.get('recovery')
    if baseline and baseline['seconds'] and load['seconds']:
        before=phase_map['baseline']; t0=(before['startMs']+before['endMs'])/2
        for statistic, background_key, net_key in [('energy','backgroundBatteryEnergyJ','incrementalBatteryEnergyJ'),
                                                  ('charge','backgroundBatteryDischargeAh','incrementalBatteryDischargeAh')]:
            r0=baseline[statistic]/baseline['seconds']; background=r0*load['seconds']
            if recovery and recovery['seconds']:
                after=phase_map['recovery']; t1=(after['startMs']+(after['endMs'] if after['endMs'] is not None else cutoff))/2
                r1=recovery[statistic]/recovery['seconds']
                background=sum((r0+(r1-r0)*(((a+b)/2-t0)/(t1-t0)))*(b-a)/1000 for a,b,_ in load['parts'])
            result[background_key]=background; result[net_key]=load[statistic]-background
    if not power_valid or any(not eligible(s) for s in samples):
        result.update(status='unresolved', reason='External power, charging, or an unknown/non-discharge battery state occurred during this run.')
        return result
    if not meter_available:
        result.update(status='unavailable', reason='Battery instrument stopped or its readings are stale.'); return result
    if not baseline or not baseline['seconds'] or not load['seconds']:
        result['reason']='Insufficient baseline or load observations.'; return result
    if finished:
        complete=all(stats.get(k) and stats[k]['coverage'] >= COVERAGE_REQUIRED and stats[k]['count'] >= MINIMUM_SAMPLES for k in ('baseline','load','recovery'))
    else:
        observed_end=max((b for _,b,_ in load['parts']), default=phase['startMs']); span=(observed_end-phase['startMs'])/1000
        complete=baseline['coverage'] >= COVERAGE_REQUIRED and baseline['count'] >= MINIMUM_SAMPLES and load['count'] >= MINIMUM_SAMPLES and span > 0 and load['seconds']/span >= COVERAGE_REQUIRED
    if not complete: result['reason']='Incomplete phase coverage or insufficient samples; no unobserved interval is extrapolated.'
    elif result['incrementalBatteryDischargeAh'] <= 0: result['reason']='Baseline-adjusted discharge is not positive; the signed contrast is retained.'
    else: result.update(status='ok', reason='Complete battery exposure account.' if finished else 'Provisional account through observed load intervals.')
    return result


class Meter:
    def __init__(self, binary):
        self.binary, self.process, self.error, self.previous = binary, None, None, None
        self.samples, self.condition = deque(maxlen=2400), threading.Condition()
        self.gaps=deque(maxlen=100)
        self.last_received, self.latest = None, None
        self.battery, self.hardware = None, None
        self.power_source={'plugged':None,'charging':None}

    def start(self):
        self.process=subprocess.Popen([str(self.binary),'--interval-ms',str(INTERVAL_MS)],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
        threading.Thread(target=self._read,daemon=True).start()

    def _read(self):
        try:
            for line in self.process.stdout: self.ingest(json.loads(line))
            self.error='Battery instrument exited.'
        except Exception as error: self.error='Invalid battery instrument data: '+str(error)
        finally:
            with self.condition: self.condition.notify_all()

    def ingest(self, data):
        end=data.get('epochMs'); battery=data.get('battery'); hardware=data.get('hardware')
        if not finite(end) or not all(finite(data.get(k)) for k in ('batteryCurrentA','batteryVoltageV','batteryTempC','soc','remainingChargeAh')):
            raise ValueError('Missing finite battery reading')
        if abs(data['batteryCurrentA']) > 30 or not 1 <= data['batteryVoltageV'] <= 30 or not -30 <= data['batteryTempC'] <= 100 or not 0 <= data['soc'] <= 1 or data['remainingChargeAh'] < 0:
            raise ValueError('Battery reading outside supported bounds')
        if not all(isinstance(data.get(k),bool) for k in ('externalConnected','charging')): raise ValueError('Unknown battery power state')
        if not isinstance(battery,dict) or not all(finite(battery.get(k)) and battery[k] > 0 for k in ('designCapacityAh','fullChargeCapacityAh')) or not isinstance(battery.get('cycleCount'),int) or isinstance(battery['cycleCount'],bool) or battery['cycleCount'] < 0:
            raise ValueError('Invalid battery capacity or cycle metadata')
        if not isinstance(hardware,dict) or not isinstance(hardware.get('model'),str): raise ValueError('Invalid hardware metadata')
        sample={k:data.get(k) for k in FIELDS}
        if sample['batteryThermistorC'] is not None and not finite(sample['batteryThermistorC']): raise ValueError('Invalid thermistor reading')
        with self.condition:
            if self.previous is not None:
                duration=end-self.previous
                if duration <= 0: raise ValueError('Nonmonotonic instrument clock')
                if duration <= INTERVAL_MS*3: self.samples.append({'startMs':self.previous,'endMs':end,**sample})
                else:self.gaps.append((self.previous,end))
            self.previous,self.last_received=end,time.monotonic(); self.latest={'epochMs':end,**sample}
            self.battery={k:battery[k] for k in ('designCapacityAh','fullChargeCapacityAh','cycleCount')}
            self.hardware={'model':hardware['model']}; self.power_source={'plugged':sample['externalConnected'],'charging':sample['charging']}
            self.condition.notify_all()

    def snapshot(self):
        with self.condition:
            ready=not self.error and self.last_received is not None and time.monotonic()-self.last_received < 3 and len(self.samples) >= 2
            return list(self.samples),bool(ready),self.error

    def wait_until(self,end,timeout=1.7):
        deadline=time.monotonic()+timeout
        with self.condition:
            while not self.error and (not self.samples or self.samples[-1]['endMs'] < end):
                remaining=deadline-time.monotonic()
                if remaining <= 0: break
                self.condition.wait(remaining)

    def stop(self):
        if self.process and self.process.poll() is None:
            self.process.terminate()
            try:self.process.wait(timeout=2)
            except subprocess.TimeoutExpired:self.process.kill();self.process.wait()


class ApiError(Exception):
    def __init__(self,status,message):self.status,self.message=status,message


class App:
    def __init__(self,meter,source_hashes=None,clock=time.time):
        self.meter,self.source_hashes,self.clock=meter,source_hashes or {},clock
        self.token,self.runs,self.active,self.lock=secrets.token_urlsafe(32),{},None,threading.RLock()

    def status(self):
        _,ready,error=self.meter.snapshot(); can_run=ready and self.meter.latest is not None and eligible(self.meter.latest)
        reason=error or ('Waiting for valid native battery readings.' if not ready else None if can_run else 'Disconnect external power and wait for the battery to discharge before starting.')
        return {'protocol':PROTOCOL,'ready':ready,'canStart':can_run,'reason':reason,'sessionToken':self.token,
                'battery':self.meter.battery,'hardware':self.meter.hardware,'latestSample':self.meter.latest,
                'powerSource':self.meter.power_source,'coverageRequired':COVERAGE_REQUIRED,'minimumPhaseSamples':MINIMUM_SAMPLES,
                'sourceHashes':self.source_hashes,
                'instrument':{'name':'Apple SMC battery readings','intervalMs':INTERVAL_MS,
                              'boundary':'Whole battery pack, across all processes. Firmware telemetry; not an externally calibrated meter.',
                              'currentSign':'Positive means battery discharge; negative means charging.',
                              'socBasis':'Remaining charge B0RM divided by current full-charge capacity B0FC.',
                              'integration':'Point readings at interval ends are held uniformly over the preceding observed interval. Clipped overlaps use that explicit approximation. No unobserved tail is extrapolated.'}}

    def _close(self,run,reason):
        end=max(0,self.clock()*1000-run['epochOriginMs'])
        if run['phases'][-1]['endMs'] is None:run['phases'][-1]['endMs']=end
        run.update(phase='finished',endMs=end,reason=reason)

    def _expire(self):
        if self.active and self.runs[self.active]['state']!='finished':
            run=self.runs[self.active]
            if self.clock()*1000-run['epochOriginMs'] > 300000:
                self._close(run,'session expired');run['state']='finished';run['incomplete']=True
                run['frozenSamples'],run['meterAvailable'],_=self.meter.snapshot();run['powerSource']=dict(self.meter.power_source)

    def _run(self,run_id,active=False):
        self._expire()
        if not isinstance(run_id,str) or run_id not in self.runs:raise ApiError(404,'Unknown run identifier.')
        run=self.runs[run_id]
        if active and (run_id!=self.active or run['state']=='finished' or run['phase']=='finished'):raise ApiError(409,'Run is no longer active.')
        return run

    def snapshot(self,run):
        if run['phase']=='finished' and run['state']!='finished':raise ApiError(409,'Run finalization is in progress.')
        finished=run['state']=='finished'; cutoff=run['endMs'] if finished else max(0,self.clock()*1000-run['epochOriginMs'])
        samples,available,_=self.meter.snapshot() if not finished else (run['frozenSamples'],run['meterAvailable'],None)
        origin=run['epochOriginMs']
        selected=[dict(s,startMs=max(0,s['startMs']-origin),endMs=min(cutoff,s['endMs']-origin)) for s in samples if s['endMs'] > origin and s['startMs'] < origin+cutoff]
        if not finished:
            if any(not eligible(s) for s in selected) or (self.meter.latest and not eligible(self.meter.latest)):
                run['powerValid']=False;run['gateFault']='External power, charging, or non-discharge state occurred during the run.'
            if not available or any(b > origin and a < origin+cutoff for a,b in self.meter.gaps):
                run['gateFault']=run['gateFault'] or 'Battery telemetry stopped, became stale, or contained an unobserved gap.'
        account=calculate_account(selected,run['phases'],cutoff,finished,available,run['powerValid'])
        if run.get('incomplete') and any(p['name']=='load' for p in run['phases']):account.update(status='unresolved',reason='The session expired before completion.')
        if run['gateFault'] and any(p['name']=='load' for p in run['phases']):account.update(status='unresolved',reason=run['gateFault'])
        return {'protocol':PROTOCOL,'runId':run['runId'],'state':run['state'],'phase':run['phase'],'provisional':not finished,
                'epochOriginMs':origin,'battery':run['battery'],'hardware':run['hardware'],'powerValid':run['powerValid'],'gateFault':run['gateFault'],
                'coverageRequired':COVERAGE_REQUIRED,'minimumPhaseSamples':MINIMUM_SAMPLES,
                'phases':[dict(p) for p in run['phases']],'samples':selected,'sampleCount':len(selected),
                'powerSource':run.get('powerSource',self.meter.power_source) if finished else self.meter.power_source,
                'finishReason':run.get('reason'),**account}

    def start(self):
        with self.lock:
            self._expire()
            if self.active and self.runs[self.active]['state']!='finished':raise ApiError(409,'Another run is active.')
            if not self.meter.snapshot()[1]:raise ApiError(503,'The native battery instrument is unavailable.')
            if not self.meter.latest or not eligible(self.meter.latest):raise ApiError(409,'Disconnect external power and wait for the battery to discharge before starting.')
            run_id=secrets.token_urlsafe(18)
            run={'runId':run_id,'state':'recording','phase':'baseline','epochOriginMs':self.clock()*1000,
                 'battery':dict(self.meter.battery),'hardware':dict(self.meter.hardware),'powerValid':True,'gateFault':None,
                 'phases':[{'name':'baseline','startMs':0,'endMs':None}]}
            self.runs[run_id],self.active=run,run_id
            if len(self.runs)>8:del self.runs[next(iter(self.runs))]
            return self.snapshot(run)

    def phase(self,run_id,phase):
        with self.lock:
            run=self._run(run_id,active=True)
            if {'baseline':'load','load':'recovery'}.get(run['phase'])!=phase:raise ApiError(409,'Invalid phase transition.')
            now=self.clock()*1000-run['epochOriginMs']
            if now<=run['phases'][-1]['startMs']:raise ApiError(409,'Invalid phase clock.')
            run['phases'][-1]['endMs']=now;run['phases'].append({'name':phase,'startMs':now,'endMs':None});run['phase']=phase
            return self.snapshot(run)

    def finish(self,run_id,reason):
        with self.lock:
            run=self._run(run_id)
            if run['state']=='finished':return self.snapshot(run)
            if run['phase']=='finished':raise ApiError(409,'Run finalization is in progress.')
            if run_id!=self.active:raise ApiError(409,'Run is no longer active.')
            self._close(run,reason)
        self.meter.wait_until(run['epochOriginMs']+run['endMs'])
        with self.lock:
            run['frozenSamples'],run['meterAvailable'],_=self.meter.snapshot();run['powerSource']=dict(self.meter.power_source)
            if any(not eligible(s) for s in run['frozenSamples'] if s['endMs'] > run['epochOriginMs'] and s['startMs'] < run['epochOriginMs']+run['endMs']) or (self.meter.latest and not eligible(self.meter.latest)):
                run['powerValid']=False;run['gateFault']='External power, charging, or non-discharge state occurred during the run.'
            if not run['meterAvailable'] or any(b > run['epochOriginMs'] and a < run['epochOriginMs']+run['endMs'] for a,b in self.meter.gaps):
                run['gateFault']=run['gateFault'] or 'Battery telemetry stopped, became stale, or contained an unobserved gap.'
            run['state']='finished';return self.snapshot(run)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, request, address, server): super().__init__(request, address, server, directory=str(server.directory))
    def log_message(self, *_): pass
    def _guard(self, post=False):
        host = self.headers.get('Host', '')
        allowed = {f'127.0.0.1:{self.server.server_port}', f'localhost:{self.server.server_port}'}
        if host not in allowed: raise ApiError(403, 'Invalid Host.')
        origin = self.headers.get('Origin')
        if origin not in (None, 'http://' + host) or (post and origin is None): raise ApiError(403, 'Origin is not allowed.')
        if self.headers.get('Sec-Fetch-Site') == 'cross-site': raise ApiError(403, 'Cross-site access is not allowed.')
    def _json(self, value, status=200):
        data = (json.dumps(value, allow_nan=False) + '\n').encode()
        self.send_response(status); self.send_header('Content-Type', 'application/json'); self.send_header('Cache-Control', 'no-store'); self.send_header('X-Content-Type-Options', 'nosniff'); self.send_header('Content-Length', str(len(data))); self.end_headers(); self.wfile.write(data)
    def do_GET(self):
        try:
            self._guard(); url = urlsplit(self.path); app = self.server.app
            if url.path == '/api/microwear/status': return self._json(app.status())
            if url.path == '/api/microwear/run':
                with app.lock: return self._json(app.snapshot(app._run(parse_qs(url.query).get('runId', [''])[0])))
            if url.path.startswith('/api/'): raise ApiError(404, 'Unknown endpoint.')
            target = (self.server.directory / unquote(url.path).lstrip('/')).resolve()
            if not target.is_relative_to(self.server.directory): raise ApiError(403, 'Path is outside the site directory.')
            missing_page = not target.exists() or (target.is_dir() and not (target / 'index.html').is_file())
            if missing_page:
                if not Path(url.path).suffix and (self.server.directory / 'index.html').is_file(): self.path = '/index.html'
                else: raise ApiError(404, 'No page at this path.')
            super().do_GET()
        except ApiError as error: self._json({'error': error.message}, error.status)
    def do_HEAD(self): self.send_error(405)
    def do_POST(self):
        try:
            self._guard(post=True); app = self.server.app
            if not secrets.compare_digest(self.headers.get('X-Microwear-Token', ''), app.token): raise ApiError(403, 'Invalid session token.')
            if self.headers.get('Content-Type', '').split(';')[0].strip() != 'application/json': raise ApiError(415, 'JSON body required.')
            try: length = int(self.headers.get('Content-Length', '0'))
            except ValueError: raise ApiError(400, 'Invalid body length.')
            if not 0 < length <= 4096: raise ApiError(413, 'Invalid body length.')
            try: body = json.loads(self.rfile.read(length))
            except (ValueError, UnicodeDecodeError): raise ApiError(400, 'Invalid JSON.')
            if not isinstance(body, dict): raise ApiError(400, 'JSON object required.')
            route = urlsplit(self.path).path
            if route == '/api/microwear/start': result = app.start()
            elif route == '/api/microwear/phase': result = app.phase(body.get('runId'), body.get('phase'))
            elif route == '/api/microwear/finish': result = app.finish(body.get('runId'), str(body.get('reason', 'finished'))[:160])
            else: raise ApiError(404, 'Unknown endpoint.')
            self._json(result)
        except ApiError as error: self._json({'error': error.message}, error.status)


def main():
    root=Path(__file__).resolve().parents[2]
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--battery-meter',type=Path,help='Precompiled battery_meter executable; otherwise compile adjacent source temporarily.')
    parser.add_argument('--port',type=int,default=8768)
    parser.add_argument('--directory',type=Path,default=root/('dist' if (root/'dist').is_dir() else 'public'))
    args=parser.parse_args();directory=args.directory.resolve()
    if not (directory/'labs/morts/index.html').is_file():parser.error('Serve only a site public/ or dist/ tree containing labs/morts/index.html.')
    with tempfile.TemporaryDirectory(prefix='microwear-battery-') as temp:
        source=Path(__file__).with_name('battery_meter.c');binary=args.battery_meter.resolve() if args.battery_meter else Path(temp)/'battery_meter'
        if not args.battery_meter:
            subprocess.run(['/usr/bin/cc','-O2',str(source),'-framework','IOKit','-framework','CoreFoundation','-o',str(binary)],check=True)
        hashes={'helper':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),'instrument':hashlib.sha256(binary.read_bytes()).hexdigest(),
                'instrumentSource':hashlib.sha256(source.read_bytes()).hexdigest()}
        for path in (directory/'labs/morts').glob('*.js'):hashes['labs/morts/'+path.name]=hashlib.sha256(path.read_bytes()).hexdigest()
        meter=Meter(binary);app=App(meter,hashes)
        server=ThreadingHTTPServer(('127.0.0.1',args.port),Handler);server.daemon_threads=True;server.app=app;server.directory=directory
        try:
            meter.start();print(f'Microwear battery preview: http://127.0.0.1:{server.server_port}/labs/morts/',flush=True);server.serve_forever(poll_interval=.2)
        except KeyboardInterrupt:pass
        finally:server.server_close();meter.stop()


if __name__=='__main__':main()
