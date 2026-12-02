import test from 'node:test';
import assert from 'node:assert/strict';
import { METER_PROTOCOL, MeterClient, validateMeterReading } from '../public/labs/morts/meter.js';
const fixture = () => ({
 protocol:METER_PROTOCOL,runId:'test-run',state:'finished',provisional:false,phase:'finished',status:'ok',epochOriginMs:100000,
 battery:{designCapacityAh:6,fullChargeCapacityAh:5.7,cycleCount:400},gateFault:null,
 phases:[{name:'baseline',startMs:0,endMs:2000},{name:'load',startMs:2000,endMs:4000},{name:'recovery',startMs:4000,endMs:6000}],
 samples:Array.from({length:6},(_,i)=>({startMs:i*1000,endMs:(i+1)*1000,batteryCurrentA:i===2||i===3?2:1,batteryVoltageV:12,batteryTempC:35,soc:.6,externalConnected:false,charging:false})),
 sampleCount:6,coverageRequired:.999,minimumPhaseSamples:2,phaseCoverage:{baseline:1,load:1,recovery:1},phaseSampleCount:{baseline:2,load:2,recovery:2},
 loadSeconds:2,coveredLoadSeconds:2,coverage:1,grossBatteryEnergyJ:48,backgroundBatteryEnergyJ:24,incrementalBatteryEnergyJ:24,
 grossBatteryDischargeAh:4/3600,backgroundBatteryDischargeAh:2/3600,incrementalBatteryDischargeAh:2/3600,
});
test('battery integrals reproduce from raw readings and keep the run immutable',()=>{
 const r=validateMeterReading(fixture(),'test-run');assert.equal(r.incrementalBatteryEnergyJ,24);assert.ok(Object.isFrozen(r.samples));assert.ok(!('microwear' in r));
});
test('cross-run responses, changed capacity, overlaps, and false integrals are rejected',()=>{
 assert.throws(()=>validateMeterReading(fixture(),'another-run'));
 for(const mutate of [r=>r.samples[1].startMs=0,r=>r.samples[2].batteryCurrentA=NaN,r=>r.grossBatteryDischargeAh*=2,r=>r.incrementalBatteryEnergyJ=99,r=>r.phaseSampleCount.load=9,r=>r.phases[2].startMs=4001,r=>r.protocol='microwear-exposure/1']){
  const r=fixture();mutate(r);assert.throws(()=>validateMeterReading(r,'test-run'));
 }
 const r=fixture(),prior=fixture();r.battery.fullChargeCapacityAh=5.5;assert.throws(()=>validateMeterReading(r,'test-run',prior));
});
test('signed nonpositive contrast and meter fault records survive without becoming wear',()=>{
 const r=fixture();r.status='unresolved';r.gateFault='External power connected';r.backgroundBatteryEnergyJ=60;r.incrementalBatteryEnergyJ=-12;
 assert.equal(validateMeterReading(r,'test-run').incrementalBatteryEnergyJ,-12);
});
test('no load reports zero assigned benchmark exposure without pretending the page was free',()=>{
 const r=fixture();r.phases=r.phases.slice(0,1);r.samples=r.samples.slice(0,2);r.sampleCount=2;
 r.loadSeconds=r.coveredLoadSeconds=0;r.phaseSampleCount.load=r.phaseSampleCount.recovery=0;r.phaseCoverage.load=r.phaseCoverage.recovery=0;
 for(const key of Object.keys(r))if(/^(gross|background|incremental)Battery/.test(key))r[key]=0;
 assert.equal(validateMeterReading(r,'test-run').grossBatteryDischargeAh,0);
});
test('transport stays same origin and does not export the local session token',async()=>{
 const calls=[];const client=new MeterClient(async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>({protocol:METER_PROTOCOL,ready:true,canStart:true,sessionToken:'private-test-token'})};});
 const status=await client.status();assert.equal(status.canStart,true);assert.ok(!JSON.stringify(status).includes('private-test-token'));
 assert.equal(calls[0].url,'/api/microwear/status');assert.equal(calls[0].options.credentials,'same-origin');
});
