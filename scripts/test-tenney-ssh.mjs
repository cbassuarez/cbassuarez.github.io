// Requires an existing SSH + HTTP demo server. This exercises real SSH input,
// the actual companion page, WAV decoding, and a running Web Audio graph.
// Defaults are isolated local ports; set TENNEY_SSH_TARGET/PORT for production.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer-core';

const target = process.env.TENNEY_SSH_TARGET || 'visitor@127.0.0.1';
const port = process.env.TENNEY_SSH_PORT || '2238';
const local = target.endsWith('@127.0.0.1');
const args = ['-tt', '-p', port, '-o', 'PreferredAuthentications=keyboard-interactive', '-o', 'KbdInteractiveAuthentication=yes', '-o', 'PubkeyAuthentication=no'];
if (local) args.push('-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=/dev/null');
args.push(target, 'tenney');
const ssh = spawn('ssh', args, { stdio: ['pipe', 'pipe', 'pipe'] });
let terminal = '', diagnostics = '';
ssh.stdout.on('data', (data) => { terminal += data; });
ssh.stderr.on('data', (data) => { diagnostics += data; });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, label) {
  const deadline = Date.now() + 15000;
  while (!check() && Date.now() < deadline) await wait(25);
  assert.ok(check(), `${label}; SSH diagnostics: ${diagnostics}`);
}
let browser;
try {
  await until(() => /https?:\/\/[^\s\x1b]+\/tenney\/#(?:local|[0-9a-f]{14,32})\.[0-9a-f]{64}/.test(terminal), 'SSH supplies a sound link');
  const url = terminal.match(/https?:\/\/[^\s\x1b]+\/tenney\/#(?:local|[0-9a-f]{14,32})\.[0-9a-f]{64}/)[0];
  browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.evaluateOnNewDocument(() => {
    window.__tenneyProbe = { notes: 0, decodedRMS: [], contexts: [], analysers: [] };
    const Native = window.AudioContext || window.webkitAudioContext;
    class ObservedContext extends Native {
      constructor(...args) { super(...args); window.__tenneyProbe.contexts.push(this); }
      async decodeAudioData(...args) {
        const buffer = await super.decodeAudioData(...args);
        const samples = buffer.getChannelData(0);
        let energy = 0;
        for (const value of samples) energy += value * value;
        window.__tenneyProbe.decodedRMS.push(Math.sqrt(energy / samples.length));
        return buffer;
      }
      createBufferSource() {
        const note = super.createBufferSource();
        const analyser = this.createAnalyser();
        const silent = this.createGain();
        silent.gain.value = 0;
        note.connect(analyser); analyser.connect(silent); silent.connect(this.destination);
        window.__tenneyProbe.analysers.push(analyser);
        const start = note.start.bind(note);
        note.start = (...args) => { window.__tenneyProbe.notes++; return start(...args); };
        return note;
      }
    }
    window.AudioContext = ObservedContext;
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.click('#enable');
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('Sound enabled'));
  await until(() => terminal.includes('sound connected'), 'The terminal confirms the sound connection');
  ssh.stdin.write('\x1b[A');
  await page.waitForFunction(() => window.__tenneyProbe.notes >= 1);
  await page.waitForFunction(() => window.__tenneyProbe.analysers.some((analyser) => {
    const samples = new Float32Array(analyser.fftSize); analyser.getFloatTimeDomainData(samples);
    return samples.some((value) => Math.abs(value) > 0.001);
  }));
  await wait(150); ssh.stdin.write('c');
  await page.waitForFunction(() => window.__tenneyProbe.notes >= 2);
  await wait(150); ssh.stdin.write('e');
  await page.waitForFunction(() => window.__tenneyProbe.notes >= 3);
  const audio = await page.evaluate(() => ({
    notes: window.__tenneyProbe.notes,
    decodedRMS: window.__tenneyProbe.decodedRMS,
    contextStates: window.__tenneyProbe.contexts.map((context) => context.state),
    frequency: document.getElementById('status').textContent,
  }));
  assert.equal(audio.contextStates[0], 'running');
  assert.ok(audio.decodedRMS.every((rms) => rms > 0.001 && rms < 0.5));
  assert.deepEqual(errors, []);
  ssh.stdin.write('q');
  await page.waitForFunction(() => document.getElementById('status').textContent.includes('visit has ended'));
  const ended = new URL('/tenney/listen/' + new URL(url).hash.slice(1), url);
  const response = await fetch(ended, { headers: { Origin: ended.origin } });
  assert.equal(response.status, 410, 'Ending SSH invalidates the sound link');
  console.log(JSON.stringify({ ok: true, target, audio, endedStatus: response.status, browserErrors: errors.length }, null, 2));
} finally {
  ssh.kill();
  if (browser) await browser.close();
}
