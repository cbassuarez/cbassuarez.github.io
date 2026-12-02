// Schmalstieg et al. (2014), cycle-capacity model for Sanyo UR18650E cells.
// This projects a measured battery-use profile onto that cell model. It is not a
// calibrated lifetime prediction for the visitor's battery or computer.
export const WEAR_MODEL_ID = 'schmalstieg-2014-sanyo-cycle/1';
export const REFERENCE_CAPACITY_AH = 2.15;
export const SERVICE_CAPACITY_LOSS = 0.20;
const PHASES = ['baseline', 'load', 'recovery'];
const SOURCE = 'https://raw.githubusercontent.com/NatLabRockies/BLAST-Lite/main/blast/models/nmc111_gr_Sanyo2Ah_2014.py';
// Full NREL transcription of the published cell's open-circuit-voltage curve.
const SOC = [0,0.008637153,0.026779514,0.044921875,0.063064236,0.081206597,0.099348958,0.117491319,0.135633681,0.153776042,0.171918403,0.190060764,0.208203125,0.226345486,0.244487847,0.262630208,0.280772569,0.298914931,0.317057292,0.335199653,0.353342014,0.371484375,0.389626736,0.407769097,0.425911458,0.444053819,0.462196181,0.480338542,0.498480903,0.516623264,0.534765625,0.552907986,0.571050347,0.589192708,0.607335069,0.625477431,0.643619792,0.661762153,0.679904514,0.698046875,0.716189236,0.734331597,0.752473958,0.770616319,0.788758681,0.806901042,0.825043403,0.843185764,0.861328125,0.879470486,0.897612847,0.915755208,0.933897569,0.952039931,0.970182292,0.988324653,0.998220486,1];
const OCV = [3.331,3.345014187,3.37917149,3.411603677,3.440585632,3.466289865,3.490268982,3.511315401,3.529946658,3.547197821,3.561688798,3.574972194,3.586357962,3.597053683,3.605506753,3.613442288,3.620342753,3.626380661,3.632073544,3.63690387,3.642079219,3.646909545,3.652084894,3.657605266,3.663470662,3.670198615,3.677444104,3.686759732,3.696420384,3.708323686,3.720572012,3.734372943,3.749553967,3.765252525,3.781123596,3.797857224,3.814590852,3.832532062,3.849783226,3.866861877,3.884458064,3.900846669,3.917752809,3.934831461,3.953462717,3.971921462,3.991415276,4.011771649,4.03195551,4.05196686,4.070770628,4.087849279,4.104237884,4.120108955,4.135980025,4.152541142,4.160649189,4.162];
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const nonnegative = (value) => finite(value) && value >= 0;
const fraction = (value) => finite(value) && value >= 0 && value <= 1;
const near = (a, b) => Math.abs(a - b) <= 1e-7;
const freeze = (value) => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
export class WearModelError extends Error {
  constructor(message) { super(message); this.name = 'WearModelError'; }
}
function requireValue(condition, message) { if (!condition) throw new WearModelError(message); }

export function openCircuitVoltage(soc) {
  requireValue(fraction(soc), 'State of charge must be a fraction from zero to one.');
  if (soc === 1) return OCV.at(-1);
  const i = SOC.findIndex((value, index) => index < SOC.length - 1 && soc >= value && soc <= SOC[index + 1]);
  return OCV[i] + (OCV[i + 1] - OCV[i]) * (soc - SOC[i]) / (SOC[i + 1] - SOC[i]);
}

function coefficient(rmsVoltage, dod) {
  return 7.348e-3 * (rmsVoltage - 3.667) ** 2 + 7.600e-4 + 4.081e-3 * dod;
}

// Exact constant-rate state advance for x = beta * sqrt(Q). Rationalizing the
// subtraction keeps infinitesimal increments from disappearing numerically.
export function advanceCycleLoss(priorLoss, beta, referenceThroughputAh) {
  requireValue(nonnegative(priorLoss) && nonnegative(beta) && nonnegative(referenceThroughputAh), 'Invalid cycle-loss state.');
  const dose = beta ** 2 * referenceThroughputAh;
  requireValue(finite(dose) && finite(priorLoss ** 2 + dose), 'Cycle-loss arithmetic overflow.');
  return dose === 0 ? 0 : dose / (Math.sqrt(priorLoss ** 2 + dose) + priorLoss);
}

function overlaps(samples, phase, observedEnd) {
  if (!phase) return [];
  const end = phase.endMs ?? observedEnd;
  return samples.flatMap((sample) => {
    const startMs = Math.max(phase.startMs, sample.startMs), endMs = Math.min(end, sample.endMs);
    return endMs > startMs ? [{ ...sample, startMs, endMs, seconds: (endMs - startMs) / 1000 }] : [];
  });
}

function phaseSummary(intervals, phase, observedEnd) {
  const coveredSeconds = intervals.reduce((sum, sample) => sum + sample.seconds, 0);
  const durationSeconds = phase ? ((phase.endMs ?? observedEnd) - phase.startMs) / 1000 : 0;
  return {
    coveredSeconds, durationSeconds, sampleCount: intervals.length,
    coverage: durationSeconds > 0 ? coveredSeconds / durationSeconds : 0,
    meanCurrentA: coveredSeconds > 0 ? intervals.reduce((sum, sample) => sum + sample.batteryCurrentA * sample.seconds, 0) / coveredSeconds : null,
  };
}

function profile(dischargeAh, rmsVoltage, designCapacityAh) {
  const dod = dischargeAh / designCapacityAh;
  return { dischargeAh, nominalDOD: dod, rmsOcvV: rmsVoltage,
    referenceThroughputAh: dischargeAh / designCapacityAh * REFERENCE_CAPACITY_AH,
    beta: coefficient(rmsVoltage, dod) };
}

function compareProfiles(actual, idle, priorLoss) {
  const grossCapacityLoss = advanceCycleLoss(priorLoss, actual.beta, actual.referenceThroughputAh);
  const idleCapacityLoss = advanceCycleLoss(priorLoss, idle.beta, idle.referenceThroughputAh);
  const incrementalCapacityLoss = grossCapacityLoss - idleCapacityLoss;
  return { priorLoss, grossCapacityLoss, idleCapacityLoss, incrementalCapacityLoss,
    grossMicrowear: grossCapacityLoss / SERVICE_CAPACITY_LOSS * 1e6,
    idleMicrowear: idleCapacityLoss / SERVICE_CAPACITY_LOSS * 1e6,
    signedMicrowear: incrementalCapacityLoss / SERVICE_CAPACITY_LOSS * 1e6 };
}

function idleProfile(intervals, startSoc, designCapacityAh, currentAt) {
  let ah = 0, voltageSquaredSeconds = 0;
  for (const sample of intervals) {
    const i0 = currentAt(sample.startMs), i1 = currentAt(sample.endMs);
    const deltaAh = (i0 + i1) / 2 * sample.seconds / 3600;
    // Mid-interval SOC integrates the linear current exactly to that instant.
    const midpointAh = ah + (3 * i0 + i1) / 8 * sample.seconds / 3600;
    const soc = startSoc - midpointAh / designCapacityAh;
    if (!fraction(soc)) return null;
    voltageSquaredSeconds += openCircuitVoltage(soc) ** 2 * sample.seconds;
    ah += deltaAh;
  }
  const seconds = intervals.reduce((sum, sample) => sum + sample.seconds, 0);
  return profile(ah, Math.sqrt(voltageSquaredSeconds / seconds), designCapacityAh);
}

export function accountBatteryWear(reading) {
  requireValue(reading?.protocol === 'microwear-battery/1' && ['recording', 'finished'].includes(reading.state), 'A battery-meter run is required.');
  requireValue(typeof reading.runId === 'string' && reading.runId.length > 0 && reading.provisional === (reading.state !== 'finished'), 'Invalid battery run identity or finalization.');
  requireValue(reading.gateFault === null || typeof reading.gateFault === 'string', 'The battery meter gate state is required.');
  requireValue(Array.isArray(reading.phases) && reading.phases.length > 0 && reading.phases.length <= 3 && Array.isArray(reading.samples), 'Battery phases and raw samples are required.');
  const battery = reading.battery;
  requireValue(battery && finite(battery.designCapacityAh) && battery.designCapacityAh > 0 && finite(battery.fullChargeCapacityAh) && battery.fullChargeCapacityAh > 0 && Number.isSafeInteger(battery.cycleCount) && battery.cycleCount >= 0, 'Battery design capacity, reported full-charge capacity and cycle count are required.');
  let previousEnd = 0;
  for (const [i, phase] of reading.phases.entries()) {
    requireValue(phase?.name === PHASES[i] && nonnegative(phase.startMs) && near(phase.startMs, previousEnd), 'Invalid phase order or continuity.');
    requireValue(phase.endMs === null ? reading.provisional && i === reading.phases.length - 1 : finite(phase.endMs) && phase.endMs >= phase.startMs, 'Invalid phase end.');
    previousEnd = phase.endMs;
  }
  const phases = Object.fromEntries(reading.phases.map((phase) => [phase.name, phase]));
  let observedEnd = 0;
  for (const sample of reading.samples) {
    requireValue(sample && nonnegative(sample.startMs) && finite(sample.endMs) && sample.endMs > sample.startMs && sample.startMs >= observedEnd, 'Invalid or overlapping battery interval.');
    requireValue(finite(sample.batteryCurrentA) && finite(sample.batteryVoltageV) && sample.batteryVoltageV > 0 && finite(sample.batteryTempC) && sample.batteryTempC > -273.15 && fraction(sample.soc), 'Invalid battery measurement.');
    observedEnd = sample.endMs;
  }
  requireValue(reading.provisional || observedEnd <= previousEnd + 1e-7, 'Battery intervals extend beyond the run.');
  const base = { modelId: WEAR_MODEL_ID, source: SOURCE, runId: reading.runId, provisional: reading.provisional,
    status: 'unresolved', microwear: null, serviceCapacityLoss: SERVICE_CAPACITY_LOSS,
    meaning: 'One microwear is one-millionth of a modeled 20% capacity-loss service budget, not a probability of computer failure.',
    assumptions: [
      'Sanyo UR18650E reference-cell cycling model transferred to this measured use profile; the visitor battery is not cell-matched.',
      'Reported full-charge/design-capacity shortfall is a starting-state proxy; all of it is assigned to cycling for the primary estimate.',
      'Actual and idle profiles advance the same starting state; calendar aging and future recharging are excluded.',
      'Pack discharge is normalized by design capacity and projected onto the 2.15 Ah reference cell.',
      'DOD is the entire observed load excursion; it is not reset at samples or polling boundaries.',
      'The tiny load excursion and this battery, temperature and C-rate are outside the model calibration; reported sensitivity is not a confidence interval.',
    ] };
  const unresolved = (reason) => freeze({ ...base, reason });
  if (!phases.load) {
    return reading.provisional ? unresolved('The load has not started.') : freeze({ ...base, status: 'estimated', microwear: 0, grossMicrowear: 0, idleMicrowear: 0, signedMicrowear: 0, reason: 'No load phase: assigned benchmark wear is zero, not total page wear.' });
  }
  if (reading.gateFault) return unresolved(String(reading.gateFault));
  if (reading.samples.some((sample) => sample.externalConnected !== false || sample.charging !== false || sample.batteryCurrentA <= 0)) return unresolved('An interval was not known to be battery-only discharge.');
  const intervals = Object.fromEntries(PHASES.map((name) => [name, overlaps(reading.samples, phases[name], observedEnd)]));
  const quality = Object.fromEntries(PHASES.map((name) => [name, phaseSummary(intervals[name], phases[name], observedEnd)]));
  const complete = (name) => quality[name].coverage >= 0.999 && quality[name].sampleCount >= 2;
  if (!complete('baseline') || !complete('load') || !reading.provisional && !complete('recovery')) return unresolved('The battery intervals do not sufficiently cover the idle/load comparison.');
  const load = intervals.load, seconds = quality.load.coveredSeconds;
  const actualAh = load.reduce((sum, sample) => sum + sample.batteryCurrentA * sample.seconds / 3600, 0);
  const rmsActual = Math.sqrt(load.reduce((sum, sample) => sum + openCircuitVoltage(sample.soc) ** 2 * sample.seconds, 0) / seconds);
  const actual = profile(actualAh, rmsActual, battery.designCapacityAh);
  const before = quality.baseline.meanCurrentA;
  const bracketed = complete('recovery');
  const after = bracketed ? quality.recovery.meanCurrentA : before;
  const t0 = (phases.baseline.startMs + phases.baseline.endMs) / 2;
  const t1 = bracketed ? (phases.recovery.startMs + (phases.recovery.endMs ?? observedEnd)) / 2 : t0 + 1;
  const currentAt = (time) => before + (after - before) * (time - t0) / (t1 - t0);
  const idle = idleProfile(load, load[0].soc, battery.designCapacityAh, currentAt);
  if (!idle || actual.nominalDOD > 1 || idle.nominalDOD > 1) return unresolved('The projected profile leaves the reference model state-of-charge domain.');
  const reportedCapacityLoss = Math.max(0, 1 - battery.fullChargeCapacityAh / battery.designCapacityAh);
  const result = compareProfiles(actual, idle, reportedCapacityLoss);
  const allocationSensitivity = [1, 0.5, 0.25].map((cyclingAllocation) => ({ cyclingAllocation, ...compareProfiles(actual, idle, reportedCapacityLoss * cyclingAllocation) }));
  const idleAlternatives = [before, after].map((currentA) => {
    const alternate = idleProfile(load, load[0].soc, battery.designCapacityAh, () => currentA);
    return alternate ? compareProfiles(actual, alternate, reportedCapacityLoss).signedMicrowear : null;
  });
  const temperatures = load.map((sample) => sample.batteryTempC);
  const meanBatteryTempC = load.reduce((sum, sample) => sum + sample.batteryTempC * sample.seconds, 0) / seconds;
  const meanDischargeCrate = actualAh * 3600 / seconds / battery.designCapacityAh;
  return freeze({ ...base, ...result, status: result.signedMicrowear > 0 ? 'estimated' : 'unresolved',
    microwear: result.signedMicrowear > 0 ? result.signedMicrowear : null,
    reason: result.signedMicrowear > 0 ? 'Published-model estimate driven by this run; transfer to this battery is unvalidated.' : 'The model does not resolve positive wear above the idle estimate.',
    loadSeconds: seconds, actual, idle, reportedCapacityLoss,
    reportedCycleCount: battery.cycleCount, priorState: { source: 'reported-capacity-shortfall', cyclingAllocation: 1, priorLoss: reportedCapacityLoss },
    idleMethod: bracketed ? 'linear-bracketing-current' : 'baseline-current-only-provisional',
    quality, sensitivity: { allocation: allocationSensitivity, baselineOnlyMicrowear: idleAlternatives[0], recoveryOnlyMicrowear: bracketed ? idleAlternatives[1] : null, interpretation: 'Declared state/idle-estimator sensitivity; not a confidence interval.' },
    applicability: { cellMatched: false, calibrationTemperatureC: 35, calibrationCrate: 1,
      meanBatteryTempC, minBatteryTempC: Math.min(...temperatures), maxBatteryTempC: Math.max(...temperatures), meanDischargeCrate,
      measuredNominalDOD: actual.nominalDOD, referenceMicrocycleValidated: false,
      reportedStateBeyondServiceLimit: reportedCapacityLoss >= SERVICE_CAPACITY_LOSS },
  });
}
