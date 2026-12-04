// Exported-PCM and state tests only; no browser, live room, WAV or pluck events.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import vm from 'node:vm';

const repo = fileURLToPath(new URL('../', import.meta.url));
const enginePath = 'public/labs/string/bow-engine.js';
const baselineRef = process.env.STRING_GLISS_BASELINE || '51bdf8c';
const beforeSource = execFileSync('git', ['show', `${baselineRef}:${enginePath}`], { cwd: repo, encoding: 'utf8' });
const afterSource = readFileSync(new URL('../' + enginePath, import.meta.url), 'utf8');
const load = source => {
  const context = vm.createContext({});
  vm.runInContext(source, context);
  return context.GlassThreadV3;
};
const before = load(beforeSource), after = load(afterSource);
const SR = 44100;
const cents = (a, b) => 1200 * Math.log2(a / b);

function pcmDifference(a, b) {
  assert.equal(a.length, b.length);
  let maximum = 0, sum = 0;
  for (let i = 0; i < a.length; i++) {
    const error = a[i] - b[i];
    maximum = Math.max(maximum, Math.abs(error)); sum += error * error;
  }
  return { max: maximum, rms: Math.sqrt(sum / a.length) };
}

function pitchFromPCM(samples, rate, expected, start, end) {
  // Independent normalized autocorrelation, including the first strong period;
  // the declared target bounds the search broadly, rather than supplying F0.
  const first = Math.round(start * rate), length = Math.min(16384, Math.round((end - start) * rate));
  const raw = samples.subarray(first, first + length);
  const mean = raw.reduce((sum, value) => sum + value, 0) / length;
  const window = Float64Array.from({ length }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / length));
  const data = Float64Array.from(raw, (value, i) => (value - mean) * window[i]);
  const low = Math.max(2, Math.floor(rate / (expected * 4)));
  const high = Math.min(Math.floor(length / 2), Math.ceil(rate / Math.max(8, expected / 4)));
  const correlation = new Float64Array(high + 2);
  for (let lag = 0; lag <= high + 1; lag++) {
    let dot = 0, correction = 0;
    for (let i = 0; i < length - lag; i++) { dot += data[i] * data[i + lag]; correction += window[i] * window[i + lag]; }
    correlation[lag] = dot / Math.max(correction, 1e-30);
  }
  const energy = correlation[0];
  for (let lag = 0; lag < correlation.length; lag++) correlation[lag] /= energy;
  const peaks = [];
  for (let lag = low; lag <= high; lag++) {
    const left = correlation[lag - 1], right = correlation[lag + 1];
    if (correlation[lag] > left && correlation[lag] >= right) peaks.push(lag);
  }
  assert(peaks.length, 'PCM contains no resolved periodic peak');
  const maximum = Math.max(...peaks.map(lag => correlation[lag]));
  const lag = peaks.find(l => correlation[l] >= Math.max(.55, maximum * .85));
  assert(lag, 'PCM has insufficient periodicity to establish fundamental pitch');
  const left = correlation[lag - 1], center = correlation[lag], right = correlation[lag + 1];
  const denominator = left - 2 * center + right;
  const correction = Math.abs(denominator) > 1e-20 ? .5 * (left - right) / denominator : 0;
  return { hz: rate / (lag + correction), periodicity: center };
}

function spectrum(samples, start, count = 16384) {
  const real = new Float64Array(count), imaginary = new Float64Array(count);
  for (let i = 0; i < count; i++) real[i] = samples[start + i] * (.5 - .5 * Math.cos(2 * Math.PI * i / count));
  for (let i = 1, j = 0; i < count; i++) {
    let bit = count >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [real[i], real[j]] = [real[j], real[i]];
  }
  for (let length = 2; length <= count; length *= 2) {
    const angle = -2 * Math.PI / length;
    for (let first = 0; first < count; first += length) {
      for (let j = 0; j < length / 2; j++) {
        const wr = Math.cos(angle * j), wi = Math.sin(angle * j), even = first + j, odd = even + length / 2;
        const tr = real[odd] * wr - imaginary[odd] * wi, ti = real[odd] * wi + imaginary[odd] * wr;
        real[odd] = real[even] - tr; imaginary[odd] = imaginary[even] - ti;
        real[even] += tr; imaginary[even] += ti;
      }
    }
  }
  return Float64Array.from({ length: count / 2 }, (_, i) => real[i] ** 2 + imaginary[i] ** 2);
}

function outsideExpectedPower(samples, frequency) {
  let total = 0, outside = 0;
  for (const time of [1.5, 1.8, 2.1]) {
    const density = spectrum(samples, Math.round(time * SR));
    for (let bin = 1; bin < density.length; bin++) {
      const hz = bin * SR / (density.length * 2);
      if (hz < 40 || hz > .45 * SR) continue;
      const harmonic = Math.round(hz / frequency);
      const expected = (harmonic >= 1 && Math.abs(hz - harmonic * frequency) <= 13)
        || [2.731, 5.347].some(ratio => Math.abs(hz - ratio * frequency) <= 13);
      total += density[bin];
      if (!expected) outside += density[bin];
    }
  }
  return outside / Math.max(total, 1e-30);
}

test('constant pitch and identical frequency commands preserve committed bow PCM exactly', t => {
  for (const frequency of [55, 220, 1760]) {
    const events = [{ time: .05, type: 'start', pressure: .55 }, { time: 1, type: 'pressure', pressure: .8 }, { time: 1.6, type: 'release' }];
    const options = { sampleRate: SR, frequency, duration: 3.5, events };
    const expected = before.render(options).samples;
    for (const supplied of [false, true]) {
      const current = after.render({ ...options, events: events.map(event => supplied && event.type !== 'release' ? { ...event, frequency } : event) }).samples;
      assert.equal(pcmDifference(expected, current).max, 0, `constant ${frequency}Hz, explicit frequency=${supplied}`);
    }
  }
  t.diagnostic(`Reference ${baselineRef}; current engine SHA256 ${createHash('sha256').update(afterSource).digest('hex')}`);
});

test('held pitch moves preserve phase/contact/material history and track PCM targets', t => {
  const core = new after.Core({ sampleRate: SR, frequency: 110 });
  const control = new after.Core({ sampleRate: SR, frequency: 110 });
  const base = [{ time: .05, type: 'start', pressure: .55 }, { time: 3, type: 'release' }];
  base.forEach(event => { core.schedule(event); control.schedule(event); });
  core.schedule({ time: 1, type: 'pressure', pressure: .55, frequency: 1760 });
  core.schedule({ time: 2, type: 'pressure', pressure: .55, frequency: 110 });
  const initialHarmonics = core.harmonics;
  const samples = new Float32Array(SR * 5);
  let maxCentsStep = 0;
  for (let frame = 0; frame < samples.length; frame++) {
    const phase = core.phase, mode0 = core.modePhase0, mode1 = core.modePhase1, previousFrequency = core.frequency, previousEnergy = core.energy;
    const value = core.next(); control.next(); samples[frame] = value;
    assert(Number.isFinite(value) && Math.abs(value) < 1, 'finite unclipped dynamic output');
    maxCentsStep = Math.max(maxCentsStep, Math.abs(cents(core.frequency, previousFrequency)));
    if (core.gate && previousEnergy > 1e-7) {
      assert(Math.abs(core.phase - ((phase + core.frequency / SR) % 1)) < 1e-12, 'body phase continues');
      assert(Math.abs(core.modePhase0 - ((mode0 + 2.731 * core.frequency / SR) % 1)) < 1e-12, 'first mode phase continues');
      assert(Math.abs(core.modePhase1 - ((mode1 + 5.347 * core.frequency / SR) % 1)) < 1e-12, 'second mode phase continues');
    }
    if (frame % 128 === 0) for (const field of ['contact', 'energy', 'texture', 'textureGoal', 'textureSeed', 'textureDistance', 'releaseAge', 'gate']) {
      assert.equal(core[field], control[field], `pitch update does not reset ${field}`);
    }
    const mix = core.snapshot().pitchMix;
    if (mix > 0 && mix < 1) assert(core.frequency * initialHarmonics <= .4 * SR + 1e-7, 'old fixed table stays inside its safe pitch support during crossfade');
  }
  assert(maxCentsStep < 20, `continuous glide, max ${maxCentsStep} cents/sample`);
  const measured = [];
  for (const [start, end, target] of [[.4, .85, 110], [1.35, 1.85, 1760], [2.35, 2.85, 110]]) {
    const pitch = pitchFromPCM(samples, SR, target, start, end);
    assert(Math.abs(cents(pitch.hz, target)) <= 15, `PCM target ${target}Hz measured ${pitch.hz}`);
    measured.push({ target, ...pitch });
  }
  const tail = samples.subarray(samples.length - SR / 2);
  const tailRms = Math.sqrt(tail.reduce((sum, value) => sum + value * value, 0) / tail.length);
  assert(tailRms <= 1e-4, 'normal release tail completes after gliss');
  t.diagnostic(JSON.stringify({ maxCentsStep, measured, tailRms }));
});

test('low-to-high held transition does not retain aliased low-register banks', t => {
  const events = [{ time: .05, type: 'start', pressure: .55 }, { time: .8, type: 'pressure', pressure: .55, frequency: 4000 }, { time: 2.8, type: 'release' }];
  const options = { sampleRate: SR, frequency: 110, duration: 4, events };
  const dynamic = after.render(options).samples;
  const repeat = after.render(options).samples;
  assert(pcmDifference(dynamic, repeat).max <= 1e-7, 'dynamic render is reproducible');
  const correctHigh = after.render({ ...options, frequency: 4000, events: events.filter(event => event.time !== .8) }).samples;
  const currentExcess = outsideExpectedPower(dynamic, 4000), staticExcess = outsideExpectedPower(correctHigh, 4000);
  // Descriptive off-band energy is compared against a correct-bank control;
  // legitimate 2.731x / 5.347x authored modes are explicitly retained.
  assert(currentExcess <= Math.max(staticExcess * 4, 1e-5), `high plateau excess ${currentExcess}, correct static bank ${staticExcess}`);
  t.diagnostic(JSON.stringify({ dynamicOffBandPower: currentExcess, staticOffBandPower: staticExcess, repeatMaxError: pcmDifference(dynamic, repeat).max }));
});
