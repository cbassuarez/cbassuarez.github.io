// The recorded harpsichord and organ, tuned, damped and released as the player's own renderer does it.
const db = (v) => 10 ** (v / 20);
const between = (m, a, b) => a + (b - a) * Math.min(1, Math.max(0, (m - 42) / 32));
const here = (path) => new URL(path, import.meta.url);
const get = async (path, as) => { const r = await fetch(here(path)); if (!r.ok) throw new Error(`${path} ${r.status}`); return r[as](); };

// Both instruments end in the same hall and the same gentle compressor.
const halls = new WeakMap();
function finish(c) {
  if (halls.has(c)) return halls.get(c);
  const into = c.createGain(), dry = c.createGain(), wet = c.createGain(), hall = c.createConvolver(), before = c.createDelay(0.1);
  const squeeze = c.createDynamicsCompressor(), after = c.createGain();
  // Two seconds of noise, a different one for each ear, that dies away and loses its top as it goes.
  const n = Math.round(2 * c.sampleRate), air = c.createBuffer(2, n, c.sampleRate);
  let h = 1;
  for (const ear of [0, 1]) {
    const x = air.getChannelData(ear);
    let low = 0;
    for (let i = 0; i < n; i += 1) {
      h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0;
      const t = i / c.sampleRate, open = 0.75 * Math.exp(-2.2 * t) + 0.06;
      low += open * (h / 2 ** 31 - low);
      x[i] = low * Math.min(1, t / 0.012) * Math.exp(-3.8 * t) * Math.min(1, (n - i) / (0.1 * c.sampleRate));
    }
  }
  hall.buffer = air;
  before.delayTime.value = 0.022;
  wet.gain.value = 0.3;
  Object.entries({ threshold: -22, knee: 14, ratio: 2.5, attack: 0.012, release: 0.22 }).forEach(([k, v]) => { squeeze[k].value = v; });
  after.gain.value = 0.8;
  into.connect(dry).connect(squeeze);
  into.connect(before).connect(hall).connect(wet).connect(squeeze);
  squeeze.connect(after).connect(c.destination);
  halls.set(c, into);
  return into;
}

// Several strings excite one soundboard. Centers approximate peaks shared across the
// recorded plucks after masking string harmonics. Widths and coupling are listening controls.
function caseResponse(c, input, out) {
  const bridge = c.createGain(), body = c.createGain();
  input.connect(bridge);
  for (const [hz, width, weight] of [
    [83, 10, .46], [132, 12, .62], [163, 14, .53], [187, 13, .65], [229, 15, .57],
    [270, 17, .54], [336, 16, .48], [432, 19, .42], [540, 22, .32], [784, 25, .21],
  ]) {
    const mode = c.createBiquadFilter(), send = c.createGain();
    mode.type = 'bandpass';
    mode.frequency.value = hz;
    mode.Q.value = hz / width;
    send.gain.value = weight;
    bridge.connect(mode).connect(send).connect(body);
  }
  // Follow actual mean-square excitation of both channels. A bounded increase in coupling
  // lets several overlapping plucks feed the same modes without adding any new attacks.
  const square = c.createWaveShaper(), energy = c.createBiquadFilter(), drive = c.createWaveShaper();
  square.curve = Float32Array.from({ length: 4097 }, (_, i) => Math.min(1, 16 * (i / 2048 - 1) ** 2));
  energy.channelCountMode = 'explicit';
  energy.channelCount = 1;
  energy.type = 'lowpass';
  energy.frequency.value = 8;
  energy.Q.value = -6;
  drive.curve = Float32Array.from({ length: 4097 }, (_, i) => {
    const e = Math.max(0, i / 2048 - 1);
    return 2.65 * e ** 4 / (.11 ** 4 + e ** 4);
  });
  bridge.gain.value = 0;
  input.connect(square).connect(energy).connect(drive).connect(bridge.gain);
  body.connect(out);
}

export class Keyboard {
  constructor(context, instrument = 'harpsichord') {
    this.context = context;
    this.organ = instrument === 'organ';
    this.buffers = new Map();
    this.out = context.createGain();
    this.out.gain.value = 0.8;
    this.out.connect(finish(context));
  }
  buffer(name) {
    if (!this.buffers.has(name)) {
      const loading = get(`./samples/${name}`, 'arrayBuffer').then((b) => this.context.decodeAudioData(b));
      loading.catch(() => this.buffers.delete(name));
      this.buffers.set(name, loading);
    }
    return this.buffers.get(name);
  }
  // Fetch only the keys a piece uses. The harpsichord's room arrives with the first of them.
  async load(keys, octaves = true) {
    if (!this.map) { const all = await get('./instrument.json', 'json'); this.pipes = all.pipes; this.map = all.keys; }
    const ranks = this.organ ? ['organ8', ...(octaves ? ['organ4'] : [])] : ['harpsichord', 'release'];
    const names = [...new Set([...keys].flatMap((m) => ranks.map((rank) => this.map[m][rank][0])))];
    const [room, ...decoded] = await Promise.all([this.organ ? null : this.buffer('room.flac'), ...names.map((n) => this.buffer(n + '.mp3'))]);
    this.ready ??= new Map();
    names.forEach((n, i) => {
      if (this.organ && !this.ready.has(n)) this.seal(decoded[i], this.pipes[n]);
      this.ready.set(n, decoded[i]);
    });
    if (this.input) return;
    if (this.organ) this.input = this.out;             // The pipes were recorded in their own room.
    else this.connectRoom(room);
  }
  // Encoding leaves the two ends of a loop slightly apart. Blend the last instants before the jump.
  seal(buffer, pipe) {
    const rate = buffer.sampleRate, [a, b] = pipe.loop.map((t) => Math.round(t * rate)), n = Math.round(0.02 * rate);
    pipe.loop = [a / rate, b / rate];
    for (let c = 0; c < buffer.numberOfChannels; c += 1) {
      const x = buffer.getChannelData(c);
      for (let i = 1; i <= n; i += 1) x[b - n + i] += (x[a - n + i] - x[b - n + i]) * i / n;
    }
  }
  connectRoom(room) {
    const c = this.context;
    this.input = c.createGain();
    this.input.channelCount = 2;
    this.input.channelCountMode = 'explicit';
    this.input.connect(this.out);
    // Each ear of the room hears some of the other side.
    const split = c.createChannelSplitter(2), merge = c.createChannelMerger(2);
    this.input.connect(split);
    for (const from of [0, 1]) for (const to of [0, 1]) {
      const g = c.createGain();
      g.gain.value = from === to ? 0.74 : 0.26;
      split.connect(g, from);
      g.connect(merge, 0, to);
    }
    const reverb = c.createConvolver();
    reverb.normalize = false;
    reverb.buffer = room;
    merge.connect(reverb).connect(this.out);
    caseResponse(c, this.input, this.out);
  }
  source(sample, rate, gain, at, until, tau, bus) {
    const s = this.context.createBufferSource(), g = this.context.createGain();
    s.buffer = this.ready.get(sample);
    s.playbackRate.value = rate;
    s.connect(g).connect(bus);
    s.start(at);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.0004);
    if (tau) {
      g.gain.setValueAtTime(gain, Math.max(at + 0.0004, until));
      g.gain.setTargetAtTime(0, Math.max(at + 0.0004, until), tau);
      s.stop(until + 0.35);
    }
    s.onended = () => g.disconnect();
  }
  // Hold a pipe on its loop, then join the recorded release where the two waves agree.
  pipe([name, rate, gain], on, off, bus) {
    const c = this.context, buffer = this.ready.get(name), { loop: [a, b], edge, tau } = this.pipes[name];
    const length = off - on, width = Math.min(0.075, length / 2), end = off - Math.min(0.045, length / 4), begin = end - width;
    const s = c.createBufferSource(), g = c.createGain(), level = db(gain);
    s.buffer = buffer; s.playbackRate.value = rate;
    s.loop = true; s.loopStart = a; s.loopEnd = b;
    s.connect(g).connect(bus);
    s.start(on);
    s.onended = () => g.disconnect();
    g.gain.setValueAtTime(level, on);
    let at = (begin - on) * rate;
    if (at > b) at = a + (at - a) % (b - a);
    const [join, match] = this.join(buffer, at, edge - (off - begin) * rate, width * rate);
    if (length < 0.5 && match < 0.86) {
      // Still speaking: let the first attack die away instead of splicing in a different sound.
      g.gain.setTargetAtTime(0, off, tau);
      s.stop(off + 0.72);
      return;
    }
    const steps = Float32Array.from({ length: 16 }, (_, i) => 0.5 - 0.5 * Math.cos(Math.PI * i / 15));
    g.gain.setValueCurveAtTime(steps.map((v) => level * (1 - v)), begin, width);
    s.stop(end + 0.01);
    const tail = c.createBufferSource(), h = c.createGain();
    tail.buffer = buffer; tail.playbackRate.value = rate;
    tail.connect(h).connect(bus);
    h.gain.setValueAtTime(0, on);
    h.gain.setValueCurveAtTime(steps.map((v) => level * v), begin, width);
    tail.start(begin, join);
    tail.onended = () => h.disconnect();
  }
  join(buffer, at, center, width) {
    const x = buffer.getChannelData(0), sr = buffer.sampleRate, skip = 4;
    const p = Math.round(at * sr), q = Math.round(center * sr), n = Math.round(width * sr), r = Math.round(0.015 * sr);
    let best = -1, where = q, own = 1e-20;
    for (let i = 0; i < n; i += skip) own += x[p + i] ** 2;
    for (let d = -r; d <= r; d += 2) {
      let dot = 0, power = 1e-20;
      for (let i = 0; i < n; i += skip) { const v = x[q + d + i]; dot += v * x[p + i]; power += v * v; }
      const match = dot / Math.sqrt(own * power);
      if (match > best) { best = match; where = q + d; }
    }
    return [where / sr, best];
  }
  note(m, on, off, octave, bus = this.input) {
    if (this.organ) {
      this.pipe(this.map[m].organ8, on, off, bus);
      if (octave) this.pipe(this.map[m].organ4, on, off, bus);
      return;
    }
    const k = this.map[m], [name, rate, gain] = k.harpsichord;
    this.source(name, rate, db(gain), on, off, between(m, 0.052, 0.026), bus);
    if (octave) this.source(name, rate * k.octave, 0.38 * db(gain), on + 0.0017, off, between(m, 0.026, 0.013), bus);
    this.source(k.release[0], k.release[1], 0.36 * db(k.release[2]), off, 0, 0, bus);
  }
}

// One performance, laid end to end from readings. Pausing suspends the clock, so held notes stay where they are.
export class Performance {
  // onBass(note, round) follows the bass. onNeed() is called while the end is open.
  constructor(instrument, { onBass, onNeed, onEnd }) {
    Object.assign(this, { instrument, onBass, onNeed, onEnd, notes: [], bass: [], rounds: [], length: 0, closed: false, next: 0, shown: -1 });
    const c = instrument.context;
    this.bus = c.createGain();
    this.bus.connect(instrument.input);
    this.start = c.currentTime + 0.15;
    this.timer = setInterval(() => this.tick(), 100);
  }
  get now() { return this.instrument.context.currentTime - this.start; }
  // `count` bass notes make a round. Keep the first `rounds` of the reading, or all of it if it is the last.
  add(reading, { count, rounds, last }) {
    const from = this.rounds.length ? Math.max(this.length, this.now + 0.1) : 0, stay = count * rounds;
    const cut = last ? Infinity : reading.bass[stay];
    this.notes.push(...reading.notes.filter((n) => n[1] < cut - 0.01).sort((a, b) => a[1] - b[1])
      .map(([m, on, off, octave]) => [m, from + on, from + Math.min(off, cut), octave]));
    reading.bass.forEach((t, i) => {
      if (i >= stay && !last) return;
      if (i < stay && i % count === 0) this.rounds.push(from + t);
      this.bass.push([from + t, i < stay ? i % count : count, this.rounds.length]);
    });
    this.length = from + (last ? reading.length : cut);
    this.closed = Boolean(last);
    this.again = last ? null : [reading, { count, rounds }];
    this.tick();
  }
  // Leave at the next barline of the round that has not been handed to the audio clock, and play the ending from there.
  end(reading, count) {
    const at = this.rounds.find((t) => t >= this.now + 2.7) ?? this.length;
    this.notes = this.notes.filter((n) => n[1] < at - 0.005);
    this.bass = this.bass.filter((b) => b[0] < at - 0.005);
    this.rounds = this.rounds.filter((t) => t < at - 0.005);
    this.notes.forEach((n, i) => { if (i >= this.next) n[2] = Math.min(n[2], at); });
    this.length = at;
    this.add(reading, { count, rounds: 1, last: true });
  }
  tick() {
    const { now } = this;
    // Background tabs wake once a second, so stay further ahead than that.
    while (this.next < this.notes.length && this.notes[this.next][1] < now + 2.5) {
      const [m, on, off, octave] = this.notes[this.next++];
      // Past starts fire immediately in Web Audio. Keep later attacks on the original clock.
      if (on < now) continue;
      this.instrument.note(m, this.start + on, this.start + off, octave, this.bus);
    }
    let i = this.shown;
    while (i + 1 < this.bass.length && this.bass[i + 1][0] <= now) i += 1;
    if (i !== this.shown) { this.shown = i; this.onBass(this.bass[i][1], this.bass[i][2]); }
    if (!this.closed) {
      this.onNeed();
      // Nothing new in time: go round again with what was played last.
      if (this.again && this.length < now + 3) this.add(...this.again);
    } else if (now > this.length + 1.6) {
      this.finishWriting?.();
      this.stop();
    }
  }
  stop() {
    clearInterval(this.timer);
    const c = this.instrument.context;
    this.bus.gain.setTargetAtTime(0, c.currentTime, 0.03);
    setTimeout(() => this.bus.disconnect(), 400);
    this.onEnd();
  }
}
