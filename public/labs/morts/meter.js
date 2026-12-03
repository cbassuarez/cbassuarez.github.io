export const METER_PROTOCOL = 'microwear-battery/1';
const PHASES = ['baseline', 'load', 'recovery'];
const finite = (n) => typeof n === 'number' && Number.isFinite(n);
const near = (a, b) => Math.abs(a - b) <= 1e-8 * Math.max(1e-3, Math.abs(a), Math.abs(b));
const fraction = (n) => finite(n) && n >= -1e-7 && n <= 1 + 1e-7;

export class MeterError extends Error {
  constructor(code, message) { super(message); this.name = 'MeterError'; this.code = code; }
}
function requireValue(condition, message) { if (!condition) throw new MeterError('invalid_response', message); }

export function validateMeterReading(data, expectedRunId, previous = null) {
  requireValue(data?.protocol === METER_PROTOCOL, 'Unsupported battery meter protocol.');
  requireValue(typeof expectedRunId === 'string' && expectedRunId.length > 0 && expectedRunId.length <= 128, 'A meter run identifier is required.');
  if (data.runId !== expectedRunId) throw new MeterError('mismatched_run', 'The meter response belongs to another run.');
  const finished = data.state === 'finished';
  requireValue((finished || data.state === 'recording') && data.provisional === !finished, 'Invalid meter finalization state.');
  requireValue(['ok', 'unresolved', 'unavailable'].includes(data.status), 'Invalid meter status.');
  requireValue(finite(data.epochOriginMs) && data.epochOriginMs > 0, 'Invalid meter origin.');
  const battery = data.battery;
  requireValue(battery && finite(battery.designCapacityAh) && battery.designCapacityAh > 0 && finite(battery.fullChargeCapacityAh) && battery.fullChargeCapacityAh > 0 && Number.isSafeInteger(battery.cycleCount) && battery.cycleCount >= 0, 'Missing battery capacity or cycle history.');
  requireValue(Array.isArray(data.phases) && data.phases.length > 0 && data.phases.length <= 3 && Array.isArray(data.samples), 'Meter phases and samples are required.');
  const phases = data.phases.map((phase, index) => {
    requireValue(phase?.name === PHASES[index] && finite(phase.startMs) && phase.startMs >= 0, 'Invalid meter phase order.');
    requireValue(phase.endMs === null ? !finished && index === data.phases.length - 1 : finite(phase.endMs) && phase.endMs >= phase.startMs, 'Invalid phase end.');
    requireValue(index === 0 ? near(phase.startMs, 0) : near(phase.startMs, data.phases[index - 1].endMs), 'Inconsistent phase boundary.');
    return Object.freeze({ ...phase });
  });
  requireValue(data.phase === (finished ? 'finished' : phases.at(-1).name) && (finished || phases.at(-1).endMs === null), 'Invalid open phase.');
  let lastEnd = 0;
  const samples = data.samples.map((sample) => {
    requireValue(finite(sample?.startMs) && finite(sample.endMs) && sample.startMs >= 0 && sample.endMs > sample.startMs && sample.startMs >= lastEnd - 1e-7, 'Invalid or overlapping sample intervals.');
    requireValue(finite(sample.batteryCurrentA) && finite(sample.batteryVoltageV) && sample.batteryVoltageV > 0 && finite(sample.batteryTempC) && sample.batteryTempC > -50 && sample.batteryTempC < 100 && fraction(sample.soc), 'Invalid battery reading.');
    requireValue(typeof sample.externalConnected === 'boolean' && typeof sample.charging === 'boolean', 'Unknown power source.');
    lastEnd = sample.endMs;
    return Object.freeze({ ...sample });
  });
  requireValue(data.sampleCount === samples.length && (!finished || lastEnd <= phases.at(-1).endMs + 1e-7), 'Inconsistent sample boundary or count.');
  requireValue(finite(data.coverageRequired) && data.coverageRequired > 0 && data.coverageRequired <= 1 && Number.isSafeInteger(data.minimumPhaseSamples) && data.minimumPhaseSamples >= 2, 'Invalid coverage requirement.');
  const spans = {};
  for (const name of PHASES) {
    const phase = phases.find((p) => p.name === name);
    let ms = 0, ah = 0, energy = 0, count = 0;
    if (phase) for (const sample of samples) {
      const duration = Math.min(sample.endMs, phase.endMs ?? Infinity) - Math.max(sample.startMs, phase.startMs);
      if (duration <= 0) continue;
      ms += duration; count++;
      ah += Math.max(0, sample.batteryCurrentA) * duration / 3_600_000;
      energy += Math.max(0, sample.batteryCurrentA) * sample.batteryVoltageV * duration / 1000;
    }
    requireValue(fraction(data.phaseCoverage?.[name]) && data.phaseSampleCount?.[name] === count, 'Inconsistent phase coverage or count.');
    if (phase?.endMs != null) requireValue(near(data.phaseCoverage[name], phase.endMs > phase.startMs ? ms / (phase.endMs - phase.startMs) : 0), 'Inconsistent phase coverage.');
    spans[name] = { ms, ah, energy };
  }
  const load = phases.find((p) => p.name === 'load'), noLoad = finished && !load;
  requireValue(finite(data.loadSeconds) && data.loadSeconds >= 0 && near(data.coveredLoadSeconds, spans.load.ms / 1000) && fraction(data.coverage), 'Inconsistent load duration.');
  if (load?.endMs != null) requireValue(near(data.loadSeconds, (load.endMs - load.startMs) / 1000), 'Load boundary does not match duration.');
  requireValue(near(data.coverage, data.loadSeconds > 0 ? data.coveredLoadSeconds / data.loadSeconds : noLoad ? 1 : 0), 'Inconsistent load coverage.');
  for (const [quantity, integral] of [['DischargeAh', spans.load.ah], ['EnergyJ', spans.load.energy]]) {
    const gross = data['grossBattery' + quantity], idle = data['backgroundBattery' + quantity], net = data['incrementalBattery' + quantity];
    requireValue(gross === null ? data.status !== 'ok' && spans.load.ms === 0 : finite(gross) && gross >= 0 && near(gross, integral), 'Battery integral does not reproduce from the raw intervals.');
    requireValue(idle === null ? net === null && data.status !== 'ok' : finite(idle) && idle >= 0 && finite(net) && near(net, gross - idle), 'Battery background arithmetic is inconsistent.');
  }
  if (previous && (previous.runId !== expectedRunId || previous.epochOriginMs !== data.epochOriginMs || previous.battery.designCapacityAh !== battery.designCapacityAh || previous.battery.fullChargeCapacityAh !== battery.fullChargeCapacityAh || data.sampleCount < previous.sampleCount || data.loadSeconds + 1e-7 < previous.loadSeconds || previous.state === 'finished' && !finished || !finished && PHASES.indexOf(data.phase) < PHASES.indexOf(previous.phase))) throw new MeterError('stale_reading', 'Stale meter response or changed accounting basis.');
  return Object.freeze({ ...data, battery: Object.freeze({ ...battery }), samples: Object.freeze(samples), phases: Object.freeze(phases) });
}

export class MeterClient {
  #fetch; #token = null; #runId = null; #last = null;
  constructor(fetcher = (...args) => globalThis.fetch(...args)) { this.#fetch = fetcher; }
  async #request(endpoint, body, keepalive = false) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await this.#fetch(`/api/microwear/${endpoint}`, { signal: controller.signal, cache: 'no-store', credentials: 'same-origin', ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Microwear-Token': this.#token }, body: JSON.stringify(body), keepalive }) });
      if (!response.ok) throw new MeterError('unavailable', `The local meter request failed (${response.status}).`);
      try { return await response.json(); } catch (error) { throw new MeterError(controller.signal.aborted ? 'unavailable' : 'invalid_response', controller.signal.aborted ? 'The local meter timed out.' : 'The local meter returned invalid JSON.'); }
    } catch (error) {
      if (error instanceof MeterError) throw error;
      throw new MeterError('unavailable', 'The local meter could not be reached.');
    } finally { clearTimeout(timeout); }
  }
  async status() {
    const data = await this.#request('status');
    requireValue(data?.protocol === METER_PROTOCOL && typeof data.ready === 'boolean', 'Unsupported local meter status.');
    requireValue(typeof data.sessionToken === 'string' && data.sessionToken.length > 0, 'The local meter session token is missing.');
    this.#token = data.sessionToken;
    const { sessionToken, ...metadata } = data;
    return Object.freeze(metadata);
  }
  async start() {
    if (this.#last?.state === 'recording') throw new MeterError('active_run', 'The current meter run must finish before another starts.');
    if (!this.#token) { const status = await this.status(); if (!status.ready) throw new MeterError('unavailable', status.reason || 'The local meter is not ready.'); }
    const data = await this.#request('start', {});
    const reading = validateMeterReading(data, data?.runId);
    requireValue(reading.state === 'recording' && reading.phase === 'baseline' && reading.runId !== this.#runId, 'The meter did not start a new baseline.');
    this.#runId = reading.runId; this.#last = reading; return reading;
  }
  async #read(endpoint, runId, body, keepalive = false) {
    if (!runId || runId !== this.#runId) throw new MeterError('mismatched_run', 'The requested meter run is not active in this page.');
    const data = await this.#request(endpoint, body, keepalive);
    if (runId !== this.#runId) throw new MeterError('mismatched_run', 'The response belongs to a previous meter run.');
    const reading = validateMeterReading(data, runId, this.#last);
    this.#last = reading; return reading;
  }
  async phase(runId, phase) {
    requireValue(['load', 'recovery'].includes(phase), 'Invalid requested meter phase.');
    const reading = await this.#read('phase', runId, { runId, phase });
    requireValue(reading.state === 'recording' && reading.phase === phase, 'The meter did not commit the requested phase.');
    return reading;
  }
  run(runId) { return this.#read(`run?runId=${encodeURIComponent(runId)}`, runId); }
  async finish(runId, reason = 'completed', { keepalive = false } = {}) {
    const reading = await this.#read('finish', runId, { runId, reason }, Boolean(keepalive));
    requireValue(reading.state === 'finished', 'The meter has not finalized this run.');
    return reading;
  }
}
