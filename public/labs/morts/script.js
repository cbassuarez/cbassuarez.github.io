import { MAX_LOAD_MS, SEED_DIGEST, validateSnapshot, verifyLastStep } from './accounting.js';
import { MeterClient } from './meter.js';
import { accountBatteryWear } from './wear-model.js';

const $ = (id) => document.getElementById(id);
const IDLE_MS = 8000;
const workerCount = Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
const empty = () => ({ rounds: 0, occupiedMs: 0, elapsedMs: 0, digest: SEED_DIGEST, previousDigest: SEED_DIGEST, inputBytes: 0 });
const meter = new MeterClient();
const format = (n) => new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 }).format(n);
const help = $('help-dialog'), receipt = $('record-dialog'), canvas = $('stage');
const context = canvas.getContext('2d');
let metadata = null, active = null, sequence = 0, phase = 'ready', connecting = false;
const displays = new Map();
let reconnectTimer = 0;

// A display catches up to readings already received. Time alone adds no dose.
function displayReading(id, value, suffix = '', final = false) {
  const display = displays.get(id) || { value: null, target: null, frame: 0 };
  displays.set(id, display);
  if (value === display.target && !final) return;
  cancelAnimationFrame(display.frame); display.target = value;
  const paint = (n) => { $(id).textContent = Number.isFinite(n) ? format(n) + suffix : '—'; };
  if (!Number.isFinite(value)) { display.value = null; paint(null); return; }
  if (final || display.value === null || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    display.value = value; paint(value); return;
  }
  const from = display.value, started = performance.now();
  function frame(now) {
    const fraction = Math.min(1, (now - started) / 750);
    display.value = from + (value - from) * fraction; paint(display.value);
    if (fraction < 1) display.frame = requestAnimationFrame(frame);
  }
  display.frame = requestAnimationFrame(frame);
}

function showPhase(next, text) {
  phase = next; document.body.dataset.phase = next;
  $('phase-title').textContent = ({ connecting: 'Starting meter', baseline: 'Baseline', load: 'Benchmark running', stopping: 'Stopping benchmark', recovery: 'Recovery', report: 'Report' })[next] || 'Definition';
  $('phase-copy').textContent = text || ({ baseline: 'The meter is recording the idle period.', load: `${workerCount} CPU worker${workerCount === 1 ? '' : 's'} running. The meter records this battery’s discharge.`, recovery: 'The workers have terminated. Recording the idle comparison.', report: 'Modeled battery wear attributable to this run.' })[next] || '';
  $('status-text').textContent = ({ ready: 'meter connected', connecting: 'starting meter', baseline: 'benchmark idle · meter recording', load: 'benchmark running · meter recording', stopping: 'terminating workers', recovery: 'benchmark stopped · meter recording', report: 'benchmark stopped' })[next];
  if (active) active.phaseStarted = performance.now();
  render();
}
function clearTimers(run) {
  for (const key of ['phaseTimer', 'clockTimer', 'pollTimer', 'deadlineTimer', 'flushTimer']) clearTimeout(run[key]);
}
function terminateWorkers(run) {
  for (const item of run.workers) {
    if (item.worker) { item.worker.onmessage = null; item.worker.onerror = null; item.worker.terminate(); item.worker = null; }
  }
}
function totals(run) {
  return run.workers.reduce((sum, item) => ({ rounds: sum.rounds + item.snapshot.rounds, occupiedMs: sum.occupiedMs + item.snapshot.occupiedMs }), { rounds: 0, occupiedMs: 0 });
}
function publish(run) {
  $('run-record').textContent = JSON.stringify({
    version: 9, workloadId: 'sha256-chain64-v1', seedText: 'microwear/v6', seedDigest: SEED_DIGEST,
    browserEpochOriginMs: run.epochOriginMs, browserElapsedMs: performance.now() - run.origin,
    reason: run.reason, meter: run.reading, meterMetadata: run.metadata,
    workers: run.workers.map(({ id, snapshot, checkpoints, done, verified }) => ({ id, snapshot, checkpoints, done, verified })),
    workload: totals(run), errors: run.errors,
    wear: run.reading ? accountBatteryWear(run.reading) : null,
    scope: 'Actual battery discharge during this run, compared with bracketing idle and evaluated with Schmalstieg’s Sanyo cycling-capacity-fade model. Transferred-cell estimate, not measured capacity loss or whole-device failure probability.',
  });
}
function render() {
  const run = active;
  if (!run || $('experiment').hidden) return;
  const reading = run.reading;
  const wear = reading ? accountBatteryWear(reading) : null;
  const final = Boolean(run.final || reading?.state === 'finished');
  displayReading('microwear-value', wear?.microwear ?? null, '', final);
  displayReading('net-energy', reading?.incrementalBatteryEnergyJ ?? null, ' J', final);
  $('microwear-label').textContent = `microwear · modeled battery wear${reading?.provisional ? ' · provisional' : ''}`;
  $('measurement-status').textContent = wear?.microwear != null ? 'Schmalstieg (2014) · published NMC-cell model, extrapolated to this battery.' : wear?.reason || 'Waiting for this run’s battery readings.';
  const scenarios = wear?.sensitivity?.allocation?.map((item) => item.signedMicrowear).filter(Number.isFinite) || [];
  $('model-sensitivity').hidden = phase !== 'report' || !scenarios.length;
  $('model-sensitivity').textContent = scenarios.length ? `Starting-state scenarios: ${format(Math.min(...scenarios))}–${format(Math.max(...scenarios))} µwear. These are assumption checks, not confidence limits.` : '';
  $('gross-energy').textContent = Number.isFinite(reading?.grossBatteryDischargeAh) ? `${format(reading.grossBatteryDischargeAh * 1000)} mAh` : '—';
  $('background-energy').textContent = Number.isFinite(reading?.backgroundBatteryDischargeAh) ? `${format(reading.backgroundBatteryDischargeAh * 1000)} mAh` : '—';
  const temperatures = (reading?.samples || []).map((sample) => sample.batteryTempC).filter(Number.isFinite);
  $('battery-temperature').textContent = temperatures.length ? `${format(Math.min(...temperatures))}–${format(Math.max(...temperatures))} °C` : '—';
  $('gross-wear').textContent = Number.isFinite(wear?.grossMicrowear) ? `${format(wear.grossMicrowear)} µwear` : '—';
  $('idle-wear').textContent = Number.isFinite(wear?.idleMicrowear) ? `${format(wear.idleMicrowear)} µwear` : '—';
  $('meter-coverage').textContent = Number.isFinite(reading?.coverage) ? `${(reading.coverage * 100).toFixed(1)}%` : '—';
  $('battery-capacity').textContent = `${format(run.metadata.battery.fullChargeCapacityAh / run.metadata.battery.designCapacityAh * 100)}% of design`;
  const seconds = Math.max(0, (performance.now() - run.phaseStarted) / 1000);
  $('clock').textContent = phase === 'report' ? `${(run.elapsedMs / 1000).toFixed(1)} s visit · ${run.reason}` : ['baseline', 'recovery'].includes(phase) ? `${Math.min(8, seconds).toFixed(1)} / 8 s` : phase === 'load' ? `${Math.min(30, seconds).toFixed(1)} / 30 s` : '';
  draw(reading);
}
function draw(reading) {
  if (!context) return;
  const rect = canvas.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
  context.setTransform(dpr, 0, 0, dpr, 0, 0); context.clearRect(0, 0, rect.width, rect.height);
  const samples = reading?.samples || [], phases = reading?.phases || [];
  const totalMs = phase === 'report' ? Math.max(1, ...phases.map((p) => p.endMs || p.startMs)) : 46000;
  const maxW = Math.max(1, ...samples.map((p) => Math.max(0, p.batteryCurrentA) * p.batteryVoltageV));
  const bottom = rect.height - 10, top = 15;
  const x = (ms) => Math.min(rect.width, Math.max(0, ms / totalMs * rect.width));
  const y = (watts) => bottom - watts / maxW * (bottom - top);
  context.strokeStyle = '#ddd'; context.lineWidth = 1; context.beginPath(); context.moveTo(0, bottom); context.lineTo(rect.width, bottom); context.stroke();
  for (const item of phases.slice(1)) { context.beginPath(); context.moveTo(x(item.startMs), top); context.lineTo(x(item.startMs), bottom); context.stroke(); }
  context.fillStyle = '#666'; context.font = '12px sans-serif'; context.fillText(`${format(maxW)} W`, 0, 11);
  context.strokeStyle = '#1c1c1c'; context.beginPath();
  let lastEnd = null;
  for (const item of samples) {
    if (lastEnd === null || item.startMs - lastEnd > 1000) context.moveTo(x(item.startMs), y(Math.max(0, item.batteryCurrentA) * item.batteryVoltageV));
    else context.lineTo(x(item.startMs), y(Math.max(0, item.batteryCurrentA) * item.batteryVoltageV));
    context.lineTo(x(item.endMs), y(Math.max(0, item.batteryCurrentA) * item.batteryVoltageV)); lastEnd = item.endMs;
  }
  context.stroke();
}
async function connect(attempt = 0) {
  if (connecting || active && phase !== 'report') return;
  clearTimeout(reconnectTimer);
  connecting = true; $('action-connect').hidden = true; $('action-run').disabled = true;
  try {
    const status = await meter.status();
    if (!status.ready) {
      $('meter-note').textContent = 'The battery meter is initializing.';
      if (attempt < 5) reconnectTimer = setTimeout(() => connect(attempt + 1), 1000);
      else throw new Error('The local meter has no usable readings.');
      return;
    }
    metadata = status;
    $('meter-note').textContent = status.canStart ? `Battery meter connected · ${format(status.battery.designCapacityAh)} Ah design capacity. This run supplies its own discharge measurements.` : 'Battery meter connected. Unplug the charger to measure this run’s battery discharge.';
    $('startup-error').hidden = true; $('action-run').disabled = !status.canStart; $('status-text').textContent = status.canStart ? 'battery meter connected' : 'waiting for battery power';
    if (!status.canStart) reconnectTimer = setTimeout(() => connect(), 2000);
  } catch {
    metadata = null;
    $('meter-note').textContent = 'A local meter is required to record this run.';
    $('startup-error').textContent = 'Open this page through the local measurement helper. Setup instructions are in “about”. No reference result will be substituted.';
    $('startup-error').hidden = false; $('action-connect').hidden = false; $('status-text').textContent = 'meter unavailable';
  } finally { connecting = false; }
}
function acceptReading(run, reading) {
  if (active !== run || run.final && reading.provisional) return;
  run.reading = reading; render();
}
async function poll(run) {
  if (active !== run || run.final || !run.runId) return;
  try {
    const reading = await meter.run(run.runId); acceptReading(run, reading);
    if (reading.gateFault && !run.ending && !run.finishing) stop('battery measurement interrupted');
  }
  catch { if (!run.finishing && !run.final) run.errors.push('A meter update failed. No value was substituted.'); }
  if (active === run && !run.final) run.pollTimer = setTimeout(() => poll(run), 1000);
}
async function begin() {
  if (phase !== 'ready' || !metadata) return;
  const run = { sequence: ++sequence, epochOriginMs: Date.now(), origin: performance.now(), phaseStarted: performance.now(), metadata, reading: null, workers: [], errors: [], reason: '', final: false, ending: false, cancelled: false };
  active = run;
  clearTimeout(reconnectTimer); displayReading('microwear-value', null); displayReading('net-energy', null);
  $('threshold').hidden = true; $('experiment').hidden = false; $('account').hidden = false;
  $('action-stop').hidden = false; $('action-stop').disabled = false;
  $('action-again').hidden = true; $('action-record').hidden = true; $('reference-link').hidden = true; $('report-note').hidden = true;
  showPhase('connecting');
  try {
    const started = await meter.start(); run.runId = started.runId;
    if (active !== run || run.cancelled) {
      const reading = await meter.finish(run.runId, 'cancelled before load', { keepalive: true });
      if (active === run) { acceptReading(run, reading); publish(run); }
      return;
    }
    showPhase('baseline'); $('action-stop').focus({ preventScroll: true });
    run.clockTimer = setInterval(render, 250); poll(run);
    run.phaseTimer = setTimeout(() => beginLoad(run), IDLE_MS);
  } catch { run.errors.push('The local meter could not start this run.'); freeze(run, 'meter start failed'); }
}
async function beginLoad(run) {
  if (active !== run || run.final) return;
  try {
    acceptReading(run, await meter.phase(run.runId, 'load'));
    if (active !== run || run.final || run.finishing || run.cancelled) return;
    showPhase('load');
    for (let id = 0; id < workerCount; id++) {
      const item = { id, snapshot: empty(), checkpoints: [], done: false, worker: null, verified: null };
      run.workers.push(item);
      item.worker = new Worker(new URL('./workload.js', import.meta.url), { type: 'module' });
      item.worker.onmessage = ({ data }) => {
        if (active !== run || run.final || item.done) return;
        try {
          if (data.type === 'error') throw new Error(data.message);
          if (!['snapshot', 'done'].includes(data.type)) return;
          item.snapshot = validateSnapshot(data, item.snapshot);
          item.checkpoints.push({ ...item.snapshot, receivedEpochMs: Date.now() });
          if (data.type === 'done') { item.done = true; item.worker.terminate(); item.worker = null; }
          render();
          if (run.workers.length === workerCount && run.workers.every((p) => p.done)) endLoad(run, run.reason || 'completed');
        } catch { run.errors.push('A workload checkpoint failed validation.'); endLoad(run, 'workload interrupted'); }
      };
      item.worker.onerror = () => { run.errors.push('A workload worker failed.'); endLoad(run, 'workload interrupted'); };
      item.worker.postMessage({ type: 'start', durationMs: MAX_LOAD_MS });
    }
    run.deadlineTimer = setTimeout(() => stop('deadline reached'), MAX_LOAD_MS + 500);
  } catch { run.errors.push('The meter could not mark the load interval.'); finish(run, 'meter interval failed'); }
}
async function endLoad(run, reason) {
  if (active !== run || run.final || run.ending) return;
  run.ending = true; run.reason = reason; clearTimeout(run.deadlineTimer); clearTimeout(run.flushTimer); terminateWorkers(run);
  showPhase('stopping');
  try {
    acceptReading(run, await meter.phase(run.runId, 'recovery'));
    if (active !== run || run.final || run.finishing || run.cancelled) return;
    showPhase('recovery'); $('action-stop').disabled = false;
    run.phaseTimer = setTimeout(() => finish(run, reason), IDLE_MS);
  } catch { run.errors.push('The meter could not record the idle comparison.'); finish(run, 'meter interval failed'); }
}
function stop(reason = 'stopped by you') {
  const run = active;
  if (!run || run.final) return;
  if (phase === 'connecting') { run.cancelled = true; freeze(run, 'cancelled before load'); return; }
  clearTimeout(run.phaseTimer);
  if (phase === 'load') {
    run.reason = reason; showPhase('stopping'); $('action-stop').disabled = true;
    for (const item of run.workers) item.worker?.postMessage({ type: 'stop' });
    run.flushTimer = setTimeout(() => endLoad(run, reason), 500);
  } else if (phase === 'baseline' || phase === 'recovery') finish(run, reason);
}
async function finish(run, reason) {
  if (active !== run || run.final || run.finishing) return;
  run.finishing = true; clearTimers(run); terminateWorkers(run); $('action-stop').disabled = true;
  try { acceptReading(run, await meter.finish(run.runId, reason)); }
  catch { run.errors.push('The final meter account is unavailable.'); run.reading = null; }
  await Promise.all(run.workers.map(async (item) => {
    try { item.verified = item.snapshot.rounds ? await verifyLastStep(item.snapshot) : null; } catch { item.verified = null; }
  }));
  if (active === run) freeze(run, run.cancelled ? run.reason : reason);
}
function freeze(run, reason) {
  if (active !== run) return;
  clearTimers(run); terminateWorkers(run); run.final = true; run.reason = reason; run.elapsedMs = performance.now() - run.origin;
  showPhase('report'); $('action-stop').hidden = true; $('action-again').hidden = false; $('action-record').hidden = false; $('reference-link').hidden = false;
  const note = $('report-note'); note.textContent = run.errors.join(' '); note.hidden = !note.textContent;
  publish(run); $('action-again').focus({ preventScroll: true });
}
function abandon(reason) {
  const run = active;
  if (!run || run.final) return;
  run.cancelled = true; clearTimers(run); terminateWorkers(run); run.reading = null;
  run.errors.push('The page left the controlled measurement. The account remains unresolved until the meter closes it.');
  freeze(run, reason);
  if (run.finishing) return;
  if (run.runId) meter.finish(run.runId, reason, { keepalive: true }).then((reading) => {
    if (active === run) { run.reading = reading; render(); publish(run); }
  }).catch(() => {});
}
function newRun() {
  if (phase !== 'report') return;
  active = null; sequence++;
  $('experiment').hidden = true; $('threshold').hidden = false; showPhase('ready'); connect();
}
function openRecord() {
  if (!active?.final) return;
  const reading = active.reading;
  const wear = reading ? accountBatteryWear(reading) : null;
  $('record-description').textContent = wear?.microwear != null ? `${format(wear.microwear)} microwear` : 'Wear not resolved';
  $('record-facts').textContent = wear?.microwear === 0 ? 'The benchmark stopped before computation. No benchmark wear is assigned.' : wear?.microwear != null ? `This run’s modeled capacity loss is ${format(wear.microwear * wear.serviceCapacityLoss / 10_000)}% of initial battery capacity, above the idle comparison.` : wear?.reason || 'The battery account could not be resolved.';
  $('record-dose').textContent = Number.isFinite(reading?.incrementalBatteryDischargeAh) ? `Measured battery discharge relative to idle: ${format(reading.incrementalBatteryDischargeAh * 1000)} mAh.` : '';
  const scenarios = wear?.sensitivity?.allocation?.map((item) => item.signedMicrowear).filter(Number.isFinite) || [];
  $('record-assumptions').hidden = !scenarios.length;
  $('record-assumptions').textContent = scenarios.length ? `Starting-state scenarios give ${format(Math.min(...scenarios))}–${format(Math.max(...scenarios))} microwear. These reflect assumptions about prior wear, not confidence limits. The published cell model is extrapolated to this battery.` : '';
  receipt.showModal();
}
$('action-run').addEventListener('click', begin);
$('action-connect').addEventListener('click', () => connect());
$('action-again').textContent = 'new run'; $('action-again').addEventListener('click', newRun);
$('action-stop').addEventListener('click', () => stop());
$('help-open').addEventListener('click', () => { if (active && !active.final) abandon('about opened'); help.showModal(); });
for (const id of ['help-close', 'help-dismiss']) $(id).addEventListener('click', () => help.close());
for (const id of ['record-close', 'record-dismiss']) $(id).addEventListener('click', () => receipt.close());
$('action-record').addEventListener('click', openRecord);
$('action-download').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([$('run-record').textContent + '\n'], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = 'microwear-metered-run.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) abandon('page hidden'); });
window.addEventListener('pagehide', () => abandon('page left'));
window.addEventListener('resize', render, { passive: true });
connect(); help.showModal();
