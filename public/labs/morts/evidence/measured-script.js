import { MAX_LOAD_MS, SEED_DIGEST, validateSnapshot, summarizeSnapshot, verifyLastStep } from './accounting.js';

const $ = (id) => document.getElementById(id);
const BEFORE_MS = 8000, AFTER_MS = 8000, TOTAL_MS = BEFORE_MS + MAX_LOAD_MS + AFTER_MS;
const empty = () => ({ rounds: 0, occupiedMs: 0, elapsedMs: 0, digest: SEED_DIGEST, previousDigest: SEED_DIGEST, inputBytes: 0 });
let worker = null, record = null, latest = empty(), origin = 0, phaseStart = 0;
let phaseTimer, progressTimer, deadlineTimer, flushTimer;
let phase = 'ready', pendingStop = null, finishing = false;
const help = $('help-dialog'), receipt = $('record-dialog');
const canvas = $('stage'), ctx = canvas.getContext('2d');
const number = new Intl.NumberFormat('en-US');
const titles = { baseline: 'Before the work', load: 'At your expense', recovery: 'The request has ended', report: 'This was the work you supplied.' };
const copies = {
  baseline: 'The benchmark is idle. The page is still open.',
  load: 'Your processor is computing this chain because this page asked it to.',
  recovery: 'The worker has stopped. The page is still open.',
  report: 'This page requested the computation. Your machine performed it.',
};

const offset = () => Math.max(0, performance.now() - origin);
function clearTimers() {
  clearTimeout(phaseTimer); clearTimeout(deadlineTimer); clearTimeout(flushTimer); clearInterval(progressTimer);
}
function terminate() {
  if (worker) { worker.onmessage = null; worker.onerror = null; worker.terminate(); worker = null; }
}
function closePhase(at) {
  const previous = record?.phases.at(-1);
  if (previous && previous.endMs === null) previous.endMs = at;
}
function setPhase(next) {
  const at = record ? offset() : 0;
  closePhase(at);
  phase = next; phaseStart = performance.now();
  document.body.dataset.phase = phase;
  if (['baseline', 'load', 'recovery'].includes(next)) record.phases.push({ name: next, startMs: at, endMs: null });
  if (titles[next]) { $('phase-title').textContent = titles[next]; $('phase-copy').textContent = copies[next]; }
  $('status-text').textContent = ({ ready: 'no benchmark work yet', baseline: 'benchmark idle', load: 'one worker at work', recovery: 'workload stopped', report: 'workload stopped' })[next];
  update();
}
function update() {
  $('rounds').textContent = number.format(latest.rounds);
  $('occupied').textContent = `${(latest.occupiedMs / 1000).toFixed(2)} s`;
  const duration = phase === 'load' ? MAX_LOAD_MS : BEFORE_MS;
  if (phase === 'report') $('clock').textContent = `${(record.elapsedMs / 1000).toFixed(1)} s visit · ${record.reason}`;
  else $('clock').textContent = `${Math.min(duration / 1000, (performance.now() - phaseStart) / 1000).toFixed(1)} / ${duration / 1000} s`;
  draw();
}
function draw() {
  if (!ctx || $('experiment').hidden) return;
  const rect = canvas.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
    canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const w = rect.width, h = rect.height, bottom = h - 10, top = 14;
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(17,17,17,.12)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, bottom); ctx.lineTo(w, bottom); ctx.stroke();
  const x = (ms) => Math.min(w, Math.max(0, ms / TOTAL_MS * w));
  for (const boundary of [BEFORE_MS, BEFORE_MS + MAX_LOAD_MS]) {
    ctx.beginPath(); ctx.moveTo(x(boundary), top); ctx.lineTo(x(boundary), bottom + 4); ctx.stroke();
  }
  if (!record) return;
  const points = [{ timeMs: 0, value: 0 }];
  let previous = empty();
  for (const sample of record.checkpoints) {
    const elapsedDelta = sample.elapsedMs - previous.elapsedMs;
    const ratio = elapsedDelta > 0 ? (sample.occupiedMs - previous.occupiedMs) / elapsedDelta : 0;
    points.push({ timeMs: sample.timeMs, value: Math.min(1, Math.max(0, ratio)) });
    previous = sample;
  }
  const load = record.phases.find((p) => p.name === 'load');
  if (load) points.splice(1, 0, { timeMs: load.startMs, value: 0 });
  if (load?.endMs !== null && load?.endMs !== undefined) points.push({ timeMs: load.endMs, value: 0 });
  points.push({ timeMs: phase === 'report' ? record.elapsedMs : offset(), value: phase === 'load' ? points.at(-1).value : 0 });
  ctx.strokeStyle = '#926b38'; ctx.lineWidth = 1.35; ctx.beginPath();
  for (let i = 0; i < points.length; i++) {
    const p = points[i], y = bottom - p.value * (bottom - top);
    if (i === 0) ctx.moveTo(x(p.timeMs), y);
    else { const prior = points[i - 1]; ctx.lineTo(x(p.timeMs), bottom - prior.value * (bottom - top)); ctx.lineTo(x(p.timeMs), y); }
  }
  ctx.stroke();
}
function accept(message) {
  latest = validateSnapshot(message, latest);
  record.checkpoints.push({ ...latest, timeMs: offset(), workerTimestampMs: message.timestampMs });
  update();
}
function begin() {
  if (!['ready', 'report'].includes(phase) || finishing) return;
  clearTimers(); terminate(); latest = empty(); pendingStop = null;
  origin = performance.now();
  record = {
    version: 6, workloadId: 'sha256-chain64-v1', seedText: 'microwear/v6', seedDigest: SEED_DIGEST,
    epochOriginMs: Date.now(), phases: [], checkpoints: [], workload: null,
    observations: { joules: null, temperatureChangeC: null, batteryMorts: null, thermalMorts: null },
    scope: 'Acknowledged SHA-256 chain steps and elapsed time inside worker batches. Not OS CPU time, electricity or lost device life.',
  };
  $('run-record').textContent = 'null';
  $('threshold').hidden = true; $('experiment').hidden = false;
  $('action-stop').hidden = false; $('action-stop').disabled = false;
  $('action-again').hidden = true; $('action-record').hidden = true;
  $('account').hidden = true; $('report-note').hidden = true;
  setPhase('baseline');
  $('action-stop').focus({ preventScroll: true });
  progressTimer = setInterval(update, 250);
  phaseTimer = setTimeout(beginLoad, BEFORE_MS);
}
function beginLoad() {
  if (phase !== 'baseline') return;
  setPhase('load');
  try {
    worker = new Worker(new URL('./workload.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (!worker || phase !== 'load') return;
      try {
        if (data.type === 'error') throw new Error(data.message);
        if (!['snapshot', 'done'].includes(data.type)) return;
        accept(data);
        if (data.type === 'done') {
          clearTimeout(deadlineTimer); clearTimeout(flushTimer); terminate();
          record.finalCheckpoint = true;
          if (pendingStop) finishReport(pendingStop);
          else {
            setPhase('recovery');
            phaseTimer = setTimeout(() => finishReport('completed'), AFTER_MS);
          }
        }
      } catch (error) { fail(error); }
    };
    worker.onerror = () => fail(new Error('The worker could not run. Only acknowledged work is recorded.'));
    worker.postMessage({ type: 'start', durationMs: MAX_LOAD_MS });
    // Independent watchdog: the worker also enforces its own deadline.
    deadlineTimer = setTimeout(() => {
      if (phase !== 'load' || !worker) return;
      worker.postMessage({ type: 'stop' });
      flushTimer = setTimeout(() => { terminate(); record.finalCheckpoint = false; finishReport('deadline reached; last checkpoint'); }, 500);
    }, MAX_LOAD_MS + 100);
  } catch (error) { fail(error); }
}
function stop(reason = 'stopped by you') {
  if (!['baseline', 'load', 'recovery'].includes(phase) || finishing || pendingStop) return;
  clearTimeout(phaseTimer); clearTimeout(deadlineTimer);
  pendingStop = reason;
  if (phase === 'load' && worker) {
    $('action-stop').disabled = true;
    worker.postMessage({ type: 'stop' });
    flushTimer = setTimeout(() => { terminate(); record.finalCheckpoint = false; finishReport(`${reason}; last checkpoint`); }, 500);
  } else finishReport(reason);
}
function fail(error) {
  terminate();
  record.error = error.message;
  record.finalCheckpoint = false;
  finishReport('interrupted');
}
async function finishReport(reason) {
  if (finishing || phase === 'report') return;
  finishing = true; clearTimers(); terminate();
  record.elapsedMs = offset(); closePhase(record.elapsedMs);
  record.reason = reason; record.workload = summarizeSnapshot(latest);
  try { record.lastStepVerified = await verifyLastStep(latest); }
  catch { record.lastStepVerified = null; }
  // Verification checks only one hash; it never repeats the sustained workload.
  record.verificationScope = 'Final operation only. Full chain count requires independent replay.';
  if (record.lastStepVerified === false) record.error = 'The final hash check failed. This account is not verified.';
  setPhase('report');
  if (latest.rounds === 0) $('phase-copy').textContent = 'No benchmark computation was acknowledged.';
  $('account').hidden = false; $('action-stop').hidden = true;
  $('action-again').hidden = false; $('action-record').hidden = false;
  const note = $('report-note');
  note.textContent = record.error || (latest.rounds === 0 ? 'You stopped before the benchmark began. The page itself still used resources.' : record.finalCheckpoint === false ? 'Only the last acknowledged checkpoint is counted; the interrupted tail is unknown.' : 'The workload is over. Its electrical cost and lifetime effect remain unknown.');
  note.hidden = false;
  $('run-record').textContent = JSON.stringify(record);
  $('action-again').focus({ preventScroll: true });
  finishing = false;
}
function openRecord() {
  if (!record || phase !== 'report') return;
  $('record-description').textContent = `${number.format(latest.rounds)} hash steps acknowledged. ${(latest.occupiedMs / 1000).toFixed(3)} seconds elapsed inside completed worker batches.`;
  $('record-facts').textContent = record.lastStepVerified === true ? 'Final hash operation: checked with Web Crypto. Full chain count: independently replayable, not rechecked here.' : record.lastStepVerified === false ? 'Final hash operation: FAILED. Treat the count as unverified.' : 'Web Crypto check unavailable. The record can be checked independently.';
  $('record-digest').textContent = latest.digest;
  receipt.showModal();
}
$('action-run').addEventListener('click', begin);
$('action-again').addEventListener('click', begin);
$('action-stop').addEventListener('click', () => stop());
$('help-open').addEventListener('click', () => { stop('about opened'); help.showModal(); });
$('help-close').addEventListener('click', () => help.close());
$('record-close').addEventListener('click', () => receipt.close());
$('action-record').addEventListener('click', openRecord);
$('action-download').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(record, null, 2) + '\n'], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = 'microwear-record.json'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) stop('page hidden'); });
window.addEventListener('pagehide', () => { clearTimers(); terminate(); });
window.addEventListener('resize', draw, { passive: true });
if (typeof Worker === 'undefined') {
  $('startup-error').textContent = 'This browser cannot run Web Workers. No benchmark will start.';
  $('startup-error').hidden = false;
} else $('action-run').disabled = false;
// Like String, the first encounter opens through the about card. No persistence.
help.showModal();
