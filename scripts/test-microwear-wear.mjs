import test from 'node:test';
import assert from 'node:assert/strict';
import { accountBatteryWear, advanceCycleLoss, openCircuitVoltage, WearModelError, WEAR_MODEL_ID } from '../public/labs/morts/wear-model.js';

function run(loadSeconds = 30, intervalSeconds = 1, { idleA = 1, loadA = 3, recoveryA = idleA } = {}) {
  const before = 2, endLoad = before + loadSeconds, end = endLoad + 2;
  const phases = [
    { name: 'baseline', startMs: 0, endMs: before * 1000 },
    { name: 'load', startMs: before * 1000, endMs: endLoad * 1000 },
    { name: 'recovery', startMs: endLoad * 1000, endMs: end * 1000 },
  ];
  const samples = [];
  for (let t = 0; t < end; t += intervalSeconds) {
    samples.push({ startMs: t * 1000, endMs: Math.min(t + intervalSeconds, end) * 1000,
      batteryCurrentA: t < before ? idleA : t < endLoad ? loadA : recoveryA,
      batteryVoltageV: 12, batteryTempC: 35, soc: 0.480338542,
      externalConnected: false, charging: false });
  }
  return { protocol: 'microwear-battery/1', runId: 'test-run', state: 'finished', provisional: false, gateFault: null,
    battery: { designCapacityAh: 6, fullChargeCapacityAh: 5.52, cycleCount: 595 }, phases, samples };
}
const near = (a, b, epsilon = 1e-10) => assert.ok(Math.abs(a - b) <= epsilon * Math.max(1, Math.abs(a), Math.abs(b)), `${a} != ${b}`);

test('published lookup and square-root law preserve cumulative state and tiny increments', () => {
  assert.equal(openCircuitVoltage(0), 3.331);
  assert.equal(openCircuitVoltage(1), 4.162);
  near(openCircuitVoltage(0.480338542), 3.686759732);
  near(openCircuitVoltage((0.462196181 + 0.480338542) / 2), (3.677444104 + 3.686759732) / 2);
  const prior = 0.08, beta = 0.002;
  const first = advanceCycleLoss(prior, beta, 10);
  const second = advanceCycleLoss(prior + first, beta, 20);
  near(first + second, advanceCycleLoss(prior, beta, 30));
  assert.ok(advanceCycleLoss(prior, beta, 1e-14) > 0);
  assert.equal(advanceCycleLoss(prior, beta, 0), 0);
  near(advanceCycleLoss(0, beta, 25), beta * 5);
});

test('actual run inputs determine throughput and modeled loss from a shared prior state', () => {
  const input = run(), result = accountBatteryWear(input);
  assert.equal(result.modelId, WEAR_MODEL_ID);
  assert.equal(result.status, 'estimated');
  near(result.reportedCapacityLoss, 0.08);
  near(result.actual.dischargeAh, 3 * 30 / 3600);
  near(result.actual.referenceThroughputAh, (3 * 30 / 3600) / 6 * 2.15);
  near(result.actual.nominalDOD, (3 * 30 / 3600) / 6);
  near(result.actual.rmsOcvV, 3.686759732);
  const beta = 0.007348 * (3.686759732 - 3.667) ** 2 + 0.000760 + 0.004081 * result.actual.nominalDOD;
  const expectedLoss = Math.sqrt(0.08 ** 2 + beta ** 2 * result.actual.referenceThroughputAh) - 0.08;
  near(result.grossCapacityLoss, expectedLoss);
  near(result.grossMicrowear - result.idleMicrowear, result.microwear);
  near(result.incrementalCapacityLoss / 0.20 * 1e6, result.microwear);
  assert.equal(result.applicability.cellMatched, false);
  assert.equal(result.applicability.referenceMicrocycleValidated, false);
  assert.ok(result.sensitivity.allocation[2].signedMicrowear > result.microwear);
  assert.ok(Object.isFrozen(result.sensitivity.allocation));
  input.battery.fullChargeCapacityAh = 1;
  near(result.priorState.priorLoss, 0.08);
});

test('early stop changes the amount; polling and interval partition do not reset the excursion', () => {
  const short = accountBatteryWear(run(10));
  const full = accountBatteryWear(run(30));
  const split = accountBatteryWear(run(30, 0.5));
  assert.ok(short.microwear > 0 && full.microwear > short.microwear);
  near(split.actual.nominalDOD, full.actual.nominalDOD);
  near(split.grossMicrowear, full.grossMicrowear);
  near(split.microwear, full.microwear, 1e-7);
  assert.deepEqual(accountBatteryWear(run(30)), full);
});

test('bracketing idle estimates are explicit and provisional baseline-only results stay provisional', () => {
  const final = run(30, 1, { idleA: 1, loadA: 3, recoveryA: 2 });
  const result = accountBatteryWear(final);
  assert.equal(result.idleMethod, 'linear-bracketing-current');
  near(result.idle.dischargeAh, 1.5 * 30 / 3600);
  assert.ok(result.sensitivity.baselineOnlyMicrowear > result.microwear);
  assert.ok(result.sensitivity.recoveryOnlyMicrowear < result.microwear);
  const live = run(10);
  live.state = 'recording'; live.provisional = true;
  live.phases.pop(); live.phases[1].endMs = null;
  live.samples = live.samples.filter((sample) => sample.endMs <= 12000);
  const provisional = accountBatteryWear(live);
  assert.equal(provisional.status, 'estimated');
  assert.equal(provisional.provisional, true);
  assert.equal(provisional.idleMethod, 'baseline-current-only-provisional');
  assert.equal(provisional.sensitivity.recoveryOnlyMicrowear, null);
});

test('AC, charging, missing coverage and sticky faults cannot produce a wear bill', () => {
  for (const patch of [{ externalConnected: true }, { charging: true }, { externalConnected: null }, { batteryCurrentA: -1 }]) {
    const data = run(); Object.assign(data.samples[3], patch);
    const result = accountBatteryWear(data);
    assert.equal(result.status, 'unresolved'); assert.equal(result.microwear, null);
  }
  const gap = run(); gap.samples.splice(4, 1);
  assert.equal(accountBatteryWear(gap).microwear, null);
  assert.equal(accountBatteryWear({ ...run(), gateFault: 'Power source changed.' }).microwear, null);
  const negative = accountBatteryWear(run(30, 1, { idleA: 3, loadA: 1 }));
  assert.equal(negative.status, 'unresolved');
  assert.equal(negative.microwear, null);
  assert.ok(negative.signedMicrowear < 0);
  const zero = run(); zero.phases = zero.phases.slice(0, 1); zero.samples = zero.samples.slice(0, 2);
  assert.equal(accountBatteryWear(zero).microwear, 0);
});

test('malformed values are rejected, including nonfinite data and missing model state', () => {
  for (const mutate of [
    (data) => { data.battery.designCapacityAh = 0; },
    (data) => { data.battery.fullChargeCapacityAh = NaN; },
    (data) => { data.battery.cycleCount = '595'; },
    (data) => { delete data.gateFault; },
    (data) => { data.samples[0].soc = 1.1; },
    (data) => { data.samples[0].batteryCurrentA = Infinity; },
    (data) => { data.samples[1].startMs = 0; },
    (data) => { data.phases[1].startMs = 1; },
  ]) { const data = run(); mutate(data); assert.throws(() => accountBatteryWear(data), WearModelError); }
  assert.throws(() => openCircuitVoltage(-1), WearModelError);
  assert.throws(() => advanceCycleLoss(1, 1e300, 1e300), WearModelError);
});
