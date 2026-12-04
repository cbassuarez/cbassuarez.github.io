// Real native SSH -> existing shared String lobby -> Web Audio integration.
// Defaults target an already-running isolated local SSH server. Production
// runs need STRING_SSH_TARGET/PORT and make three intentional lobby plucks.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const target = process.env.STRING_SSH_TARGET || 'visitor@127.0.0.1';
const port = process.env.STRING_SSH_PORT || '2238';
const lobby = 'https://cbassuarez.com/labs/string/';
const preview = process.env.STRING_TEST_PREVIEW_URL;
if (preview) {
  const address = new URL(preview);
  assert.ok(address.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(address.hostname)
    && !address.username && !address.password, 'Preview URL must be an HTTP loopback address without credentials');
}
const browserURL = preview || lobby;
const marker = 'CBASSUAREZ_OPEN_URL\t';
const work = resolve(process.env.STRING_TEST_WORK_DIR || fileURLToPath(new URL('../../string-ssh-qa/', import.meta.url)));
await mkdir(work, { recursive: true });
const visit = await mkdtemp(join(work, 'visit-'));
const knownHosts = join(visit, 'known_hosts');
const connections = [];
const errors = [];
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const palette = [[0, 98, 207], [235, 104, 0], [121, 149, 52], [142, 92, 51], [124, 133, 140],
  [246, 188, 38], [216, 34, 51], [0, 153, 82], [154, 56, 161], [0, 142, 183]];
let browser;

assert.ok(!target.startsWith('-') && /^\d+$/.test(port), 'Use an SSH target and numeric port');

function connectSSH(label) {
  const args = [
    '-F', '/dev/null', '-tt', '-p', port,
    // The public server accepts keyboard-interactive with no questions.
    // BatchMode would disable that anonymous authentication path.
    '-o', 'PreferredAuthentications=keyboard-interactive',
    '-o', 'KbdInteractiveAuthentication=yes', '-o', 'PubkeyAuthentication=no', '-o', 'PasswordAuthentication=no',
    '-o', `UserKnownHostsFile=${knownHosts}`, '-o', 'GlobalKnownHostsFile=/dev/null',
    '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=10',
    '-o', 'ServerAliveInterval=5', '-o', 'ServerAliveCountMax=2',
    target, 'string', '--browser-opener',
  ];
  const child = spawn('ssh', args, { stdio: ['pipe', 'pipe', 'pipe'] });
  const session = { label, child, terminal: '', diagnostics: '', ended: false, launchError: null };
  child.stdout.on('data', (data) => { session.terminal = (session.terminal + data).slice(-200000); });
  child.stderr.on('data', (data) => { session.diagnostics = (session.diagnostics + data).slice(-20000); });
  child.stdin.on('error', () => {});
  child.on('error', (error) => { session.launchError = String(error); });
  session.exit = new Promise((resolve) => child.once('close', (code) => { session.ended = true; resolve(code); }));
  connections.push(session);
  return session;
}

async function until(check, label, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    const failed = connections.find((session) => session.launchError || session.ended);
    assert.ok(!failed, `${label}: SSH ${failed?.label} ended; ${failed?.launchError || failed?.diagnostics || ''}`);
    await pause(30);
  }
  assert.fail(`${label}; SSH state: ${JSON.stringify(connections.map((session) => ({ label: session.label, diagnostics: session.diagnostics, terminal: session.terminal.slice(-1500) })))}`);
}

function openRequests(session) {
  return [...session.diagnostics.matchAll(/CBASSUAREZ_OPEN_URL\t([^\r\n]+)/g)].map((match) => match[1]);
}

async function joined(session) {
  await until(() => session.terminal.includes('0 sent here'), `${session.label} joins the actual String room`);
  await pause(150);
  assert.deepEqual(openRequests(session), [], `${session.label}: entry does not auto-open a browser`);
  assert.equal(session.terminal.includes('cmd/ctrl-click'), false, `${session.label}: entry has no fallback layer`);
}

async function participantFrame(page) {
  for (let attempt = 0; attempt < 100; attempt++) {
    for (const frame of page.frames()) if (await frame.$('#string-help-dialog')) return frame;
    await pause(30);
  }
  assert.fail('The emitted URL did not open the existing String frontend');
}

async function nextSSHPluck(frame, after, expectedWho = null) {
  try {
    await frame.waitForFunction((index, who) => window.__stringProbe.messages.slice(index).some((message) => (
      message.type === 'pluck' && message.source === 'ssh' && /^[0-9a-f]{12}$/.test(message.who) && (!who || message.who === who)
    )), { polling: 100 }, after, expectedWho);
  } catch (error) {
    const observed = await frame.evaluate(() => ({
      recentEvents: window.__stringProbe.messages.slice(-25).map(({ type, source, who, x }) => ({ type, source, who, x })),
      contextStates: window.__stringProbe.contexts.map((context) => context.state),
      browserPlucksSent: window.__stringProbe.browserPlucksSent,
    }));
    const failure = { error: String(error), observed, ssh: connections.map((session) => ({ label: session.label, terminal: session.terminal.slice(-6000), diagnostics: session.diagnostics })) };
    await writeFile(join(visit, 'failure.json'), JSON.stringify(failure, null, 2) + '\n');
    throw new Error(`No authoritative SSH pluck observed; diagnostics: ${join(visit, 'failure.json')}; browser: ${JSON.stringify(observed)}`, { cause: error });
  }
  return frame.evaluate((index, who) => window.__stringProbe.messages.slice(index).find((message) => (
    message.type === 'pluck' && message.source === 'ssh' && /^[0-9a-f]{12}$/.test(message.who) && (!who || message.who === who)
  )), after, expectedWho);
}

async function audioAfter(frame, message, label) {
  await frame.waitForFunction((at) => (
    window.__stringProbe.oscillatorStarts.some((note) => note.at >= at)
    && window.__stringProbe.samples.some((sample) => sample.at >= at && sample.peak > 0.0001)
  ), { polling: 100 }, message.at);
  const audio = await frame.evaluate((at) => ({
    contextStates: window.__stringProbe.contexts.map((context) => context.state),
    peak: Math.max(0, ...window.__stringProbe.samples.filter((sample) => sample.at >= at).map((sample) => sample.peak)),
    rms: Math.max(0, ...window.__stringProbe.samples.filter((sample) => sample.at >= at).map((sample) => sample.rms)),
    notesAfterEvent: window.__stringProbe.oscillatorStarts.filter((note) => note.at >= at).length,
    localCanvasPlucks: window.__stringProbe.localCanvasPlucks,
    browserPlucksSent: window.__stringProbe.browserPlucksSent,
    documentHidden: document.hidden,
  }), message.at);
  assert.ok(audio.contextStates.length > 0 && audio.contextStates.every((state) => state === 'running'), `${label}: Web Audio runs after Play String`);
  assert.ok(audio.peak > 0.0001 && audio.rms > 0, `${label}: actual compressor output is nonzero`);
  assert.equal(audio.localCanvasPlucks, 0, `${label}: no local canvas pluck unlocked or supplied the sound`);
  assert.equal(audio.browserPlucksSent, 0, `${label}: the browser did not originate a pluck`);
  return audio;
}

async function stringStroke(frame, who, surface, after, label) {
  const rgb = palette[parseInt(who.slice(0, 4), 16) % palette.length];
  await frame.waitForFunction((expected, ssh, since) => window.__stringProbe.strokes.some((stroke) => (
    stroke.at >= since && stroke.quadratics >= 700 && JSON.stringify(stroke.rgb) === JSON.stringify(expected)
    && stroke.lineCap === 'round'
    && (ssh ? JSON.stringify(stroke.dash) === '[5,5]' && Math.abs(stroke.lineWidth - 1.7) < 0.0001
      && stroke.shadowBlur === 0 && stroke.shadowOffsetY === 0
      : stroke.dash.length === 0 && stroke.lineWidth > 1.7 && stroke.shadowBlur > 0 && stroke.shadowOffsetY > 0)
  )), { polling: 100 }, rgb, surface === 'ssh', after);
  const stroke = await frame.evaluate((expected, ssh, since) => window.__stringProbe.strokes.findLast((item) => (
    item.at >= since && item.quadratics >= 700 && JSON.stringify(item.rgb) === JSON.stringify(expected)
    && item.lineCap === 'round'
    && (ssh ? JSON.stringify(item.dash) === '[5,5]' && Math.abs(item.lineWidth - 1.7) < 0.0001
      && item.shadowBlur === 0 && item.shadowOffsetY === 0
      : item.dash.length === 0 && item.lineWidth > 1.7 && item.shadowBlur > 0 && item.shadowOffsetY > 0)
  )), rgb, surface === 'ssh', after);
  assert.ok(stroke, `${label}: real full-string stroke has the expected surface and identity color`);
  return { who, source: surface, expectedRGB: rgb, ...stroke };
}

try {
  const first = connectSSH('first');
  await joined(first);
  first.child.stdin.write('\r');
  await until(() => openRequests(first).length === 1, 'Enter explicitly requests the existing shared browser lobby');
  assert.deepEqual(openRequests(first), [lobby]);
  assert.equal(first.terminal.includes(lobby), false, 'Configure does not display a fallback URL screen');
  assert.equal(first.terminal.includes('cmd/ctrl-click'), false, 'Configure adds no fallback layer');

  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(12000);
  await page.setViewport({ width: 1280, height: 720 });
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.evaluateOnNewDocument(() => {
    const probe = window.__stringProbe = { contexts: [], samples: [], oscillatorStarts: [], messages: [], strokes: [], localCanvasPlucks: 0, browserPlucksSent: 0, socketsOpened: 0 };
    const paths = new WeakMap();
    const contextPrototype = CanvasRenderingContext2D.prototype;
    const beginPath = contextPrototype.beginPath;
    const quadraticCurveTo = contextPrototype.quadraticCurveTo;
    const strokePath = contextPrototype.stroke;
    contextPrototype.beginPath = function (...args) {
      paths.set(this, 0);
      return beginPath.apply(this, args);
    };
    contextPrototype.quadraticCurveTo = function (...args) {
      paths.set(this, (paths.get(this) || 0) + 1);
      return quadraticCurveTo.apply(this, args);
    };
    contextPrototype.stroke = function (...args) {
      const quadratics = paths.get(this) || 0;
      if (this.canvas.id === 'stage' && quadratics >= 700) {
        const style = this.strokeStyle;
        const hex = /^#([0-9a-f]{6})$/i.exec(style);
        const rgb = hex ? [0, 2, 4].map((offset) => parseInt(hex[1].slice(offset, offset + 2), 16))
          : (style.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
        probe.strokes.push({ at: performance.now(), quadratics, rgb, dash: this.getLineDash(), lineWidth: this.lineWidth,
          lineCap: this.lineCap, strokeStyle: style, shadowBlur: this.shadowBlur, shadowOffsetX: this.shadowOffsetX,
          shadowOffsetY: this.shadowOffsetY, shadowColor: this.shadowColor });
        if (probe.strokes.length > 1200) probe.strokes.shift();
      }
      return strokePath.apply(this, args);
    };
    document.addEventListener('pointerdown', (event) => { if (event.target?.id === 'stage') probe.localCanvasPlucks++; }, true);
    const NativeSocket = window.WebSocket;
    window.WebSocket = class extends NativeSocket {
      constructor(...args) {
        super(...args);
        this.addEventListener('open', () => { probe.socketsOpened++; });
        this.addEventListener('message', (event) => {
          try { probe.messages.push({ ...JSON.parse(event.data), at: performance.now() }); } catch {}
        });
      }
      send(data) {
        try { if (JSON.parse(data).type === 'pluck') probe.browserPlucksSent++; } catch {}
        return super.send(data);
      }
    };
    const NativeAudio = window.AudioContext || window.webkitAudioContext;
    class ObservedContext extends NativeAudio {
      constructor(...args) { super(...args); probe.contexts.push(this); }
      createDynamicsCompressor() {
        const compressor = super.createDynamicsCompressor();
        const analyser = this.createAnalyser();
        const silent = this.createGain();
        analyser.fftSize = 2048;
        silent.gain.value = 0;
        // Observe the real compressor output through a silent branch. The
        // application's existing audible connection remains untouched.
        compressor.connect(analyser); analyser.connect(silent); silent.connect(this.destination);
        const data = new Float32Array(analyser.fftSize);
        setInterval(() => {
          analyser.getFloatTimeDomainData(data);
          let energy = 0, peak = 0;
          for (const value of data) { energy += value * value; peak = Math.max(peak, Math.abs(value)); }
          probe.samples.push({ at: performance.now(), peak, rms: Math.sqrt(energy / data.length) });
          if (probe.samples.length > 2000) probe.samples.shift();
        }, 20);
        return compressor;
      }
      createOscillator() {
        const oscillator = super.createOscillator();
        const start = oscillator.start.bind(oscillator);
        oscillator.start = (...args) => { probe.oscillatorStarts.push({ at: performance.now(), frequency: oscillator.frequency.value }); return start(...args); };
        return oscillator;
      }
    }
    window.AudioContext = ObservedContext;
    if (window.webkitAudioContext) window.webkitAudioContext = ObservedContext;
  });
  await page.goto(browserURL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  const frame = await participantFrame(page);
  await frame.waitForFunction(() => window.__stringProbe.socketsOpened > 0 && window.__stringProbe.messages.some((message) => message.type === 'hello'));
  await frame.waitForSelector('#string-help-dialog[open] button[type="submit"][data-close-help]');
  await frame.click('#string-help-dialog button[type="submit"][data-close-help]');
  await frame.waitForFunction(() => !document.querySelector('#string-help-dialog').open && window.__stringProbe.contexts.some((context) => context.state === 'running'));
  assert.equal(await frame.evaluate(() => window.__stringProbe.localCanvasPlucks), 0, 'Play String unlocks sound without a canvas gesture');

  let before = await frame.evaluate(() => window.__stringProbe.messages.length);
  first.child.stdin.write(' ');
  const pluckOne = await nextSSHPluck(frame, before);
  const firstAudio = await audioAfter(frame, pluckOne, 'First native SSH pluck');
  const firstStroke = await stringStroke(frame, pluckOne.who, 'ssh', pluckOne.at, 'First native SSH string');
  const browserWho = await frame.evaluate(() => window.__stringProbe.messages.find((message) => message.type === 'hello').who);
  const browserStroke = await stringStroke(frame, browserWho, 'web', pluckOne.at, 'Browser string remains solid');
  const screenshot = join(visit, 'string-ssh-fine-dashes.png');
  await page.screenshot({ path: screenshot, fullPage: false });
  await until(() => first.terminal.includes('1 sent here'), 'The original SSH visit remains interactive');

  const socketsBeforeBackground = await frame.evaluate(() => window.__stringProbe.socketsOpened);
  const blank = await browser.newPage();
  await blank.goto('about:blank');
  await blank.bringToFront();
  await frame.waitForFunction(() => document.hidden, { polling: 100 });
  before = await frame.evaluate(() => window.__stringProbe.messages.length);
  first.child.stdin.write('\x1b[C');
  await pause(100);
  first.child.stdin.write(' ');
  const movedPluck = await nextSSHPluck(frame, before, pluckOne.who);
  const firstArrowCents = (movedPluck.x - pluckOne.x) * 1200 * Math.log2(1046.5 / 41.2);
  assert.ok(Math.abs(firstArrowCents - 5) < 1e-6, 'First native Right-arrow tunes the next shared pluck by five cents');
  const movedAudio = await audioAfter(frame, movedPluck, 'Background companion native SSH pluck');
  assert.equal(movedAudio.documentHidden, true, 'SSH produces nonzero graph output while the shared lobby tab is genuinely hidden');
  assert.equal(await frame.evaluate(() => window.__stringProbe.socketsOpened), socketsBeforeBackground, 'Unlocked background lobby keeps its existing real socket');
  await page.bringToFront();
  await frame.waitForFunction(() => !document.hidden, { polling: 100 });
  await blank.close();

  const beforeSecond = await frame.evaluate(() => window.__stringProbe.messages.length);
  const second = connectSSH('second');
  await joined(second);
  await frame.waitForFunction((index, firstWho) => window.__stringProbe.messages.slice(index).some((message) => message.type === 'join' && message.source === 'ssh' && message.who !== firstWho), {}, beforeSecond, pluckOne.who);
  const secondWho = await frame.evaluate((index, firstWho) => window.__stringProbe.messages.slice(index).find((message) => message.type === 'join' && message.source === 'ssh' && message.who !== firstWho).who, beforeSecond, pluckOne.who);
  before = await frame.evaluate(() => window.__stringProbe.messages.length);
  second.child.stdin.write(' ');
  const secondPluck = await nextSSHPluck(frame, before, secondWho);
  assert.notEqual(secondPluck.who, pluckOne.who, 'Two native SSH visits have distinct authoritative lobby identities');
  const secondAudio = await audioAfter(frame, secondPluck, 'Second native SSH visitor');
  const secondStroke = await stringStroke(frame, secondPluck.who, 'ssh', secondPluck.at, 'Second native SSH string');
  assert.deepEqual(errors, [], 'The real shared browser frontend has no JavaScript errors');
  assert.deepEqual(openRequests(second), [], 'Second SSH entry does not auto-open a second browser');

  const result = {
    ok: true, target, port, knownHosts, browserURL, emittedLobbyURL: lobby, explicitBrowserRequest: true,
    fallbackLayer: false, localCanvasPlucks: 0, realSharedLobby: true,
    nativePlucks: [pluckOne, movedPluck, secondPluck].map(({ who, source, x, y }) => ({ who, source, x, y })),
    firstArrowCents,
    distinctNativeIdentities: true, backgroundCompanionAudio: true, audio: [firstAudio, movedAudio, secondAudio],
    rendering: { firstSSH: firstStroke, browser: browserStroke, secondSSH: secondStroke, screenshot },
    browserErrors: errors,
    controller: preview ? 'Loopback controller preview with real production SSH and lobby backend' : 'Deployed public String controller',
    boundary: `${preview ? 'Local controller only; live frontend deployment is not verified. ' : ''}Real SSH, shared live WebSocket and nonzero Web Audio graph output; physical speaker/headphone perception is not tested.`,
  };
  await writeFile(join(visit, 'result.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} finally {
  for (const session of connections) {
    if (!session.ended && !session.child.stdin.destroyed) session.child.stdin.write('q');
  }
  await Promise.all(connections.map(async (session) => {
    if (!session.ended) await Promise.race([session.exit, pause(1200)]);
    if (!session.ended) session.child.kill('SIGTERM');
    if (!session.ended) await Promise.race([session.exit, pause(800)]);
    if (!session.ended) session.child.kill('SIGKILL');
  }));
  if (browser) await browser.close();
}
