import { createChain, INPUT_BYTES_PER_HASH, MAX_LOAD_MS } from './accounting.js';

// Exactly one start per worker. The page creates a fresh worker for each visit.
// The deadline is checked before every hash, including between bounded batches.
let started = false;
let running = false;
let chain;
let startMs = 0;
let deadlineMs = 0;
let occupiedMs = 0;
let timer;
let lastSentMs = 0;

function snapshot(type, reason) {
  const result = chain.snapshot();
  postMessage({
    type, ...result, occupiedMs, elapsedMs: Math.max(0, performance.now() - startMs), timestampMs: Date.now(),
    inputBytes: result.rounds * INPUT_BYTES_PER_HASH,
    ...(reason ? { reason } : {}),
  });
}

function finish(reason) {
  if (!running) return;
  running = false;
  clearTimeout(timer);
  snapshot('done', reason);
}

function tick() {
  if (!running) return;
  const before = performance.now();
  if (before >= deadlineMs) return finish('complete');
  const batchDeadline = Math.min(before + 20, deadlineMs);
  while (performance.now() < batchDeadline) chain.step();
  const after = performance.now();
  occupiedMs += Math.max(0, after - before);
  if (after >= deadlineMs) return finish('complete');
  if (after - lastSentMs >= 150) {
    snapshot('snapshot');
    lastSentMs = after;
  }
  timer = setTimeout(tick, 0);
}

self.onmessage = ({ data }) => {
  if (data?.type === 'stop') return finish('stopped');
  if (data?.type !== 'start' || started) return;
  started = true;
  if (!Number.isFinite(data.durationMs) || data.durationMs <= 0 || data.durationMs > MAX_LOAD_MS) {
    postMessage({ type: 'error', message: 'Workload duration must be greater than zero and at most 30 seconds.' });
    return;
  }
  chain = createChain();
  startMs = performance.now();
  deadlineMs = startMs + data.durationMs;
  lastSentMs = startMs;
  running = true;
  snapshot('snapshot');
  timer = setTimeout(tick, 0);
};
