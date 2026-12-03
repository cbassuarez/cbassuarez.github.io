// Requires an existing SSH + HTTP demo server. This exercises real SSH input,
// explicit sound configuration, the companion page, WAV decoding, and Web Audio.
// Defaults are isolated local ports; set TENNEY_SSH_TARGET/PORT for production.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import puppeteer from 'puppeteer-core';

const target = process.env.TENNEY_SSH_TARGET || 'visitor@127.0.0.1';
const port = process.env.TENNEY_SSH_PORT || '2238';
const local = target.endsWith('@127.0.0.1');
const menuEnter = process.env.TENNEY_TEST_MENU === '1';
const args = ['-tt', '-p', port, '-o', 'PreferredAuthentications=keyboard-interactive', '-o', 'KbdInteractiveAuthentication=yes', '-o', 'PubkeyAuthentication=no'];
if (local) args.push('-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=/dev/null');
args.push(target, menuEnter ? 'portfolio' : 'tenney', '--browser-opener');
const ssh = spawn('ssh', args, { stdio: ['pipe', 'pipe', 'pipe'] });
let terminal = '', diagnostics = '';
ssh.stdout.on('data', (data) => { terminal += data; });
ssh.stderr.on('data', (data) => { diagnostics += data; });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, label) {
  const deadline = Date.now() + 15000;
  while (!check() && Date.now() < deadline) await wait(25);
  assert.ok(check(), `${label}; SSH diagnostics: ${diagnostics}; terminal: ${JSON.stringify(terminal.slice(-3000))}`);
}
let browser;
try {
  const soundLink = /https?:\/\/[^\s\x1b]+\/tenney\/#(?:local|[0-9a-f]{14,32})\.[0-9a-f]{64}/;
  if (menuEnter) {
    await until(() => terminal.includes('\x1b[?1049h'), 'The actual portfolio opens');
    const source = await readFile(new URL('../public/.well-known/portfolio.gmi', import.meta.url), 'utf8');
    const headings = [...source.matchAll(/^## (.+)$/gm)].map((match) => match[1]);
    const number = headings.findIndex((heading) => heading.startsWith('Tenney')) + 1;
    assert.ok(number >= 1 && number <= 9);
    const beforeProject = terminal.length;
    ssh.stdin.write(String(number));
    await until(() => terminal.slice(beforeProject).includes('Tenney'), 'The Tenney object opens its existing menu');
    const beforeSelection = terminal.length;
    ssh.stdin.write('\x1b[B');
    await until(() => terminal.slice(beforeSelection).includes('configure'), 'Configure is selected on that same menu');
  } else {
    await until(() => terminal.includes('s configure sound'), 'Tenney opens with an explicit sound configuration action');
  }
  assert.equal(soundLink.test(terminal), false, 'Opening Tenney must not issue a sound link before configuration');
  assert.equal(diagnostics.includes('CBASSUAREZ_OPEN_URL\t'), false, 'Connecting must not request a browser launch');
  // Deliberately use rapid Down+Enter: selecting Configure must not be swallowed
  // by the TUI's protection against accidental double-Enter on page entry.
  ssh.stdin.write(menuEnter ? '\r' : 's');
  await until(() => diagnostics.includes('CBASSUAREZ_OPEN_URL\t') && soundLink.test(diagnostics), 'Configure sends the direct browser request on separate SSH stderr');
  assert.equal(soundLink.test(terminal), false, 'Direct Configure must not show a link screen');
  assert.equal(terminal.includes('cmd/ctrl-click'), false, 'No fallback layer is displayed');
  const url = diagnostics.match(soundLink)[0];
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
  if (menuEnter) ssh.stdin.write('\x1b[A\r'); // Same menu: back to its first Play action.
  await until(() => terminal.includes('sound connected'), 'The instrument connects without entering or leaving a configuration layer');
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
  console.log(JSON.stringify({ ok: true, target, explicitConfiguration: true, menuEnter, directBrowserRequest: true, audio, endedStatus: response.status, browserErrors: errors.length }, null, 2));
} finally {
  ssh.kill();
  if (browser) await browser.close();
}
