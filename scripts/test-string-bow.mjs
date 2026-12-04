import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const base = new URL('../public/labs/string/', import.meta.url);
const engine = fs.readFileSync(new URL('bow-engine.js', base), 'utf8');
const controller = fs.readFileSync(new URL('bow-controller.js', base), 'utf8');
const approved = JSON.parse(fs.readFileSync(new URL('./fixtures/string-bow-approved.json', import.meta.url), 'utf8'));

test('integration preserves the approved sound through attacks, pressure changes and release', () => {
  const scope = {}; vm.runInNewContext(engine, scope);
  for (const vector of approved.vectors) {
    const result = scope.GlassThreadV3.render({ frequency: vector.frequency, sampleRate: approved.sampleRate,
      duration: approved.duration, events: approved.events });
    let maximumError = 0;
    for (const [frame, expected] of vector.samples) maximumError = Math.max(maximumError, Math.abs(result.samples[frame] - expected));
    assert.ok(maximumError <= 1e-7, `${vector.frequency}Hz approved material error ${maximumError}`);
  }
});

test('bow supports String identity octaves and remains finite across its pitch extremes', () => {
  const scope = {}; vm.runInNewContext(engine, scope);
  for (const frequency of [10.1, 41.2, 4186]) {
    const result = scope.GlassThreadV3.render({ frequency, sampleRate: 44100, duration: .7,
      events: [{ time: .01, type: 'start', pressure: .9 }, { time: .2, type: 'release' }] });
    assert.equal(result.frequency, frequency);
    assert.ok(result.samples.every(Number.isFinite));
    assert.ok(result.samples.every(x => Math.abs(x) < 1));
  }
});

test('a disposed Worklet stops processing rather than running a silent voice forever', () => {
  let Processor;
  const scope = { sampleRate: 44100, currentFrame: 0, registerProcessor: (_name, value) => { Processor = value; },
    AudioWorkletProcessor: class { constructor() { this.port = { postMessage() {} }; } } };
  vm.runInNewContext(engine, scope);
  const processor = new Processor({ processorOptions: { frequency: 220 } });
  assert.equal(processor.process([], [[new Float32Array(128)]]), true);
  processor.port.onmessage({ data: { type: 'dispose' } });
  assert.equal(processor.process([], [[new Float32Array(128)]]), false);
});

function fixture() {
  let clock = 10000, timerId = 0;
  const timers = new Map(), events = [], taps = [], voices = [], deferred = [], cursors = [], panners = [];
  const target = () => ({ addEventListener() {}, hasPointerCapture: () => true, setPointerCapture() {}, releasePointerCapture() {} });
  const context = { state: 'running', currentTime: 0, createGain: () => ({ gain: { setTargetAtTime() {} }, connect() {}, disconnect() {} }) };
  context.createStereoPanner = () => {
    const pan = { value: 0, targets: [], setTargetAtTime(value, time, constant) { this.targets.push({ value, time, constant }); } };
    const node = { pan, connect() {}, disconnect() {} };panners.push(node);return node;
  };
  let available = context;
  const w = target();
  w.GlassThreadV3 = { createLive: (_context, options) => new Promise((resolve, reject) => {
    const finish = () => {
    const voice = { sent: [], disconnected: false, createdFrequency: options.frequency, node: { connect() {} },
      send(event) { this.sent.push(event); }, release() { this.sent.push({ type: 'release' }); }, disconnect() { this.disconnected = true; } };
      voices.push(voice); resolve(voice);
    };
    finish.reject = () => reject(new Error('old module load failed'));
    deferred.push(finish);
  }) };
  const timeout = (callback, delay, interval = false) => { const id = ++timerId; timers.set(id, { callback, at: clock + delay, interval: interval ? delay : 0 }); return id; };
  const scope = { window: w, document: { ...target(), hidden: false }, innerWidth: 1000, innerHeight: 800,
    Date: { now: () => clock }, performance: { now: () => clock },
    setTimeout: (f, ms) => timeout(f, ms), clearTimeout: id => timers.delete(id),
    setInterval: (f, ms) => timeout(f, ms, true), clearInterval: id => timers.delete(id) };
  vm.runInNewContext(controller, scope);
  const c = new w.StringBowController({ canvas: target(), ensureAudio: () => available, context: () => available,
    output: () => ({}), who: () => 'own', identity: () => ({ octaveShift: 0, detuneCents: 0 }),
    send: message => events.push(message), tap: event => taps.push(event), cursor: x => cursors.push(x), activity() {} });
  const advance = ms => {
    const end = clock + ms;
    while (true) {
      const next = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a,b) => a[1].at - b[1].at)[0];
      if (!next) break;
      const [id, t] = next; clock = t.at;
      if (t.interval) t.at += t.interval; else timers.delete(id);
      t.callback();
    }
    clock = end;
  };
  const pointer = (extra = {}) => ({ pointerId: 1, pointerType: 'mouse', clientX: 300, clientY: 400,
    pressure: .5, buttons: 1, button: 0, isPrimary: true, ...extra });
  return { c, events, taps, voices, advance, pointer, context, deferred, cursors, panners,
    resize: width => { scope.innerWidth = width; },
    setAvailable: value => { available = value; }, async resolve() { deferred.splice(0).forEach(f => f()); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); } };
}

test('original pluck fires immediately on pointer-down; hold adds bow without a release pluck', async () => {
  const f = fixture(); f.c.network(true, 'owner');
  const down = f.pointer();
  f.c.pointerDown(down);
  assert.equal(f.taps.length, 1, 'pluck occurs before any timer or pointer-up');
  assert.equal(f.taps[0], down, 'the original event reaches the unchanged pluck model');
  f.advance(100); f.c.finishPointer(f.pointer({ pressure: 0, buttons: 0 }));
  assert.equal(f.taps.length, 1); assert.equal(f.taps[0].pressure, .5); assert.equal(f.events.length, 0);
  f.c.pointerDown(f.pointer()); f.advance(180); await f.resolve();
  assert.equal(f.taps.length, 2); assert.equal(f.events[0].state, 'start');
  assert.equal(f.voices[0].sent[0].type, 'start');
  f.c.pointerMove(f.pointer({ clientY: 320 }));
  assert.ok(f.events.some(e => e.state === 'update' && e.pressure > .9));
  f.c.finishPointer(f.pointer());
  assert.equal(f.events.at(-1).state, 'end'); assert.equal(f.taps.length, 2);
});

test('held horizontal glides keep one local voice/contact and pressure stays independent', async () => {
  const f = fixture();f.c.network(true,'owner');
  f.c.pointerDown(f.pointer());f.advance(180);await f.resolve();
  const entry=f.c.voices.get('local'),voice=entry.voice,initialFrequency=entry.frequency;
  f.advance(50);f.c.pointerMove(f.pointer({clientX:800}));
  assert.equal(f.c.voices.get('local'),entry);assert.equal(entry.voice,voice);
  assert.ok(Math.abs(1200*Math.log2(entry.frequency/initialFrequency)-600)<1e-9,'half-width drag bends six semitones');
  assert.equal(entry.pressure,.45);
  assert.equal(f.cursors.at(-1),entry.x);assert.equal(f.events.at(-1).x,entry.x);
  f.advance(50);f.c.pointerMove(f.pointer({clientX:100}));
  assert.ok(Math.abs(1200*Math.log2(entry.frequency/initialFrequency)+240)<1e-9);
  const bentFrequency=entry.frequency;
  assert.equal(voice.sent.at(-1).type,'pressure');assert.equal(voice.sent.at(-1).frequency,bentFrequency);
  f.advance(50);f.c.pointerMove(f.pointer({clientX:100,clientY:320}));
  assert.equal(entry.frequency,bentFrequency,'vertical pressure movement does not change pitch');
  assert.equal(entry.pressure,.95);assert.equal(voice.sent.at(-1).pressure,.95);
  assert.equal(f.voices.length,1);assert.equal(f.c.retiring.size,0);assert.equal(f.c.fading.size,0);
  assert.equal(voice.sent.filter(e=>e.type==='start').length,1);
  assert.equal(voice.sent.filter(e=>e.type==='release').length,0);assert.equal(f.taps.length,1);
  assert.equal(f.events.filter(e=>e.state==='start').length,1);
  const panTargets=f.panners[0].pan.targets;
  assert.equal(panTargets.length,2);
  assert.ok(panTargets[0].value>-.28&&panTargets[1].value<-.28,'pan follows the restrained contact travel');
  assert.ok(f.panners[0].pan.targets.every(target=>target.constant>0),'panning changes are smoothed');
  f.c.finishPointer(f.pointer());assert.equal(f.taps.length,1);
  assert.equal(voice.sent.at(-1).type,'release');
});

test('fine bends retain tiny movements, return to their anchor and survive a viewport resize', async () => {
  const f=fixture();f.c.pointerDown(f.pointer());f.advance(180);await f.resolve();
  const entry=f.c.voices.get('local'),initial=entry.frequency;
  f.c.pointerMove(f.pointer({clientX:301}));
  assert.ok(Math.abs(1200*Math.log2(entry.frequency/initial)-1.2)<1e-9,'one pixel retains fine vibrato control');
  f.c.pointerMove(f.pointer({clientX:400}));const beforeResize=entry.frequency;
  assert.ok(Math.abs(1200*Math.log2(beforeResize/initial)-120)<1e-9);
  f.resize(500);f.c.pointerMove(f.pointer({clientX:400}));
  assert.equal(entry.frequency,beforeResize,'resizing does not remap an existing contact');
  f.c.pointerMove(f.pointer({clientX:300}));assert.equal(entry.frequency,initial);
  f.c.pointerMove(f.pointer({clientX:10000}));assert.ok(Math.abs(entry.frequency-1046.5)<1e-9);
  f.c.pointerMove(f.pointer({clientX:-10000}));assert.equal(entry.frequency,41.2);
  assert.equal(f.taps.length,1);assert.equal(f.voices.length,1);
});

test('remote glides keep the same voice and only a changed identity replaces it', async () => {
  const f=fixture();
  const event={id:'remote-stroke',who:'player',source:'web',state:'start',x:.2,y:.5,pressure:.6,t:10000};
  f.c.receive(event);await f.resolve();
  const entry=f.c.voices.get('remote:remote-stroke'),voice=entry.voice;
  for(const [index,x]of [.85,.1,.6].entries()) {
    f.c.receive({...event,state:'update',x,pressure:.4+index*.1,t:10001+index});
    assert.equal(f.c.voices.get('remote:remote-stroke'),entry);assert.equal(entry.voice,voice);
    assert.equal(entry.frequency,41.2*Math.pow(1046.5/41.2,x));
    assert.equal(voice.sent.at(-1).frequency,entry.frequency);assert.equal(voice.sent.at(-1).type,'pressure');
  }
  assert.equal(f.voices.length,1);assert.equal(f.c.retiring.size,0);assert.equal(f.taps.length,0);
  assert.equal(voice.sent.filter(e=>e.type==='start').length,1);
  f.c.receive({...event,who:'different-player',state:'update',x:.6,t:10005});await f.resolve();
  assert.notEqual(f.c.voices.get('remote:remote-stroke'),entry);assert.equal(f.voices.length,2);
  assert.equal(voice.sent.at(-1).type,'release','identity replacement still releases its old voice');
});

test('pitch changes while a local candidate loads start once at the latest held position', async () => {
  const f=fixture();f.c.network(true,'owner');
  f.c.pointerDown(f.pointer());f.advance(180);
  const entry=f.c.voices.get('local'),requestedFrequency=entry.frequency;
  f.c.pointerMove(f.pointer({clientX:900,clientY:360}));
  f.c.pointerMove(f.pointer({clientX:200,clientY:400}));
  assert.equal(f.deferred.length,1,'moving does not request replacement audio modules');
  assert.equal(f.c.voices.get('local'),entry);assert.equal(f.c.retiring.size,0);
  await f.resolve();
  const voice=entry.voice;
  assert.equal(voice.createdFrequency,requestedFrequency,'candidate was requested before the glide');
  assert.equal(voice.sent.length,1);assert.equal(voice.sent[0].type,'start');
  assert.ok(Math.abs(1200*Math.log2(voice.sent[0].frequency/requestedFrequency)+120)<1e-9);
  assert.equal(voice.sent[0].pressure,.45);assert.equal(f.panners[0].pan.value,(entry.x-.5)*1.4);
  assert.equal(f.taps.length,1);
});

test('release then a new press keeps the original pluck and starts a fresh contact at its current pitch', async () => {
  const f=fixture();f.c.network(true,'owner');
  f.c.pointerDown(f.pointer());f.advance(180);await f.resolve();
  const voice=f.c.voices.get('local').voice;
  f.c.finishPointer(f.pointer());
  f.c.pointerDown(f.pointer({clientX:700}));f.advance(180);await f.resolve();
  assert.equal(f.taps.length,2);assert.equal(f.voices.length,1);
  assert.equal(voice.sent.filter(e=>e.type==='start').length,2);
  assert.equal(voice.sent.filter(e=>e.type==='release').length,1);
  assert.equal(voice.sent.at(-1).frequency,41.2*Math.pow(1046.5/41.2,.7));
});

test('cancelled pending voice never connects or starts after pointer release', async () => {
  const f = fixture(); f.c.network(true);
  f.c.pointerDown(f.pointer()); f.advance(180); f.c.cancelGesture(); await f.resolve();
  assert.equal(f.voices[0].disconnected, true); assert.equal(f.voices[0].sent.length, 0);
  assert.equal(f.taps.length, 1, 'cancellation does not add to the original down pluck');
});

test('secondary and additional pointers retain their original immediate plucks', () => {
  const f = fixture();
  f.c.pointerDown(f.pointer());
  f.c.pointerDown(f.pointer({ pointerId: 2, isPrimary: false }));
  f.c.pointerDown(f.pointer({ pointerId: 3, button: 2 }));
  assert.equal(f.taps.length, 3);
  assert.equal(f.c.gesture.pointerId, 1, 'only held bow ownership is restricted');
  f.c.cancelGesture();
  assert.equal(f.taps.length, 3);
});

test('pressure-sensitive pen and unrelated pointers preserve one contact owner', () => {
  const f = fixture(); f.c.network(true);
  f.c.pointerDown(f.pointer({ pointerType: 'pen', pressure: .72 })); f.advance(180);
  f.c.pointerDown(f.pointer({ pointerId: 2 }));
  f.c.finishPointer(f.pointer({ pointerId: 2 }), false);
  assert.ok(f.c.gesture); assert.equal(f.events[0].pressure, .72);
  f.c.cancelGesture();
});

test('room events require local audio enable; same-who connections release independently', async () => {
  const f = fixture(); f.setAvailable(null);
  const bow = id => ({ id, who: 'same', state: 'start', x: .4, y: .5, pressure: .6, t: 10000, source: 'web' });
  f.c.receive(bow('a')); f.c.receive(bow('b'));
  assert.equal(f.deferred.length, 0);
  f.setAvailable(f.context); f.c.audioState(); await f.resolve();
  assert.equal(f.voices.length, 2);
  f.c.receive({ id: 'a', state: 'end', t: 10001 });
  assert.equal(f.c.voices.get('remote:a').active, false); assert.equal(f.c.voices.get('remote:b').active, true);
  f.advance(4000);
  assert.equal(f.c.voices.get('remote:b')?.active, false);
});

test('disconnect cancels held intent; reconnect never replays its old bow', () => {
  const f = fixture();
  f.c.pointerDown(f.pointer()); f.advance(180); assert.equal(f.events.length, 0);
  f.c.network(true); assert.equal(f.events[0].state, 'start');
  f.c.network(false); const count = f.events.length;
  f.c.network(true); f.advance(1500);
  assert.equal(f.c.gesture, null); assert.equal(f.events.length, count);
});

test('a busy room keeps admitted bows continuous rather than restarting on heartbeats', async () => {
  const f = fixture();
  const bow = id => ({ id: String(id), who: 'person'+id, state: 'start', x: .4, pressure: .6, t: 10000 });
  for (let id=0;id<17;id++) f.c.receive(bow(id));
  await f.resolve();
  assert.equal(f.voices.length, 16);
  assert.equal(f.c.voices.size, 17, 'connection state remains current even when the audio budget is full');
  for (let id=0;id<17;id++) f.c.receive({ ...bow(id), state: 'update', t: 10001 });
  await f.resolve();
  assert.equal(f.voices.length, 16);
  assert.ok(f.voices.every(v => v.sent.filter(e => e.type === 'start').length === 1));
  f.c.receive({ id: '0', state: 'end', t: 10002 });
  f.c.receive({ ...bow(16), state: 'update', t: 10003 });
  await f.resolve();
  assert.equal(f.voices.length, 17, 'a waiting bow takes a released slot');
  assert.equal(f.c.voices.has('remote:0'), false, 'evicted released metadata does not leak');
});

test('rejection from a closed context cannot cancel a new stroke in a fresh context', async () => {
  const f = fixture(); f.c.network(true);
  f.c.pointerDown(f.pointer()); f.advance(180);
  const oldPending = f.deferred.shift();
  f.context.state = 'closed'; f.c.audioState();
  const fresh = { ...f.context, state: 'running' }; f.setAvailable(fresh);
  f.c.pointerDown(f.pointer()); f.advance(180);
  const current = f.c.gesture;
  assert.equal(f.deferred.length, 1, 'fresh context receives its own module request immediately');
  oldPending.reject(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(f.c.gesture, current);
  await f.resolve();
  assert.equal(f.c.voices.get('local').context, fresh);
  assert.equal(f.voices[0].sent[0].type, 'start');
});

test('burst replacements also bound the still-fading audio graphs', async () => {
  const f = fixture();
  const bow = id => ({ id: String(id), who: 'person'+id, state: 'start', x: .4, pressure: .6, t: 10000 });
  for (let id=0;id<16;id++) f.c.receive(bow(id));
  await f.resolve();
  for (let id=0;id<16;id++) f.c.receive({ id: String(id), state: 'end', t: 10001 });
  for (let id=16;id<32;id++) f.c.receive(bow(id));
  await f.resolve();
  assert.ok(f.voices.filter(v => !v.disconnected).length <= 20);
  assert.ok(f.c.retiring.size + f.c.fading.size <= 4);
  f.advance(40);
  assert.ok(f.voices.filter(v => !v.disconnected).length <= 16);
});
