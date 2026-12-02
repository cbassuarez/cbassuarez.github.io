// Microwear v6: observed work is not an energy or hardware-life measurement.
export const MAX_LOAD_MS = 30_000;
export const INPUT_BYTES_PER_HASH = 64;
export const SEED_TEXT = 'microwear/v6';

const INITIAL = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const rotate = (x, n) => (x >>> n) | (x << (32 - n));

// FIPS 180-4 SHA-256 compression. The workload reuses its schedule and padded
// buffer; it has a fixed memory footprint rather than allocating per hash.
function hashPadded(bytes, schedule, output, state = new Uint32Array(8),
  view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
  out = new DataView(output.buffer, output.byteOffset, output.byteLength)) {
  state.set(INITIAL);
  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let i = 0; i < 16; i++) schedule[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i++) {
      const x = schedule[i - 15], y = schedule[i - 2];
      const s0 = rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3);
      const s1 = rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10);
      schedule[i] = (schedule[i - 16] + s0 + schedule[i - 7] + s1) >>> 0;
    }
    let a = state[0], b = state[1], c = state[2], d = state[3];
    let e = state[4], f = state[5], g = state[6], h = state[7];
    for (let i = 0; i < 64; i++) {
      const s1 = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25);
      const choice = (e & f) ^ (~e & g);
      const t1 = (h + s1 + choice + K[i] + schedule[i]) >>> 0;
      const s0 = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22);
      const majority = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + majority) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    state[0] = (state[0] + a) >>> 0; state[1] = (state[1] + b) >>> 0;
    state[2] = (state[2] + c) >>> 0; state[3] = (state[3] + d) >>> 0;
    state[4] = (state[4] + e) >>> 0; state[5] = (state[5] + f) >>> 0;
    state[6] = (state[6] + g) >>> 0; state[7] = (state[7] + h) >>> 0;
  }
  for (let i = 0; i < 8; i++) out.setUint32(i * 4, state[i]);
  return output;
}

export function sha256(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('SHA-256 input must be bytes');
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bytes.length / 0x20000000));
  view.setUint32(padded.length - 4, (bytes.length * 8) >>> 0);
  return hashPadded(padded, new Uint32Array(64), new Uint8Array(32));
}

export const toHex = (bytes) => Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('');
export function fromHex(text) {
  if (typeof text !== 'string' || !/^[a-f0-9]{64}$/.test(text)) throw new TypeError('Invalid SHA-256 digest');
  return Uint8Array.from(text.match(/../g), (n) => Number.parseInt(n, 16));
}

export const SEED_DIGEST = toHex(sha256(new TextEncoder().encode(SEED_TEXT)));

export function createChain() {
  const digest = fromHex(SEED_DIGEST);
  const previousDigest = digest.slice();
  const padded = new Uint8Array(128);
  padded.set(digest, 32);
  padded[64] = 0x80;
  new DataView(padded.buffer).setUint32(124, INPUT_BYTES_PER_HASH * 8);
  const schedule = new Uint32Array(64);
  const state = new Uint32Array(8);
  const view = new DataView(padded.buffer);
  const out = new DataView(digest.buffer);
  let rounds = 0;
  return {
    step() {
      previousDigest.set(digest);
      padded.set(digest);
      hashPadded(padded, schedule, digest, state, view, out);
      rounds++;
    },
    snapshot() { return { rounds, digest: toHex(digest), previousDigest: toHex(previousDigest) }; },
  };
}

// Validate data arriving from the worker before it can enter the public ledger.
// occupiedMs is elapsed time inside hash batches, including scheduling pauses;
// it must never be relabeled OS CPU time, joules, battery wear, or device life.
export function validateSnapshot(snapshot, previous = null) {
  if (!snapshot || typeof snapshot !== 'object') throw new TypeError('Missing workload snapshot');
  const { rounds, occupiedMs, elapsedMs, digest, previousDigest, inputBytes } = snapshot;
  if (!Number.isSafeInteger(rounds) || rounds < 0 || rounds > Number.MAX_SAFE_INTEGER / INPUT_BYTES_PER_HASH) {
    throw new RangeError('Invalid completed-hash count');
  }
  if (!Number.isFinite(occupiedMs) || occupiedMs < 0 || !Number.isFinite(elapsedMs) || elapsedMs < 0 || occupiedMs > elapsedMs + 0.1) {
    throw new RangeError('Invalid workload timing');
  }
  fromHex(digest); fromHex(previousDigest);
  if (inputBytes !== rounds * INPUT_BYTES_PER_HASH) throw new RangeError('Invalid logical input-byte count');
  if (rounds === 0 && (digest !== SEED_DIGEST || previousDigest !== SEED_DIGEST)) throw new RangeError('Invalid initial digest');
  if (previous && (rounds < previous.rounds || occupiedMs < previous.occupiedMs || elapsedMs < previous.elapsedMs)) {
    throw new RangeError('Workload snapshot went backwards');
  }
  return { rounds, occupiedMs, elapsedMs, digest, previousDigest, inputBytes };
}

export function summarizeSnapshot(snapshot) {
  const observed = validateSnapshot(snapshot);
  return {
    ...observed,
    occupiedSeconds: observed.occupiedMs / 1000,
    elapsedSeconds: observed.elapsedMs / 1000,
    // These remain explicitly unestablished. Work count alone cannot fill them.
    joules: null,
    temperatureChangeC: null,
    batteryMorts: null,
    thermalMorts: null,
  };
}

// An independent WebCrypto check of the final hash operation. This does not
// verify the entire reported chain count; full replay belongs in the evidence
// tools, so visitors do not incur a second sustained workload to check the first.
export async function verifyLastStep(snapshot, cryptoProvider = globalThis.crypto) {
  const observed = validateSnapshot(snapshot);
  if (!cryptoProvider?.subtle) return null;
  if (observed.rounds === 0) return observed.digest === SEED_DIGEST;
  const bytes = new Uint8Array(INPUT_BYTES_PER_HASH);
  bytes.set(fromHex(observed.previousDigest));
  bytes.set(fromHex(SEED_DIGEST), 32);
  const checked = await cryptoProvider.subtle.digest('SHA-256', bytes);
  return toHex(new Uint8Array(checked)) === observed.digest;
}
