import http.client
import json
from pathlib import Path
import tempfile
import threading
import time
import unittest
from serve_metered import (ApiError, App, Handler, Meter, ThreadingHTTPServer,
                           calculate_account, phase_integral)


def samples(before=1, load=3, after=1):
    return [{'startMs':i*1000,'endMs':(i+1)*1000,
             'batteryCurrentA':before if i<4 else load if i<8 else after,
             'batteryVoltageV':12.,'batteryTempC':30.,'batteryThermistorC':30.,
             'soc':.7,'remainingChargeAh':4.2,'externalConnected':False,'charging':False}
            for i in range(12)]


def phases():
    return [{'name':'baseline','startMs':0,'endMs':4000},
            {'name':'load','startMs':4000,'endMs':8000},
            {'name':'recovery','startMs':8000,'endMs':12000}]


def native(t=1000000,current=1):
    return {'epochMs':t,'batteryCurrentA':current,'batteryVoltageV':12.,'batteryTempC':30.,
            'batteryThermistorC':30.,'soc':.7,'remainingChargeAh':4.2,'externalConnected':False,'charging':False,
            'battery':{'designCapacityAh':6.25,'fullChargeCapacityAh':6.,'cycleCount':100},'hardware':{'model':'test'}}


class AccountTests(unittest.TestCase):
    def test_clipped_overlap_uses_only_observed_endpoint_hold(self):
        result=phase_integral(samples()[:1],100,600)
        self.assertEqual(result['seconds'],.5)
        self.assertEqual(result['energy'],6.)
        self.assertAlmostEqual(result['charge'],.5/3600)

    def test_this_run_charge_and_energy_have_no_wear_conversion(self):
        result=calculate_account(samples(),phases(),12000,True)
        self.assertEqual(result['status'],'ok')
        self.assertEqual(result['grossBatteryEnergyJ'],144.)
        self.assertEqual(result['backgroundBatteryEnergyJ'],48.)
        self.assertEqual(result['incrementalBatteryEnergyJ'],96.)
        self.assertAlmostEqual(result['grossBatteryDischargeAh'],12/3600)
        self.assertAlmostEqual(result['incrementalBatteryDischargeAh'],8/3600)
        self.assertTrue({'microwear','reserveWh','unitJ','grossCpuEnergyJ'}.isdisjoint(result))
        self.assertEqual(result['coverage'],1)

    def test_bracketing_background_integrates_linear_drift(self):
        result=calculate_account(samples(after=2),phases(),12000,True)
        self.assertEqual(result['backgroundBatteryEnergyJ'],72.)
        self.assertEqual(result['incrementalBatteryEnergyJ'],72.)
        self.assertAlmostEqual(result['backgroundBatteryDischargeAh'],6/3600)

    def test_gap_is_unresolved_and_not_extrapolated(self):
        readings=samples();del readings[5]
        result=calculate_account(readings,phases(),12000,True)
        self.assertEqual(result['status'],'unresolved')
        self.assertEqual(result['coveredLoadSeconds'],3)
        self.assertEqual(result['grossBatteryEnergyJ'],108)
        self.assertAlmostEqual(result['grossBatteryDischargeAh'],9/3600)

    def test_negative_contrast_is_retained(self):
        result=calculate_account(samples(load=.5),phases(),12000,True)
        self.assertEqual(result['incrementalBatteryEnergyJ'],-24)
        self.assertLess(result['incrementalBatteryDischargeAh'],0)
        self.assertEqual(result['status'],'unresolved')

    def test_ac_or_charging_sample_refuses_account(self):
        for key in ('externalConnected','charging'):
            readings=samples();readings[6][key]=True
            self.assertEqual(calculate_account(readings,phases(),12000,True)['status'],'unresolved')

    def test_dead_instrument_and_no_load_assignment(self):
        result=calculate_account([],phases()[:1],1000,False,False)
        self.assertEqual(result['status'],'unavailable')
        self.assertIsNone(result['incrementalBatteryEnergyJ'])
        result=calculate_account([],phases()[:1],4000,True,False)
        self.assertEqual(result['status'],'ok')
        self.assertEqual(result['incrementalBatteryDischargeAh'],0)

    def test_stopped_during_load_is_unresolved(self):
        result=calculate_account(samples()[:8],phases()[:2],8000,True)
        self.assertEqual(result['grossBatteryEnergyJ'],144)
        self.assertEqual(result['status'],'unresolved')

    def test_provisional_open_tail_never_invents_energy(self):
        phase=phases()[:2];phase[-1]['endMs']=None
        result=calculate_account(samples()[:7],phase,7500,False)
        self.assertEqual(result['grossBatteryEnergyJ'],108)
        self.assertEqual(result['coveredLoadSeconds'],3)
        self.assertEqual(result['status'],'ok')


class FakeMeter:
    def __init__(self):
        self.readings=[dict(s,startMs=s['startMs']+1000000,endMs=s['endMs']+1000000) for s in samples()]
        self.available=True;self.latest=native();self.gaps=[]
        self.battery=dict(self.latest['battery']);self.hardware=dict(self.latest['hardware'])
        self.power_source={'plugged':False,'charging':False}
    def snapshot(self):return list(self.readings),self.available,None
    def wait_until(self,*_):pass


class StateTests(unittest.TestCase):
    def setUp(self):
        self.now=1000.;self.meter=FakeMeter();self.app=App(self.meter,clock=lambda:self.now)
    def complete(self):
        run=self.app.start();self.now=1004;self.app.phase(run['runId'],'load')
        self.now=1008;self.app.phase(run['runId'],'recovery')
        self.now=1012;return self.app.finish(run['runId'],'completed')
    def test_strict_run_transitions_and_frozen_metadata(self):
        run=self.app.start();run_id=run['runId']
        with self.assertRaises(ApiError) as error:self.app.start()
        self.assertEqual(error.exception.status,409)
        with self.assertRaises(ApiError):self.app.phase(run_id,'recovery')
        self.now=1004;self.app.phase(run_id,'load');self.now=1008;self.app.phase(run_id,'recovery')
        self.now=1012;result=self.app.finish(run_id,'completed')
        self.assertEqual(result['state'],'finished');self.assertEqual(result['status'],'ok')
        self.assertEqual(result['sampleCount'],len(result['samples']))
        self.assertEqual(result['incrementalBatteryEnergyJ'],96)
        self.assertEqual(result['battery']['designCapacityAh'],6.25)
        self.assertIsNone(result['gateFault']);self.assertNotIn('sessionToken',result)
        self.assertNotEqual(self.app.start()['runId'],run_id)
        with self.assertRaises(ApiError):self.app.phase(run_id,'load')
    def test_ac_metadata_available_but_start_blocked(self):
        self.meter.latest.update(externalConnected=True,batteryCurrentA=-1,charging=True)
        status=self.app.status();self.assertTrue(status['ready']);self.assertFalse(status['canStart'])
        self.assertEqual(status['battery']['cycleCount'],100)
        with self.assertRaises(ApiError) as error:self.app.start()
        self.assertEqual(error.exception.status,409)
    def test_midrun_power_fault_is_sticky(self):
        run=self.app.start();self.now=1004;self.app.phase(run['runId'],'load')
        self.now=1006;self.meter.latest['externalConnected']=True
        invalid=self.app.snapshot(self.app.runs[run['runId']]);self.assertIsNotNone(invalid['gateFault'])
        self.meter.latest['externalConnected']=False;self.now=1008;self.app.phase(run['runId'],'recovery')
        self.now=1012;result=self.app.finish(run['runId'],'completed')
        self.assertEqual(result['status'],'unresolved');self.assertIsNotNone(result['gateFault'])
    def test_missing_and_stale_readings_are_sticky(self):
        run=self.app.start();self.now=1004;self.app.phase(run['runId'],'load')
        self.meter.available=False;self.now=1006;self.app.snapshot(self.app.runs[run['runId']])
        self.meter.available=True;self.now=1008;self.app.phase(run['runId'],'recovery')
        self.now=1012;result=self.app.finish(run['runId'],'completed')
        self.assertIsNotNone(result['gateFault']);self.assertEqual(result['status'],'unresolved')
    def test_meter_gap_invalidates_even_when_it_recovers_between_requests(self):
        self.meter.gaps=[(1005000,1006000)]
        result=self.complete();self.assertIsNotNone(result['gateFault']);self.assertEqual(result['status'],'unresolved')
    def test_timeout_releases_orphan(self):
        run=self.app.start();self.now=1004;self.app.phase(run['runId'],'load');self.now=1301
        self.assertNotEqual(self.app.start()['runId'],run['runId'])
        self.assertEqual(self.app.snapshot(self.app.runs[run['runId']])['status'],'unresolved')
    def test_finalization_is_consistent_under_concurrent_get(self):
        run=self.app.start();self.now=1001;entered,release=threading.Event(),threading.Event()
        def wait(*_):entered.set();release.wait(2)
        self.meter.wait_until=wait;results=[]
        thread=threading.Thread(target=lambda:results.append(self.app.finish(run['runId'],'stopped')))
        thread.start();self.assertTrue(entered.wait(1))
        try:
            with self.assertRaises(ApiError) as error:self.app.snapshot(self.app.runs[run['runId']])
            self.assertEqual(error.exception.status,409)
        finally:release.set();thread.join(2)
        self.assertEqual(results[0]['state'],'finished')
    def test_finished_samples_and_flags_cannot_change(self):
        final=self.complete();self.meter.readings=[];self.meter.available=False
        self.meter.latest['externalConnected']=True;self.meter.battery['designCapacityAh']=9
        self.assertEqual(final,self.app.snapshot(self.app.runs[final['runId']]))


class NativeFrameTests(unittest.TestCase):
    def test_ingest_rejects_bad_values_unknown_state_and_clock(self):
        for key,value in [('batteryCurrentA',float('nan')),('batteryTempC',None),('soc',1.1),('externalConnected',None)]:
            meter=Meter(None);frame=native();frame[key]=value
            with self.assertRaises(ValueError):meter.ingest(frame)
        meter=Meter(None);meter.ingest(native())
        with self.assertRaises(ValueError):meter.ingest(native())
    def test_gap_is_not_filled_and_discharge_sign_is_preserved(self):
        meter=Meter(None)
        for t in (1000000,1001000,1005000,1006000):meter.ingest(native(t,current=-1))
        self.assertEqual(len(meter.samples),2);self.assertEqual(len(meter.gaps),1)
        self.assertEqual(meter.samples[0]['batteryCurrentA'],-1)
        self.assertEqual(meter.battery['designCapacityAh'],6.25)
    def test_stale_native_frames_not_ready(self):
        meter=Meter(None)
        for t in (1000000,1001000,1002000):meter.ingest(native(t))
        self.assertTrue(meter.snapshot()[1]);meter.last_received=time.monotonic()-4
        self.assertFalse(meter.snapshot()[1])


class HttpTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();root=Path(self.temp.name);self.public=root/'public'
        (self.public/'labs/morts').mkdir(parents=True);(self.public/'labs/morts/index.html').write_text('<h1>Microwear</h1>')
        (self.public/'index.html').write_text('<h1>Site</h1>');(root/'outside.txt').write_text('not public')
        (self.public/'link.txt').symlink_to(root/'outside.txt');(self.public/'listing').mkdir()
        self.app=App(FakeMeter(),clock=lambda:1000)
        self.server=ThreadingHTTPServer(('127.0.0.1',0),Handler);self.server.daemon_threads=True
        self.server.app=self.app;self.server.directory=self.public.resolve()
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True);self.thread.start()
        self.origin=f'http://127.0.0.1:{self.server.server_port}'
    def tearDown(self):
        self.server.shutdown();self.server.server_close();self.thread.join();self.temp.cleanup()
    def request(self,path,method='GET',body=None,headers=None):
        connection=http.client.HTTPConnection('127.0.0.1',self.server.server_port)
        connection.request(method,path,body=body,headers=headers or {})
        response=connection.getresponse();data=response.read();fields=dict(response.getheaders());status=response.status;connection.close()
        return status,fields,data
    def post(self,path,body=None,extra=None):
        headers={'Origin':self.origin,'X-Microwear-Token':self.app.token,'Content-Type':'application/json'};headers.update(extra or {})
        return self.request(path,'POST',json.dumps(body if body is not None else {}),headers)
    def test_status_selected_schema_and_start(self):
        status,headers,body=self.request('/api/microwear/status');value=json.loads(body)
        self.assertEqual(status,200);self.assertEqual(value['protocol'],'microwear-battery/1');self.assertTrue(value['canStart'])
        self.assertTrue({'reserveWh','unitJ','reserveSource','microwear','processes'}.isdisjoint(value))
        self.assertNotIn('Access-Control-Allow-Origin',headers)
        self.assertEqual(self.post('/api/microwear/start')[0],200);self.assertEqual(self.post('/api/microwear/start')[0],409)
    def test_request_guards(self):
        for extra,expected in [({'Origin':'https://example.invalid'},403),({'X-Microwear-Token':'wrong'},403),({'Content-Type':'text/plain'},415)]:
            self.assertEqual(self.post('/api/microwear/start',extra=extra)[0],expected)
        self.assertEqual(self.request('/api/microwear/status',headers={'Host':'example.invalid'})[0],403)
        self.assertEqual(self.request('/api/microwear/status',headers={'Sec-Fetch-Site':'cross-site'})[0],403)
    def test_bad_body_and_run_identifier(self):
        self.assertEqual(self.post('/api/microwear/start',body=[])[0],400)
        self.assertEqual(self.post('/api/microwear/phase',body={'runId':[],'phase':'load'})[0],404)
        self.assertEqual(self.request('/api/microwear/run?runId=missing')[0],404)
    def test_static_tree_and_spa(self):
        self.assertEqual(self.request('/labs/morts/')[0],200);self.assertEqual(self.request('/labs')[0],200)
        listing=self.request('/listing/');self.assertEqual(listing[0],200);self.assertIn(b'<h1>Site</h1>',listing[2])
        self.assertNotIn(b'Directory listing',listing[2]);self.assertEqual(self.request('/link.txt')[0],403)
        self.assertEqual(self.request('/..%2Foutside.txt')[0],403);self.assertEqual(self.request('/missing.js')[0],404)


if __name__=='__main__':unittest.main()
