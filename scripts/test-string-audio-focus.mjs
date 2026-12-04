import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
const moduleSource = readFileSync(new URL('../public/labs/string/audio-focus.js', import.meta.url), 'utf8');

function fixture({ storage = new Map(), hash = '', parentHash = '', focused = true, seed = 1 } = {}) {
  const listeners = new Map(), sent = [], transitions = [];
  let sendResult = true;
  const window = { parent: { location: { hash: parentHash } }, addEventListener(type, callback) {
    const callbacks = listeners.get(type) || [];callbacks.push(callback);listeners.set(type, callbacks);
  } };
  const document = { hidden: false, hasFocus: () => focused };
  const scope = { window, document, location: { hash }, URLSearchParams, Uint8Array,
    crypto: { getRandomValues(bytes) { bytes.fill(seed);return bytes; } },
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) } };
  vm.runInNewContext(moduleSource, scope);
  const contextListeners = [];
  const context = { state: 'running', currentTime: 2, addEventListener(type, callback) { if (type === 'statechange') contextListeners.push(callback); } };
  const gain = { gain: { value: 1, cancelAndHoldAtTime(time) { transitions.push({ cancel: time }); },
    setTargetAtTime(value, time, constant) { transitions.push({ value, time, constant }); } } };
  const focus = new window.StringAudioFocus({ send(message) { sent.push({ ...message });return sendResult; } });
  return { focus, context, gain, sent, transitions, storage,
    session: () => window.StringAudioFocus.session(),
    setSendResult(value) { sendResult = value; },
    target: () => transitions.filter(event => 'value' in event).at(-1)?.value ?? gain.gain.value,
    setFocus(value, hidden = !value) { focused = value;document.hidden = hidden; },
    event(type) { for (const callback of listeners.get(type) || []) callback(); },
    contextState(state) { context.state = state;for (const callback of contextListeners) callback(); } };
}
const grant = (client, active) => client.focus.receive({ type: 'audio-focus', active });

test('anonymous sessions persist per profile and an explicit outer pairing link overrides them', () => {
  const storage = new Map(), first = fixture({ storage, seed: 1 });
  const token = first.session();assert.match(token, /^[0-9a-f]{32}$/);
  assert.equal(fixture({ storage, seed: 2 }).session(), token);
  const linked = 'ABCDEF0123456789ABCDEF0123456789';
  assert.equal(fixture({ storage, parentHash: '#listen=' + linked }).session(), linked.toLowerCase());
  assert.equal(fixture({ storage, hash: '#listen=invalid' }).session(), linked.toLowerCase());
  assert.notEqual(fixture({ seed: 2 }).session(), token, 'different profiles are not implicitly grouped');
});

test('enabling focused audio claims and opens the gate before any round trip or hello', () => {
  const f = fixture();f.focus.network(true);f.focus.attach(f.context, f.gain);
  assert.equal(f.sent.length, 1);assert.equal(f.sent[0].state, 'claim');assert.equal(f.target(), 1);
  assert.equal(f.gain.gain.value, 1);assert.equal(f.transitions.length, 0, 'first pluck sees immediate unity, not a gain ramp');
  f.focus.hello(false);assert.equal(f.target(), 1, 'older hello cannot undo pending optimistic claim');
  grant(f, true);
  for (let i = 0; i < 20; i++) f.event('pointerdown');
  assert.equal(f.sent.length, 1, 'ordinary repeated plucks do not flood the claim bucket');
  assert.ok(f.transitions.filter(event => 'value' in event).every(event => event.constant === .008));
});

test('paired clients follow authoritative preemption while the background SSH listener stays eligible', () => {
  const A = fixture(), B = fixture();
  for (const client of [A, B]) { client.focus.network(true);client.focus.attach(client.context, client.gain); }
  grant(A, true);grant(B, false);
  assert.equal(A.target(), 1);assert.equal(B.target(), 0);
  B.event('focus');assert.equal(B.target(), 1, 'returning user gets immediate local attack');
  grant(A, false);grant(B, true);
  assert.equal(A.target(), 0);assert.equal(B.target(), 1);
  assert.ok(B.transitions.some(event => event.value === 1 && event.constant === .008), 'returning focus uses the declick ramp');
  B.setFocus(false);B.event('blur');B.event('visibilitychange');
  assert.equal(B.target(), 1);assert.equal(B.focus.claimed, true);
  assert.equal(B.sent.filter(message => message.state === 'release').length, 0);
  B.contextState('suspended');
  assert.equal(B.target(), 0);assert.equal(B.sent.at(-1).state, 'release');
  A.setFocus(false);grant(A, true);
  assert.equal(A.target(), 1, 'an already enabled background claimant accepts fallback');
});

test('a failed claim send retries on hello and an unconfirmed active claim can retry on user focus', () => {
  const f = fixture();f.focus.network(true);f.setSendResult(false);f.focus.attach(f.context, f.gain);
  assert.equal(f.sent.length, 1);assert.equal(f.focus.pending, null);assert.equal(f.target(), 1);
  f.setSendResult(true);f.focus.hello(false);
  assert.equal(f.sent.length, 2);assert.equal(f.sent.at(-1).state, 'claim');grant(f, true);
  grant(f, false);f.setSendResult(false);f.event('focus');
  const count = f.sent.length;assert.equal(f.focus.pending, null);
  f.setSendResult(true);f.event('pointerdown');
  assert.equal(f.sent.length, count + 1);assert.equal(f.focus.pending, 'claim');
});

test('a hidden reconnect resumes eligibility without preempting or optimistically unmuting', () => {
  const f = fixture();f.focus.network(true);f.focus.attach(f.context, f.gain);grant(f, true);
  f.setFocus(false);f.focus.network(false);assert.equal(f.target(), 0);
  f.focus.network(true);f.focus.hello(false);
  assert.equal(f.sent.at(-1).state, 'resume');assert.equal(f.target(), 0);
  grant(f, false);assert.equal(f.target(), 0);assert.equal(f.focus.claimed, true);
  grant(f, true);assert.equal(f.target(), 1, 'only the actual fallback grant restores output');
});

test('room messages never enable audio and only prior claimants release', () => {
  const f = fixture({ focused: false });f.focus.network(true);f.focus.hello(false);grant(f, true);
  assert.equal(f.focus.context, null);assert.equal(f.focus.active, false);assert.equal(f.sent.length, 0);
  f.focus.attach(f.context, f.gain);assert.equal(f.target(), 0);
  f.contextState('suspended');assert.equal(f.sent.length, 0);
  f.setFocus(true);f.contextState('running');assert.equal(f.sent.at(-1).state, 'claim');
  f.event('pagehide');assert.equal(f.sent.at(-1).state, 'release');assert.equal(f.target(), 0);
});

test('a late statechange from a replaced context cannot release its new owner', () => {
  const f = fixture();f.focus.network(true);f.focus.attach(f.context, f.gain);grant(f, true);
  const fresh = { state: 'running', currentTime: 4, addEventListener() {} };
  const newGain = { gain: { value: 0, cancelAndHoldAtTime() {}, setTargetAtTime() {} } };
  f.focus.attach(fresh, newGain);grant(f, true);
  const count = f.sent.length;f.contextState('closed');
  assert.equal(f.sent.length, count);assert.equal(f.focus.active, true);
});

test('focus wiring preserves the selected pluck synthesis byte for byte', () => {
  const source = readFileSync(new URL('../public/labs/string/script.js', import.meta.url), 'utf8');
  const body = source.match(/^  function playPluck\([^\n]+\n[\s\S]*?^  }/m)?.[0];
  assert.ok(body);
  assert.equal(createHash('sha256').update(body).digest('hex'),
    'ab1acf332b9653e2405bbc0f4f8ba50b3606b835977d6e4c5470f2b0ba01b0a3',
    'The clean-pluck function selected at 51bdf8c remains unchanged');
  assert.match(source, /compressor\.connect\(focusGain\);\s*focusGain\.connect\(audioCtx\.destination\);/);
});
