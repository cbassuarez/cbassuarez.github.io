import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import {
  sha256, toHex, SEED_TEXT, SEED_DIGEST, createChain,
  validateSnapshot, summarizeSnapshot, verifyLastStep,
} from '../public/labs/morts/accounting.js';

const independentHash = (bytes) => createHash('sha256').update(bytes).digest();
const makeSnapshot = (rounds = 10) => {
  const chain = createChain();
  for (let i = 0; i < rounds; i++) chain.step();
  return { ...chain.snapshot(), occupiedMs: 20, elapsedMs: 25, inputBytes: rounds * 64 };
};

test('SHA-256 agrees with independent standard implementation across padding boundaries', () => {
  for (const length of [0, 1, 3, 55, 56, 63, 64, 65, 127, 128, 1000]) {
    const bytes = Uint8Array.from({ length }, (_, i) => i % 251);
    assert.equal(toHex(sha256(bytes)), independentHash(bytes).toString('hex'), `length ${length}`);
  }
  assert.equal(toHex(sha256(new TextEncoder().encode('abc'))), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('completed chain replays independently with Node crypto and fixed 64-byte inputs', () => {
  const suffix = independentHash(SEED_TEXT);
  assert.equal(SEED_DIGEST, suffix.toString('hex'));
  let digest = suffix;
  const chain = createChain();
  for (let round = 1; round <= 1000; round++) {
    const previous = digest;
    digest = independentHash(Buffer.concat([digest, suffix]));
    chain.step();
    if ([1, 2, 10, 1000].includes(round)) assert.deepEqual(chain.snapshot(), {
      rounds: round, digest: digest.toString('hex'), previousDigest: previous.toString('hex'),
    });
  }
});

test('public accounting rejects fabricated units, timing and non-monotonic snapshots', () => {
  const snapshot = makeSnapshot();
  assert.deepEqual(validateSnapshot(snapshot), snapshot);
  for (const patch of [
    { rounds: -1 }, { rounds: 1.1 }, { rounds: Infinity }, { occupiedMs: NaN },
    { occupiedMs: 26 }, { elapsedMs: -1 }, { inputBytes: 1 }, { digest: 'x' },
  ]) assert.throws(() => validateSnapshot({ ...snapshot, ...patch }));
  assert.throws(() => validateSnapshot(snapshot, { ...snapshot, rounds: 11 }));
  assert.throws(() => validateSnapshot(snapshot, { ...snapshot, occupiedMs: 21 }));
  const result = summarizeSnapshot(snapshot);
  assert.equal(result.occupiedSeconds, 0.02);
  for (const field of ['joules', 'temperatureChangeC', 'batteryMorts', 'thermalMorts']) assert.equal(result[field], null);
});

test('WebCrypto checks the last operation and detects a modified output', async () => {
  const snapshot = makeSnapshot();
  assert.equal(await verifyLastStep(snapshot, webcrypto), true);
  assert.equal(await verifyLastStep({ ...snapshot, digest: '0'.repeat(64) }, webcrypto), false);
  assert.equal(await verifyLastStep(snapshot, {}), null);
  assert.equal(await verifyLastStep(makeSnapshot(0), webcrypto), true);
});

test('worker clamps its contract, ends at deadline and acknowledges stop without restarting', async () => {
  const source = (await readFile(new URL('../public/labs/morts/workload.js', import.meta.url), 'utf8')).replace(/^import .*;\n/, '');
  const harness = () => {
    let time = 0;
    const scheduled = [];
    const messages = [];
    const context = {
      createChain, INPUT_BYTES_PER_HASH: 64, MAX_LOAD_MS: 30000,
      self: {}, postMessage: (message) => messages.push(message),
      performance: { now: () => (time += 0.001) },
      setTimeout: (fn) => { scheduled.push(fn); return scheduled.length; }, clearTimeout: () => {},
    };
    vm.runInNewContext(source, context);
    return { context, scheduled, messages };
  };
  const invalid = harness();
  invalid.context.self.onmessage({ data: { type: 'start', durationMs: 30001 } });
  assert.equal(invalid.messages.at(-1).type, 'error');
  assert.equal(invalid.scheduled.length, 0);
  const run = harness();
  run.context.self.onmessage({ data: { type: 'start', durationMs: 1 } });
  while (run.scheduled.length) run.scheduled.shift()();
  assert.equal(run.messages.at(-1).type, 'done');
  assert.equal(run.messages.at(-1).reason, 'complete');
  validateSnapshot(run.messages.at(-1));
  const stopped = harness();
  stopped.context.self.onmessage({ data: { type: 'start', durationMs: 30000 } });
  stopped.scheduled.shift()();
  stopped.context.self.onmessage({ data: { type: 'stop' } });
  const before = stopped.messages.length;
  while (stopped.scheduled.length) stopped.scheduled.shift()();
  stopped.context.self.onmessage({ data: { type: 'start', durationMs: 30000 } });
  assert.equal(stopped.messages.length, before);
  assert.equal(stopped.messages.at(-1).reason, 'stopped');
});
