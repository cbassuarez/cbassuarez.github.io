// Real String renderer/simulation/Web Audio with an isolated WebSocket fixture.
// This never connects to the shared lobby or publishes synthetic plucks.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const testUrl = process.env.STRING_SOURCES_TEST_URL || 'http://127.0.0.1:5178/labs/string/';
const address = new URL(testUrl);
assert.ok(address.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(address.hostname), 'Use an isolated HTTP loopback preview');
const origin = address.origin;
const screenshotDirectory = process.env.STRING_SOURCES_SCREENSHOT_DIR && resolve(process.env.STRING_SOURCES_SCREENSHOT_DIR);
if (screenshotDirectory) await mkdir(screenshotDirectory, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true, args: ['--mute-audio'],
});
const errors = [];
const page = await browser.newPage();
page.setDefaultTimeout(7000);
page.setDefaultNavigationTimeout(10000);
page.on('pageerror', error => errors.push(String(error)));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

// First four hex digits select a known palette color; the middle four put
// each fixture on a different lane. Assertions observe production strokes.
const people = {
  self: '000000800000', member: '000800400000', cursor: '000900600000',
  replay: '000600a00000', join: '000500c00000', pluck: '000100500000',
  legacy: '000200700000', unknown: '000300900000', late: '000400e00000',
  web: '000700d00000', stale: '000a00f00000',
};
const palette = [[0,98,207],[235,104,0],[121,149,52],[142,92,51],[124,133,140],
  [246,188,38],[216,34,51],[0,153,82],[154,56,161],[0,142,183]];

await page.evaluateOnNewDocument((self) => {
  // The initialization hook also visits opaque auxiliary documents. Only the
  // actual same-origin participant document needs this seeded local state.
  try {
    localStorage.setItem('prae:string:who', self);
    localStorage.setItem('prae:string:help:refined:v1', '1');
  } catch {}
  const probe = window.__stringSources = { sockets: [], strokes: [], oscillators: [], contexts: [] };
  class FixtureSocket extends EventTarget {
    static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
    readyState = 0;
    constructor(url) {
      super(); this.url = String(url); this.sent = []; probe.sockets.push(this);
      queueMicrotask(() => { this.readyState = 1; this.dispatchEvent(new Event('open')); });
    }
    send(raw) { this.sent.push(JSON.parse(raw)); }
    close() { this.readyState = 3; this.dispatchEvent(new Event('close')); }
    receive(event) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(event) })); }
  }
  window.WebSocket = FixtureSocket;

  const paths = new WeakMap();
  const proto = CanvasRenderingContext2D.prototype;
  const beginPath = proto.beginPath, moveTo = proto.moveTo, quadratic = proto.quadraticCurveTo, lineTo = proto.lineTo, stroke = proto.stroke;
  proto.beginPath = function (...args) { paths.set(this, { count: 0, firstY: null, minY: Infinity, maxY: -Infinity }); return beginPath.apply(this, args); };
  proto.moveTo = function (x, y) {
    const path = paths.get(this); if (path) { path.firstY ??= y; path.minY = Math.min(path.minY, y); path.maxY = Math.max(path.maxY, y); }
    return moveTo.call(this, x, y);
  };
  proto.quadraticCurveTo = function (...args) {
    const path = paths.get(this); if (path) { path.count++; path.minY = Math.min(path.minY, args[1], args[3]); path.maxY = Math.max(path.maxY, args[1], args[3]); }
    return quadratic.apply(this, args);
  };
  proto.lineTo = function (x, y) {
    const path = paths.get(this); if (path) { path.minY = Math.min(path.minY, y); path.maxY = Math.max(path.maxY, y); }
    return lineTo.call(this, x, y);
  };
  proto.stroke = function (...args) {
    const path = paths.get(this);
    // Sympathy threads have one curve. Full string paths have 718 curves.
    if (this.canvas.id === 'stage' && path?.count >= 700) {
      probe.strokes.push({ color: this.strokeStyle, dash: this.getLineDash(), width: this.lineWidth,
        cap: this.lineCap, join: this.lineJoin, shadowBlur: this.shadowBlur,
        shadowColor: this.shadowColor, shadowY: this.shadowOffsetY,
        dpr: devicePixelRatio, height: innerHeight, ...path });
      if (probe.strokes.length > 4000) probe.strokes.splice(0, 2000);
    }
    return stroke.apply(this, args);
  };
  const NativeAudio = window.AudioContext || window.webkitAudioContext;
  if (NativeAudio) {
    window.AudioContext = class extends NativeAudio {
      constructor(...args) {
        super(...args); probe.contexts.push(this);
        const createOscillator = this.createOscillator;
        this.createOscillator = (...params) => {
          const oscillator = createOscillator.apply(this, params), start = oscillator.start;
          oscillator.start = (...times) => { probe.oscillators.push({ frequency: oscillator.frequency.value, type: oscillator.type }); return start.apply(oscillator, times); };
          return oscillator;
        };
      }
    };
  }
}, people.self);

await page.setRequestInterception(true);
page.on('request', request => {
  const url = new URL(request.url());
  if (url.origin === origin && ['GET', 'HEAD'].includes(request.method())) void request.continue().catch(() => {});
  else void request.abort().catch(() => {});
});

let frame;
async function emit(event) {
  await frame.evaluate(message => {
    const socket = window.__stringSources.sockets.find(socket => socket.url.includes('/api/string/socket'));
    if (!socket) throw new Error('String fixture socket not connected');
    socket.receive(message);
  }, event);
}
async function strokes(who, { clear = true, wait = 90 } = {}) {
  if (clear) await frame.evaluate(() => { window.__stringSources.strokes.length = 0; });
  await pause(wait);
  const rgb = palette[parseInt(who.slice(0, 4), 16) % palette.length];
  const lane = .5 + (((parseInt(who.slice(4, 8), 16) & 255) / 255) - .5) * .4;
  return frame.evaluate(({ rgb, lane }) => window.__stringSources.strokes.filter(stroke => {
    const observed = stroke.color.match(/[\d.]+/g)?.slice(0, 3).map(Number);
    return observed?.every((channel, index) => channel === rgb[index]) && Math.abs(stroke.firstY / stroke.height - lane) < .002;
  }), { rgb, lane });
}
async function expectSource(who, source) {
  const observed = await strokes(who);
  assert.ok(observed.length, `${who} has an actual rendered string`);
  for (const stroke of observed) {
    assert.equal(stroke.cap, 'round');
    assert.equal(stroke.join, 'round');
    if (source === 'ssh') {
      assert.deepEqual(stroke.dash, [5, 5], `${who} is fine dashes`);
      assert.ok(Math.abs(stroke.width - 1.7) < .0001, `${who} has the approved 1.7px stroke`);
    } else {
      assert.deepEqual(stroke.dash, [], `${who} retains the solid browser stroke`);
      assert.ok(stroke.width > 2 && stroke.width < 3.5, `${who} retains browser thickness`);
      assert.equal(stroke.shadowBlur, 6 * stroke.dpr, `${who} retains its cast shadow`);
      assert.equal(stroke.shadowY, 2.5 * stroke.dpr);
      assert.equal(stroke.shadowColor, 'rgba(0, 0, 0, 0.32)');
    }
  }
  return observed;
}
const pluck = (who, source) => ({ type: 'pluck', who, ...(source === undefined ? {} : { source }), x: .43, y: .57, force: .7, pull: .5, speed: .5, width: .5, sign: 1, t: Date.now() });

try {
  // Keep mobile/touch emulation constant: toggling those flags causes Chrome
  // to reload and would replace the fixture session during the resize check.
  await page.setViewport({ width: 1100, height: 780, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto(testUrl, { waitUntil: 'domcontentloaded' });
  for (let attempt = 0; attempt < 70 && !frame; attempt++) {
    for (const candidate of page.frames()) if (await candidate.$('#stage')) { frame = candidate; break; }
    if (!frame) await pause(30);
  }
  assert.ok(frame, 'Existing String participant page loaded');
  await frame.waitForFunction(() => window.__stringSources?.sockets.some(socket => socket.url.includes('/api/string/socket') && socket.readyState === 1));
  assert.equal(await frame.$('dialog[open]'), null, 'No automatic dialog in the fixture');
  await expectSource(people.self, 'web');

  // Use an actual pointer gesture to unlock real Web Audio, then discard the
  // resulting local sound. No audio backend or simulation is replaced.
  await frame.click('#stage', { offset: { x: 450, y: 340 } });
  const now = Date.now();
  await emit({ type: 'hello', who: people.self, source: 'web', serverNow: now,
    members: [{ who: people.member, source: 'ssh' }, { who: people.legacy }, { who: people.unknown, source: 'unknown' }],
    cursors: [{ who: people.cursor, source: 'ssh', x: .6, t: now }],
    plucks: [{ ...pluck(people.replay, 'ssh'), t: now - 500 }, { ...pluck(people.stale, 'ssh'), t: now - 5000 }],
  });
  await pause(320);
  for (const key of ['member', 'cursor', 'replay']) await expectSource(people[key], 'ssh');
  for (const key of ['legacy', 'unknown']) await expectSource(people[key], 'web');
  assert.equal((await strokes(people.stale)).length, 0, 'Stale replay does not manufacture a current participant');
  await emit({ type: 'join', who: people.join, source: 'ssh', t: Date.now() });
  await expectSource(people.join, 'ssh');
  await emit(pluck(people.pluck, 'ssh'));
  await pause(300);
  const moving = await expectSource(people.pluck, 'ssh');
  assert.ok(moving.some(stroke => stroke.maxY - stroke.minY > .2), 'SSH pluck excites the actual string simulation');

  // Unclassified connections begin solid, then authoritative metadata changes
  // their surface. Calls without source, including local sympathetic coupling,
  // must retain that classification rather than reverting it to browser.
  await emit({ type: 'cursor', who: people.late, x: .5, t: Date.now() });
  await expectSource(people.late, 'web');
  await emit({ type: 'cursor', who: people.late, source: 'ssh', x: .6, t: Date.now() });
  await expectSource(people.late, 'ssh');
  await emit(pluck(people.late));
  await pause(300);
  await expectSource(people.late, 'ssh');
  await emit({ type: 'leave', who: people.late, source: 'ssh', t: Date.now() });
  await emit(pluck(people.late));
  await pause(300);
  await expectSource(people.late, 'ssh');
  await emit(pluck(people.web, 'web'));
  await pause(300);
  await expectSource(people.web, 'web');
  await expectSource(people.member, 'ssh');

  const audio = await frame.evaluate(() => ({ states: window.__stringSources.contexts.map(context => context.state), oscillators: window.__stringSources.oscillators }));
  assert.ok(audio.states.includes('running'), 'Real Web Audio runs after the pointer gesture');
  assert.ok(audio.oscillators.length > 1 && audio.oscillators.every(oscillator => oscillator.type === 'sine' && Number.isFinite(oscillator.frequency) && oscillator.frequency > 0), 'Existing synthesis handles fixture plucks');
  const outbound = await frame.evaluate(() => window.__stringSources.sockets.find(socket => socket.url.includes('/api/string/socket')).sent);
  assert.equal(outbound.filter(event => event.type === 'pluck').length, 1, 'Only the intentional local gesture sends a pluck; fixture events are not echoed');
  if (screenshotDirectory) await page.screenshot({ path: `${screenshotDirectory}/desktop.png` });

  await page.setViewport({ width: 320, height: 740, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await pause(140);
  assert.equal(await frame.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'No horizontal overflow at 320px');
  assert.ok(await frame.$eval('#stage', canvas => canvas.width > 0 && canvas.height > 0), 'Canvas survives the phone resize');
  await expectSource(people.member, 'ssh');
  await expectSource(people.web, 'web');
  if (screenshotDirectory) await page.screenshot({ path: `${screenshotDirectory}/phone-320.png` });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ sourcePaths: ['hello.members', 'hello.cursors', 'recent replay', 'join', 'live pluck', 'late cursor metadata', 'missing source', 'unknown source', 'leave retention'], sshStroke: { dash: [5, 5], width: 1.7, caps: 'round' }, browserSolidAndShadow: 'preserved', actualSimulationAndAudio: 'passed', width320: 'passed', errors }, null, 2));
} finally { await browser.close(); }
