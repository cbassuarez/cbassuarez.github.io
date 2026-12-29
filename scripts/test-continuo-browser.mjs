// Drives /labs/continuonet in Chrome with the real player and samples. Needs network for Pyodide.
//   node scripts/test-continuo-browser.mjs [evidence directory]
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import puppeteer from 'puppeteer-core';

const root = new URL('../public/', import.meta.url).pathname, evidence = process.argv[2];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.py': 'text/plain', '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.zip': 'application/zip', '.webp': 'image/webp' };
const server = createServer(async (req, res) => {
  try {
    const path = join(root, normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/labs/continuonet/index.html`;
// A browser for each check: Chrome stalls the tabs behind the front one.
// Each is closed when its check is over: a page with its players takes half a gigabyte.
const profiles = [], checking = new AsyncLocalStorage(), running = new Set();
// Stopping the run stops them too.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { for (const b of running) b.process()?.kill('SIGKILL'); process.exit(1); });
const launch = async () => {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true, args: ['--mute-audio'],
  });
  checking.getStore().push(browser);
  running.add(browser);
  return browser;
};
if (evidence) await mkdir(evidence, { recursive: true });
const shot = (page, name) => evidence && page.screenshot({ path: join(evidence, name) });
const errors = [];
// A short bass to work on. The page itself opens on an empty staff, which is visit('').
const BASS = '#k=Am&m=3/4&n=0&s=71102&f=A2:53*3&b=' + encodeURIComponent('A2*3 | C3*1.5 B2:6*1.5 | F3*3 | D3*1.5 F3:6*1.5 | E3:54-5#3*3');
async function visit(hash = BASS, width = 1280) {
  const page = await (await launch()).newPage();
  await page.setViewport({ width, height: 780, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url + hash);
  await open(page);
  return page;
}
// Nothing on the page answers until the player can play. It then takes its color, which is over in a moment.
const open = async (page) => {
  await page.waitForFunction(() => !document.documentElement.classList.contains('loading'), { timeout: 40000 });
  await new Promise((r) => setTimeout(r, 400));
};
// Writing needs no real player, so from the next visit on this page has one that only answers.
const standIn = (page) => page.evaluateOnNewDocument(() => {
  window.Worker = class {
    constructor() { setTimeout(() => this.onmessage({ data: { ready: true } })); }
    postMessage({ id, kind }) { setTimeout(() => this.onmessage({ data: { id, result: kind === 'read' ? [true] : { error: 'a stand-in' } } })); }
    terminate() {}
  };
});
const params = (page) => page.evaluate(() => Object.fromEntries(new URLSearchParams(location.hash.slice(1))));

// The two sealed performances and their hashes, from continuo player/check_chains.py at b91624a.
const SHA = 'af0beadf27bb3bf7eb8b89adaca26abc26724001dd2d5911e3820e57b288e8d0';
const ORGAN_SHA = '5e2a946c4a6b5ea70a45b962cb7fc875d5b7f347aebb4409ee975f4651166dbe';
const ORGAN = { key: 'Em', meter: 3, instrument: 'organ', text: 'E3:53*3 | D3:6*3 | C3:53*3 | B2:54-5#3*3', passes: 5, finish: 'E3:53*3', bpm: 78, seed: 71141 };
const CONFIG = { key: 'Am', meter: 3, text: 'A2*3 | C3*1.5 B2:6*1.5 | F3*3 | D3*1.5 F3:6*1.5 | E3:54-5#3*3', passes: 6, finish: 'A2:53*3', bpm: 95, seed: 71102 };

// instrument/meantone415.scl, in cents above C.
const SCALE = [0, 76.0489992635, 193.1568569324, 310.2647146014, 386.3137138648, 503.4215715338, 579.4705707973, 696.5784284662, 772.6274277297, 889.7352853986, 1006.8431430676, 1082.8921423310];
const TARGET = Object.fromEntries(Array.from({ length: 50 }, (_, i) => 35 + i).map((m) => [m, 415 * 2 ** ((SCALE[m % 12] - SCALE[9]) / 1200 + Math.floor(m / 12) - 5)]));

const checks = {
  async 'every key is within 3 cents of the scale'() {
    const page = await visit(), found = [];
    for (const instrument of ['harpsichord', 'organ']) {
    const [key, cents] = await page.evaluate(async (target, instrument) => {
      const { Keyboard } = await import('./audio.js');
      const keys = Object.keys(target).map(Number), rate = 44100, every = 1.4;
      const c = new OfflineAudioContext(2, rate * every * keys.length, rate), h = new Keyboard(c, instrument);
      await h.load(keys);
      h.out.disconnect();
      keys.forEach((m, i) => h.note(m, i * every, i * every + 1.3, 0, c.destination));
      const all = (await c.startRendering()).getChannelData(0);
      let worst = [0, 0];
      keys.forEach((m, i) => {
        const x = all.subarray(Math.round((i * every + 0.12) * rate), Math.round((i * every + 1.25) * rate));
        const power = (off) => {
          const k = 2 * Math.cos(2 * Math.PI * target[m] * 2 ** (off / 1200) / rate);
          let a = 0, b = 0;
          for (let j = 0; j < x.length; j += 1) { const v = x[j] * (0.5 - 0.5 * Math.cos(2 * Math.PI * j / x.length)) + k * a - b; b = a; a = v; }
          return a * a + b * b - k * a * b;
        };
        let at = 0;
        for (const step of [4, 0.5]) {
          const from = at; let best = -1;
          for (let j = -8; j <= 8; j += 1) { const p = power(from + j * step); if (p > best) { best = p; at = from + j * step; } }
        }
        if (Math.abs(at) > Math.abs(worst[1])) worst = [m, at];
      });
      return worst;
    }, TARGET, instrument);
    assert.ok(Math.abs(cents) < 3, `${instrument} key ${key} is ${cents} cents off`);
    found.push(`${instrument} worst is key ${key} at ${cents} cents`);
    }
    return found.join(', ');
  },
  async 'a whole performance stays below full scale'() {
    const levels = await Promise.all([BASS, `${BASS}&i=organ`].map(async (hash) => {
    const page = await visit(hash);
    const peak = await page.evaluate(async () => {
      const [{ Keyboard }, s] = await Promise.all([import('./audio.js'), import(document.querySelector('script[src*="script.js"]').src)]);
      const r = await s.ask({ kind: 'realize', config: s.configuration() });
      const c = new OfflineAudioContext(2, 44100 * Math.ceil(r.length + 2), 44100), h = new Keyboard(c, s.piece.instrument);
      await h.load(new Set(r.notes.map((n) => n[0])));
      for (const [m, a, b, o] of r.notes) h.note(m, a, b, o);
      const y = await c.startRendering();
      let top = 0;
      for (const ch of [0, 1]) for (const v of y.getChannelData(ch)) top = Math.max(top, Math.abs(v));
      return 20 * Math.log10(top);
    });
    assert.ok(peak < -1 && peak > -14, `${hash} peak ${peak.toFixed(1)} dBFS`);
    return `${hash === BASS ? 'harpsichord' : 'organ'} peak ${peak.toFixed(1)} dBFS`;
    }));
    return levels.join(', ');
  },
  async 'organ loops and releases have no clicks'() {
    const page = await visit();
    const [joint, whole] = await page.evaluate(async () => {
      const { Keyboard } = await import('./audio.js');
      const rate = 44100, keys = [36, 43, 48, 57, 64, 72, 79], span = 12;
      const c = new OfflineAudioContext(2, rate * span * keys.length, rate), h = new Keyboard(c, 'organ');
      await h.load(keys);
      // Nine seconds crosses each loop at least once; the release follows at nine.
      keys.forEach((m, i) => h.note(m, i * span, i * span + 9, 0));
      const x = (await c.startRendering()).getChannelData(0);
      // A click is a jump in the second difference far beyond the pipe's own.
      const jump = (from, to) => { let top = 0; for (let i = Math.round(from * rate) + 2; i < to * rate; i += 1) top = Math.max(top, Math.abs(x[i] - 2 * x[i - 1] + x[i - 2])); return top; };
      let joint = 0, whole = 0;
      keys.forEach((m, i) => { const t = i * span; const own = jump(t + 1, t + 1.6); joint = Math.max(joint, jump(t + 2, t + 9.8) / own); whole = Math.max(whole, own); });
      return [joint, whole];
    });
    assert.ok(whole > 0 && joint < 2, `sharpest corner is ${joint.toFixed(2)} times the steady tone`);
    return `sharpest corner is ${joint.toFixed(2)} times the steady tone`;
  },
  async 'keyboard entry gives the sealed music string'() {
    const page = await visit();
    await page.click('g[data-note="5"]');
    assert.equal(await page.$eval('[data-selected]', (r) => r.dataset.selected), '5', 'a click inside the music selects');
    assert.equal(await page.$$eval('g[data-note]', (g) => g.length), 8, 'and adds nothing');
    assert.equal(await page.$eval('#after', (l) => l.offsetWidth), 0, 'only the last note can wait for the end');
    const shown = () => page.$$eval('#figures .choices label', (all) => { const seen = all.filter((l) => l.offsetWidth); return [seen.length, new Set(seen.map((l) => Math.round(l.getBoundingClientRect().bottom))).size]; });
    assert.deepEqual(await shown(), [12, 1], 'a page of figures is one row of twelve');
    for (const id of ['signed', 'moving', 'held']) {
      await page.click(`#tabs [aria-controls="${id}"]`);
      assert.deepEqual([await shown(), await page.$eval(`#${id}`, (p) => p.hidden)], [[12, 1], false], id);
    }
    await page.click('g[data-note="0"]'); await page.click('#figure'); await page.keyboard.type('6/#');
    await page.$eval('#figure', (f) => f.select()); await page.keyboard.type('4-3');
    assert.equal(await page.$eval('#moving', (p) => p.hidden || !p.querySelector(':checked')), false, 'typing a figure opens its page');
    await page.click('#undo');
    const opened = () => page.$$eval('#figures, #lengths', (all) => all.map((e) => !e.hidden));
    assert.deepEqual(await opened(), [true, false], 'one set of choices at a time');
    await page.click('#lengthDrawer .pull');
    assert.deepEqual(await opened(), [false, true]);
    assert.equal(await page.$$eval('#lengths label', (all) => new Set(all.map((l) => Math.round(l.getBoundingClientRect().top))).size), 1, 'the lengths are one row');
    await page.click('#figure');
    assert.deepEqual(await opened(), [true, false], 'typing a figure opens the figures');
    await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 2 });
    const low = await page.$eval('#note', (s) => s.getBoundingClientRect().bottom);
    assert.ok(low <= 800, `the note's controls end at ${low}`);
    await shot(page, 'start.png');
    await page.click('#clear');
    const type = (text) => page.keyboard.type(text);
    const octave = async (key) => { await page.keyboard.down('Shift'); await page.keyboard.press(key); await page.keyboard.up('Shift'); };
    await type('a]]]c[[b6 f'); await octave('ArrowUp');
    await type(']]d[[f6 e]]54-5#3 a'); await octave('ArrowDown');
    await type('53 ');
    await page.click('#lengthDrawer .pull');
    await page.click('#finish');
    const got = await params(page);
    assert.equal(got.b, CONFIG.text);
    assert.equal(got.f, CONFIG.finish);
    await shot(page, 'staff.png');
    return `${got.b} then ${got.f}`;
  },
  async 'browser MIDI matches both sealed hashes'() {
    const page = await visit();
    const got = await page.evaluate(async (configs) => {
      const { ask } = await import(document.querySelector('script[src*="script.js"]').src);
      return Promise.all(configs.map((config) => ask({ kind: 'realize', config })));
    }, [CONFIG, ORGAN]);
    assert.deepEqual(got.map((r) => r.sha256 ?? r.error), [SHA, ORGAN_SHA]);
    return 'harpsichord and organ';
  },
  async 'ornaments and their amount reach the player'() {
    const page = await visit();
    const plucks = async () => page.evaluate(async () => {
      const s = await import(document.querySelector('script[src*="script.js"]').src);
      const r = await s.ask({ kind: 'realize', config: s.configuration() });
      return r.plucks ?? r.error;
    });
    await page.evaluate(() => document.getElementById('manner').showPopover());
    await page.select('#region', 'french'); await page.type('#bpm', '95'); await page.keyboard.press('Tab');
    await page.select('#florid', '1');
    const florid = await plucks();
    await page.select('#florid', '0.25');
    const sparse = await plucks();
    await page.select('#florid', '0');
    const plain = await plucks();
    assert.ok(plain < sparse && sparse < florid, `${plain}, ${sparse}, ${florid}`);
    return `right-hand notes: ${plain} without, ${sparse} sparse, ${florid} florid`;
  },
  async 'guesses, overrides and the address agree'() {
    const page = await visit();
    await page.evaluate(() => document.getElementById('manner').showPopover());
    const label = (id) => page.$eval(id, (e) => e.selectedOptions[0].textContent);
    const guessed = await label('#genre');
    assert.match(guessed, /^an? .+ \(automatic\)$/);
    await page.select('#genre', 'toccata'); await page.select('#region', 'italian');
    await page.select('#closing', 'open'); await page.select('#timing', 'inegal'); await page.select('#instrument', 'organ');
    const config = () => page.evaluate(async () => (await import(document.querySelector('script[src*="script.js"]').src)).configuration());
    const before = await config();
    assert.deepEqual([before.school, before.closing, before.timing, before.instrument], ['diruta', 'open', 'inegal', 'organ']);
    assert.ok(before.bpm <= 64, `toccata at ${before.bpm}`);
    await shot(page, 'advanced.png');
    await page.reload();
    assert.deepEqual(await config(), before);
    await page.evaluate(() => document.getElementById('manner').showPopover());
    await page.click('#auto');
    assert.equal(await label('#genre'), guessed);
    return `${guessed}, then toccata at ${before.bpm}`;
  },
  async 'a changed length keeps later notes in place'() {
    const page = await visit('#k=C&m=4/4&n=1&b=' + encodeURIComponent('C3*1 D3*1 E3*2 | F3*4'));
    await page.click('#lengthDrawer .pull');
    const b = async () => (await params(page)).b;
    const length = (d) => page.click(`#lengths label:has([value="${d}"])`);
    await length('0.5'); assert.equal(await b(), 'C3*0.5 r*0.5 D3*1 E3*2 | F3*4', 'shorter leaves a rest');
    await length('1'); assert.equal(await b(), 'C3*1 D3*1 E3*2 | F3*4', 'longer uses the rest up');
    await length('2'); assert.equal(await b(), 'C3*2 r*3 D3*1 E3*2 | F3*4', 'longer than its room adds a bar');
    await shot(page, 'rests.png');
    // A rest turns back into a note, and the last note has nothing to keep in place.
    await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press('ArrowRight'); await page.keyboard.type('g');
    assert.equal(await b(), 'C3*2 G2*3 D3*1 E3*2 | F3*4');
    await page.keyboard.press('End'); await length('2');
    assert.equal(await b(), 'C3*2 G2*3 D3*1 E3*2 | F3*2');
    // The player is silent for as long as the rest lasts.
    const [sounding, rest] = await page.evaluate(async () => {
      const s = await import(document.querySelector('script[src*="script.js"]').src);
      const r = await s.ask({ kind: 'realize', config: { text: 'C3*2 C3*2 | F3*4', silent: [1], key: 'C', meter: 4, passes: 1, seed: 3, bpm: 80, instrument: 'harpsichord' } });
      const [, from, to] = r.bass;
      return [r.notes.filter((n) => n[1] < to - 0.02 && n[2] > from + 0.02).length, to - from];
    });
    assert.equal(sounding, 0); assert.ok(rest > 1);
    return `${rest.toFixed(1)} s of rest, nothing sounding`;
  },
  async 'every preset loads and is readable'() {
    const page = await visit();
    const [count, wrong] = await page.evaluate(async () => {
      const [s, { PRESETS }] = await Promise.all([import(document.querySelector('script[src*="script.js"]').src), import('./presets.js')]);
      const all = Object.values(PRESETS).flat(), wrong = [], select = document.getElementById('preset');
      for (const p of all) {
        select.value = p.name; select.dispatchEvent(new Event('change'));
        const got = new URLSearchParams(location.hash.slice(1)), c = s.configuration();
        const flags = await s.ask({ kind: 'read', text: c.text, key: c.key });
        if (got.get('b') !== p.b || (got.get('f') ?? '') !== (p.f ?? '') || !flags.every(Boolean)) wrong.push(p.name);
      }
      return [all.length, wrong];
    });
    assert.deepEqual(wrong, []);
    await page.select('#preset', 'Lully, Passacaille from Armide');
    await shot(page, 'preset.png');
    return `${count} presets`;
  },
  async 'Phaéton loops from the closing downbeat through both pickup notes'() {
    const page = await visit(BASS.replace('n=0', 'n=1'));
    const name = 'Lully, Chaconne from Phaéton (excerpt)';
    await page.select('#preset', name);
    const score = await params(page);
    assert.equal(score.n, '0', 'the ground should repeat until stopped');
    assert.equal(score.f, undefined, 'the closing G belongs to every round');
    assert.equal(score.p, undefined, 'an editable score has no recorded take');
    await page.reload();
    await open(page);
    assert.equal(await page.$eval('#preset', (e) => e.value), name);
    assert.equal(await page.$eval('#old', (e) => e.value), '1');
    assert.equal(await page.$eval('#passes', (e) => e.value), '0');
    await page.click('#play');
    for (const i of [16, 0, 1, 2]) {
      await page.waitForSelector(`#staff [data-sounding="${i}"]`, { timeout: i === 16 ? 45000 : 4000 });
    }
    assert.match(await page.$eval('#status', (e) => e.value), /^Round 2\./);
    await page.click('#stop');
    return 'the downbeat, both pickup notes and the next D played across the repeat';
  },
  async 'the page is one screen at every size'() {
    // With a high note, a low one, a rest and a note that can be saved for the end.
    const page = await visit('#k=C&m=4/4&n=0&b=' + encodeURIComponent('E4*2 r*2 | B1:#742*2 C3:94-83*2'));
    for (const [width, height] of [[360, 640], [390, 780], [770, 1000], [820, 1106], [1024, 690], [1200, 700], [1280, 665], [1554, 931], [2560, 1300]]) {
      await page.setViewport({ width, height });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 60))));
      const got = await page.evaluate(() => {
        const need = '#preset, #instrument, #play, #key, #passes, #clear, #alters label, #more, #delete, .pull, #figure, footer button, footer a', d = document.documentElement;
        const tops = ['Home', 'ArrowRight', 'ArrowRight', 'End'].map((key) => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); return document.getElementById('note').getBoundingClientRect().top; });
        return {
          page: [d.scrollWidth, d.scrollHeight], moved: Math.max(...tops) - Math.min(...tops), span: document.getElementById('top').offsetWidth / innerWidth,
          out: [...document.querySelectorAll(need)].filter((e) => e.offsetWidth).filter((e) => { const r = e.getBoundingClientRect(); return r.top < 0 || r.left < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5; }).map((e) => e.id || e.textContent),
        };
      });
      assert.deepEqual([got.page, got.out, got.moved], [[width, height], [], 0], `${width} by ${height}`);
      assert.ok(got.span > 0.85, `${width} by ${height} uses ${got.span} of the width`);
    }
    // Zoomed in to 400%, it becomes an ordinary page that scrolls one way.
    await page.setViewport({ width: 320, height: 256 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 320 && document.documentElement.scrollHeight > 600));
    return '9 sizes';
  },
  async 'nothing outside the music moves when a choice is made'() {
    const page = await visit(), wrong = [];
    await standIn(page);
    for (const [width, height] of [[1554, 931], [1280, 780], [1200, 760], [1024, 690], [820, 1106], [390, 780]]) {
      await page.setViewport({ width, height });
      await page.goto('about:blank');
      await page.goto(url + BASS);
      await open(page);
      await page.waitForSelector('[data-selected]');
      wrong.push(...await page.evaluate(async (width) => {
        const $ = (id) => document.getElementById(id), rest = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
        const where = () => new Map([...document.querySelectorAll('h1, header select, #transport button, #transport select, #status, #scroll, #name, #head label:not(#after), #head button, .pull, #figure, #chord, #length, #tabs button, #choices .choices label, #choices .choices svg, footer button, footer a')]
          .map((e) => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width)
          .map(([e, r]) => [e.closest('label')?.title + e.tagName + (e.id || e.textContent.trim().slice(0, 12)).replace(/^[A-G][♭♯]?$/, ''), [r.left, r.top, ...(e.id === 'scroll' ? [r.width, r.height] : []), ...(e.closest('.choices') && e.viewBox ? [e.viewBox.baseVal.y, e.viewBox.baseVal.height] : [])]])
          .concat([['the size of the score', [$('staff').getBoundingClientRect().height / $('staff').viewBox.baseVal.height]]]));
        const click = (q) => () => document.querySelector(q).click(), key = (key) => () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        const set = (id, v) => () => { $(id).value = v; if ($(id).value !== v) throw new Error(`${id} has no ${v}`); $(id).dispatchEvent(new Event('change', { bubbles: true })); };
        const acts = [click('[aria-controls=signed]'), click('[aria-controls=moving]'), click('#lengthDrawer .pull'), click('#held label:nth-child(2) input'), click('#signed label:nth-child(11) input'), click('#moving label input'), click('#alters label:nth-child(1) input'), click('#alters label:nth-child(3) input'),
          click('#lengths label:nth-child(2) input'), click('#lengths label:nth-child(6) input'), key('ArrowRight'), key('End'), click('#finish'), click('#more'), click('#delete'), key('ArrowUp'),
          set('key', 'Bb'), set('meter', '12/8'), set('instrument', 'organ'), set('passes', '1'), set('preset', 'Bourrée'), click('#undo'), click('#clear')];
        const found = [];
        for (const act of acts) {
          const before = where();
          act();
          await rest();
          const after = where();
          // A ready-made bass is set to fill the page; no other choice may change its size.
          if ($('preset').value === 'Bourrée' && act === acts.at(-3)) before.delete('the size of the score');
          for (const [k, was] of before) if (after.has(k) && was.some((v, i) => Math.abs(v - after.get(k)[i]) >= 1)) found.push(`${width}: ${k} after ${act}`);
        }
        return found;
      }, width));
    }
    assert.deepEqual(wrong, []);
    return '23 choices at 6 sizes';
  },
  async 'the creatures move at their joints and keep clear of everything else'() {
    // [size, piece]: the longest source lines, the lowest figures and the most notes.
    const cases = [[1554, 927, 'Bach, Toccata in D minor'], [1440, 900, 'Durezze e ligature'], [1280, 665, 'Bach, Passacaglia in C minor'], [1024, 690, 'Allemanda'], [820, 1106, 'Lully, Passacaille from Armide'], [390, 780, 'Sarabanda']];
    const found = await Promise.all(cases.map(async ([width, height, name]) => {
      const page = await visit(BASS, width);
      await page.setViewport({ width, height });
      await page.waitForSelector('[data-selected]');
      await page.select('#preset', name);
      await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
      const broken = await page.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).length);
      // Every hover rule again, for a class, so that all of them can move at once.
      await page.evaluate(() => {
        const [sheet] = document.styleSheets;
        for (let i = sheet.cssRules.length - 1; i >= 0; i -= 1) { const rule = sheet.cssRules[i].cssText; if (rule.includes(':hover')) sheet.insertRule(rule.replaceAll(':hover', '.go'), i + 1); }
        document.getElementById('play').dataset.on = 'true';
        for (const e of document.querySelectorAll('[data-art]')) { e.classList.add('go'); e.disabled = false; }
        document.head.append(Object.assign(document.createElement('style'), { id: 'only' }));
      });
      const moving = await page.evaluate(() => new Set([...document.querySelectorAll('.art')].filter((a) => a.offsetWidth).flatMap((a) => a.getAnimations({ subtree: true })).map((a) => a.animationName)).size);
      let worst = 0, least = Infinity, where;
      for (let step = 0; step <= 6; step += 1) {
        await page.evaluate((at) => {
          for (const a of [...document.querySelectorAll('.art')].flatMap((e) => e.getAnimations({ subtree: true }))) { const t = a.effect.getComputedTiming(); a.pause(); a.currentTime = at * (Number.isFinite(t.activeDuration) ? t.activeDuration * 0.999 : t.duration * 2); }
        }, step / 6);
        const only = async (css) => { await page.evaluate((c) => { document.getElementById('only').textContent = c; }, css); return page.screenshot({ encoding: 'base64' }); };
        // The flail may rise over the rule above it, as a line ending does.
        const rest = await only('.art, .art * { visibility: hidden !important; } #head { border-color: transparent; }'), art = await only('body * { visibility: hidden !important; } .art, .art * { visibility: visible !important; } .art::after { display: none; }');
        const [both, ink, place] = await page.evaluate(async (all) => {
          const [a, b] = await Promise.all(all.map(async (data) => {
            const image = Object.assign(new Image(), { src: `data:image/png;base64,${data}` });
            await image.decode();
            const x = new OffscreenCanvas(image.width, image.height).getContext('2d');
            x.drawImage(image, 0, 0);
            return x.getImageData(0, 0, image.width, image.height).data;
          }));
          let both = 0, ink = 0, where;
          const dark = (d, i) => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11 < 200;
          for (let i = 0; i < a.length; i += 4) if (dark(b, i)) { ink += 1; if (dark(a, i)) { both += 1; where ??= i / 4; } }
          return [both, ink, where];
        }, [rest, art]);
        if (evidence && both > worst) await page.evaluate(() => { document.getElementById('only').textContent = ''; }).then(() => shot(page, `creatures-${width}.png`));
        if (both > worst) where = `${place % width}, ${Math.floor(place / width)}`;
        worst = Math.max(worst, both); least = Math.min(least, ink);
      }
      return { width, broken, moving, worst, where, seen: least > 500 };
    }));
    assert.deepEqual(found.map(({ broken, worst, seen }) => [broken, worst, seen]), cases.map(() => [0, 0, true]), JSON.stringify(found));
    assert.equal(found[0].moving, 9, 'all of them move');
    const page = await visit();
    const [play, pause] = await page.evaluate(async () => {
      const at = () => [...document.querySelectorAll('#play .art, #setting')].map((e) => e.getBoundingClientRect().left), word = document.querySelector('#play .w > span'), before = at();
      word.textContent = 'Pause';
      return [before, at()];
    });
    assert.deepEqual(play, pause, 'Pause is no wider than Play');
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    assert.equal(await page.evaluate(() => { document.getElementById('play').dataset.on = 'true'; return [...document.querySelectorAll('.art')].flatMap((a) => a.getAnimations({ subtree: true })).length; }), 0);
    return `${found.length} sizes, 7 moments each`;
  },
  async 'notes travel to their new places, unless motion is turned down'() {
    const page = await visit(), seen = [];
    for (const value of ['no-preference', 'reduce']) {
      await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value }]);
      seen.push(await page.evaluate(async () => {
        const moving = () => document.getElementById('staff').getAnimations({ subtree: true }).length, all = [];
        for (const q of ['g', '#lengths label:nth-child(3) input', '#more', '#delete']) {
          if (q === 'g') document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); else document.querySelector(q).click();
          all.push(moving() > 0);
          await new Promise((r) => setTimeout(r, 300));
          if (moving()) all.push('still moving');
        }
        return all;
      }));
    }
    assert.deepEqual(seen, [[true, true, true, true], [false, false, false, false]]);
  },
  async 'a figure is written on in pen strokes, and only what is new'() {
    const page = await visit('#k=C&m=4/4&n=1&b=' + encodeURIComponent('C3*2 G3:6*2 | C3*4'));
    // The strokes have to uncover the whole of every numeral and sign.
    const covered = await page.evaluate(async () => {
      const [pens, traced, modern] = (await Promise.all(['./pens.js', './numerals.js', './glyphs.js'].map((f) => import(f)))).map((m) => m.default);
      const c = new OffscreenCanvas(560, 560), x = c.getContext('2d', { willReadFrequently: true }), ink = () => x.getImageData(0, 0, 560, 560).data.reduce((sum, v, i) => sum + (i % 4 === 3 ? v : 0), 0);
      return Object.entries(pens).map(([name, { w, d }]) => {
        x.reset(); x.setTransform(280, 0, 0, 280, 70, 400); x.fill(new Path2D((traced[name] ?? modern[name]).d));
        const all = ink();
        Object.assign(x, { globalCompositeOperation: 'destination-out', lineWidth: w, lineCap: 'round', lineJoin: 'round' });
        for (const stroke of d) x.stroke(new Path2D(stroke));
        return [name, 1 - ink() / all];
      });
    });
    assert.deepEqual(covered.filter(([, share]) => share < 0.995), []);
    const write = (fig) => page.evaluate((fig) => {
      const field = document.getElementById('figure');
      field.focus(); field.value = fig; field.dispatchEvent(new Event('input', { bubbles: true }));
      return [...document.querySelectorAll('#staff [mask]')].map((e) => e.dataset.pen);
    }, fig);
    const done = () => page.waitForFunction(() => !document.querySelector('#staff mask, #staff [mask]'), { timeout: 3000 });
    assert.deepEqual(await write('6/4'), ['6', '4']);
    await done();
    assert.deepEqual(await write('6/4/2'), ['2'], 'what was there is not written again');
    await done();
    assert.deepEqual(await write(''), []);
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    assert.deepEqual(await write('7'), [], 'no motion where it is not wanted');
    return `${covered.length} signs, least covered ${(100 * Math.min(...covered.map(([, share]) => share))).toFixed(2)}%`;
  },
  async 'every bass is set in lines that fit the page'() {
    const page = await visit();
    let most = 0;
    for (const [width, height] of [[360, 640], [390, 780], [820, 1106], [1024, 690], [1280, 665], [1554, 931], [2560, 1300]]) {
      await page.setViewport({ width, height });
      const [wrong, lines] = await page.evaluate(async () => {
        const { PRESETS } = await import('./presets.js'), { piece } = await import(document.querySelector('script[src*="script.js"]').src), scroll = document.getElementById('scroll'), staff = document.getElementById('staff'), wrong = [];
        await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 60)));
        let most = 0;
        for (const old of ['1', '0']) for (const { name, b, f } of Object.values(PRESETS).flat()) {
          for (const [id, value] of [['old', old], ['preset', name]]) { const e = document.getElementById(id); e.value = value; e.dispatchEvent(new Event('change', { bubbles: true })); }
          const page = staff.getBoundingClientRect(), rows = [...staff.querySelectorAll('[data-line]')], heads = rows.flatMap((row) => [...row.querySelectorAll('[data-note]')].map((g) => [Number(g.dataset.note), g.getBoundingClientRect(), row]));
          const count = [b, f].filter(Boolean).join(' ').split(' ').filter((w) => w.includes('*')).length;
          if (heads.map(([i]) => i).join() !== Array.from({ length: count }, (_, i) => i).join()) wrong.push(`${name}: notes ${heads.map(([i]) => i)}`);
          if (scroll.clientHeight > 300 && scroll.clientWidth > 1000 && staff.querySelectorAll('[data-line], [data-spare]').length * 0.9 > Math.max(rows.length, 2)) wrong.push(`${name}: leaves the page empty`);
          if (scroll.scrollWidth > scroll.clientWidth) wrong.push(`${name}: scrolls sideways`);
          if (heads.some(([, r]) => r.left < page.left - 1 || r.right > page.right + 1)) wrong.push(`${name}: crosses the margin`);
          if (heads.some(([, r], i) => heads[i + 1]?.[2] === heads[i][2] && heads[i + 1][1].left <= r.left)) wrong.push(`${name}: notes out of order`);
          most = Math.max(most, rows.length);
        }
        return [wrong, most];
      });
      assert.deepEqual(wrong, [], `${width} by ${height}`);
      most = Math.max(most, lines);
    }
    return `34 basses at 7 sizes in both notations, ${most} lines at most`;
  },
  async 'the realization on the page is the one that sounded'() {
    // In G minor, with raised and lowered figures, a rest and a bass that rises into the upper staff.
    const page = await visit('#k=Gm&m=3/4&n=1&q=120&b=' + encodeURIComponent('G3*2 F#3:65*1 | G3*1 C3:6b5*1 r*1 | D3:4-#*3 | Eb4:6*1 D4:#*2 | G2:n*3'));
    await page.evaluate(async () => {
      const { Keyboard } = await import('./audio.js'), play = Keyboard.prototype.note;
      window.heard = [];
      Keyboard.prototype.note = function note(m, on, ...rest) { window.heard.push([m, on]); return play.call(this, m, on, ...rest); };
    });
    await page.click('#play');
    await page.waitForSelector('[data-sounding]', { timeout: 55000 });
    await page.waitForFunction(() => document.getElementById('during').hidden, { timeout: 30000 });
    const { heard, drawn, bass } = await page.evaluate(async () => {
      const s = await import(document.querySelector('script[src*="script.js"]').src), { midiOf, signature } = await import('./music.js');
      return { heard: window.heard.map(([m]) => m), bass: s.piece.notes.filter((n) => !n.rest).map((n) => midiOf(n, signature(s.piece.key))),
        drawn: [...document.querySelectorAll('#keys-struck [data-key]')].map((g) => [Number(g.dataset.key), Number(g.dataset.step)]) };
    });
    const count = (all) => all.reduce((map, m) => map.set(m, (map.get(m) ?? 0) + 1), new Map()), rest = count(heard);
    for (const m of bass) rest.set(m, rest.get(m) - 1);
    const sorted = (map) => [...map].filter(([, n]) => n).sort((a, b) => a[0] - b[0]);
    assert.deepEqual(sorted(count(drawn.map(([m]) => m))), sorted(rest), 'every key but the bass, once each');
    for (const [m, step] of drawn) assert.ok(Math.abs(m - ([0, 2, 4, 5, 7, 9, 11][step % 7] + 12 * (Math.floor(step / 7) + 1))) <= 1, `key ${m} written on step ${step}`);
    await shot(page, 'realization.png');
    return `${drawn.length} keys`;
  },
  async 'endless play joins its stretches and ends when asked'() {
    const page = await visit('#k=C&m=2/4&n=0&q=100&f=C3*2&b=' + encodeURIComponent('C3*1 A2*1 | F2*1 G2*1'));
    await page.evaluate(async () => {
      const { Keyboard } = await import('./audio.js'), play = Keyboard.prototype.note;
      window.heard = [];
      Keyboard.prototype.note = function note(m, on, off, ...rest) { window.heard.push([m, on, off]); return play.call(this, m, on, off, ...rest); };
    });
    await page.click('#play');
    await page.waitForFunction(() => /^Round [7-9]\./.test(document.getElementById('status').value), { timeout: 60000 });
    await page.click('#last');
    await page.waitForFunction(() => /the last\.$/.test(document.getElementById('status').value), { timeout: 12000 });
    await page.waitForFunction(() => document.getElementById('stop').disabled, { timeout: 12000 });
    const { gap, late, tonic } = await page.evaluate(() => {
      const bass = window.heard.filter(([m]) => m < 50).map(([, on]) => on).sort((a, b) => a - b), all = [...window.heard].sort((a, b) => a[1] - b[1]);
      return { gap: Math.max(...bass.slice(1).map((t, i) => t - bass[i])), late: bass.length, tonic: all.filter(([m]) => m < 50).at(-1)[0] };
    });
    // Beats last 0.6 s. A missed join would leave a hole or a stumble.
    assert.ok(gap < 1, `bass gap of ${gap.toFixed(2)} s`);
    assert.equal(tonic % 12, 0, 'ends on the saved note');
    return `${late} bass notes, widest gap ${gap.toFixed(2)} s`;
  },
  async 'endless play goes on when the player is late'() {
    const page = await visit('#k=C&m=2/4&n=0&q=120&b=' + encodeURIComponent('C3*1 A2*1 | F2*1 G2*1'));
    await page.evaluate(async () => {
      const { Keyboard } = await import('./audio.js'), play = Keyboard.prototype.note, send = Worker.prototype.postMessage;
      window.heard = []; let asked = 0;
      Keyboard.prototype.note = function note(m, on, off, ...rest) { window.heard.push([m, on]); return play.call(this, m, on, off, ...rest); };
      // Every reading after the first is lost.
      Worker.prototype.postMessage = function post(m) { if (m.kind === 'realize' && (asked += 1) > 1) return undefined; return send.call(this, m); };
    });
    await page.click('#play');
    await page.waitForFunction(() => /^Round (9|1\d)\./.test(document.getElementById('status').value), { timeout: 60000 });
    const gap = await page.evaluate(() => { const b = window.heard.filter(([m]) => m < 50).map(([, on]) => on).sort((a, c) => a - c); return Math.max(...b.slice(1).map((t, i) => t - b[i])); });
    assert.ok(gap < 0.9, `gap ${gap.toFixed(2)} s`);
    return `widest gap ${gap.toFixed(2)} s`;
  },
  async 'a counted piece starts early and still has its rounds and its ending'() {
    // Eight seconds a round, so that the three are worked out in parts.
    const page = await visit('#k=C&m=4/4&n=3&q=60&f=C3*4&b=' + encodeURIComponent('C3*2 F3*2 | G3*2 G2*2'));
    await page.evaluate(async () => {
      const { Performance } = await import('./audio.js'), { add } = Performance.prototype;
      window.parts = [];
      Performance.prototype.add = function put(reading, options) { window.parts.push([options.rounds, Boolean(options.last)]); add.call(this, reading, options); window.bass = this.bass.map(([t, i]) => [t, i]); };
    });
    await page.click('#play');
    await page.waitForFunction(() => window.parts.at(-1)?.[1], { timeout: 60000 });
    const { parts, bass } = await page.evaluate(() => ({ parts: window.parts, bass: window.bass }));
    assert.ok(parts.length > 1, 'in parts');
    assert.equal(parts.reduce((sum, [rounds]) => sum + rounds, 0), 3);
    assert.deepEqual(bass.map(([, i]) => i), [0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3, 4], 'three rounds, then the saved note once');
    const steps = bass.slice(1).map(([t], i) => t - bass[i][0]);
    assert.ok(Math.max(...steps.slice(0, -1)) < 2.7 && Math.min(...steps) > 1.5, `two seconds a note: ${steps.map((t) => t.toFixed(2))}`);
    return `${parts.map(([rounds]) => rounds).join(' and ')} rounds`;
  },
  async 'Play does not wait for work nobody wants any more'() {
    const page = await (await launch()).newPage(), taken = {};
    page.on('pageerror', (e) => errors.push(String(e)));
    // With one player, and with two.
    for (const cores of [2, 4]) {
      await page.evaluateOnNewDocument((n) => Object.defineProperty(navigator, 'hardwareConcurrency', { configurable: true, get: () => n }), cores);
      await page.goto('about:blank'); await page.goto(url + BASS); await open(page);
      taken[cores] = await page.evaluate(async () => {
        const p = await import(document.querySelector('link[href*="players.js"]').href), { configuration } = await import(document.querySelector('script[src*="script.js"]').src);
        await p.ask({ kind: 'read', text: 'C3', key: 'C' });
        const long = { kind: 'realize', config: { ...configuration(), passes: 30 } }, old = [p.request(long), p.request(long), p.request(long)];
        await new Promise((r) => setTimeout(r, 300));
        old.forEach(p.drop);
        const began = Date.now(), r = await p.ask({ kind: 'realize', config: configuration({ passes: 1 }) }, { first: true });
        return [r.error ?? r.notes.length > 0, (Date.now() - began) / 1000, (await Promise.all(old.map((j) => j.result))).map((x) => x.error)];
      });
      assert.deepEqual([taken[cores][0], taken[cores][2]], [true, ['dropped', 'dropped', 'dropped']]);
      assert.ok(taken[cores][1] < 15, `${cores} cores: ${taken[cores][1]} s`);
    }
    return Object.entries(taken).map(([cores, [, s]]) => `${s.toFixed(1)} s with ${cores} cores`).join(', ');
  },
  async 'another visit needs no network'() {
    const own = createServer(server.listeners('request')[0]);
    await new Promise((r) => own.listen(0, '127.0.0.1', r));
    const profile = await mkdtemp(join(tmpdir(), 'continuo-')), port = own.address().port;
    profiles.push(profile);
    const open = async (...args) => {
      const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, userDataDir: profile, args: ['--mute-audio', ...args] });
      checking.getStore().push(browser);
      running.add(browser);
      const page = await browser.newPage();
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto(`http://127.0.0.1:${port}/labs/continuonet/index.html`);
      return [browser, page];
    };
    const [browser, page] = await open();
    const files = await page.waitForFunction(async () => { const n = (await (await caches.open('continuo-1')).keys()).length; return n > 135 && n; }, { timeout: 50000, polling: 500 }).then((h) => h.jsonValue());
    await browser.close();
    own.closeAllConnections(); own.close();
    // The page's server has gone and no name can be looked up.
    const [, later] = await open('--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1');
    await later.waitForFunction(() => !document.documentElement.classList.contains('loading'), { timeout: 40000 });
    await later.select('#preset', 'Follia');
    await later.click('#play');
    await later.waitForFunction(() => /^Round/.test(document.getElementById('status').value), { timeout: 40000 });
    assert.equal(await later.evaluate(() => [...document.images].filter((i) => i.offsetWidth && !i.naturalWidth).length), 0);
    return `${files} files kept`;
  },
  async 'every Play is different'() {
    const page = await visit();
    await page.evaluate(() => { const send = Worker.prototype.postMessage; window.seeds = []; Worker.prototype.postMessage = function post(m) { if (m.kind === 'realize') window.seeds.push(m.config.seed); return send.call(this, m); }; });
    const before = await params(page);
    for (let i = 0; i < 2; i += 1) {
      await page.click('#play');
      await page.waitForSelector('[data-sounding]', { timeout: 55000 });
      await page.click('#stop');
    }
    const seeds = await page.evaluate(() => window.seeds);
    assert.ok(seeds.length >= 2 && new Set(seeds).size === seeds.length, String(seeds));
    assert.deepEqual(await params(page), before, 'the piece itself is unchanged');
    return `${seeds.length} seeds`;
  },
  async 'historical notation'() {
    const page = await visit('#k=Gm&m=3/4&n=0&b=' + encodeURIComponent('G3:n*2 F#3:6*1 | Eb3*1.5 r*0.5 D3*0.5 C3*0.25 Bb2*0.25 | A2:4-3*3 | D3:7#*8'));
    assert.equal((await params(page)).h, undefined, 'the usual notation');
    assert.ok(await page.$eval('#lengths label:has(:checked) svg', (s) => s.querySelectorAll('path').length > 5), 'choices written on a staff');
    assert.equal(await page.$eval('#staff', (s) => getComputedStyle(s).fill), 'rgb(160, 28, 16)');
    assert.equal(await page.$eval('#meter', (m) => m.selectedOptions[0].textContent), '3 (3/4)');
    assert.ok(await page.$('#lengths [value="16"]'), 'longa offered');
    await page.evaluate(() => scrollTo(0, 0));
    await shot(page, 'old.png');
    await page.select('#old', '0');
    assert.equal((await params(page)).h, '0');
    assert.equal(await page.$('#lengths [value="16"]'), null);
    await shot(page, 'modern.png');
    await page.reload();
    assert.equal(await page.$eval('#old', (o) => o.value), '0', 'modern notation is kept');
    await page.select('#old', '1');
    assert.equal((await params(page)).h, undefined);
    return 'red, 3, up to a longa';
  },
  async 'transport and the sounding note'() {
    const page = await visit();
    await page.click('#play');
    await page.waitForSelector('[data-sounding]', { timeout: 55000 });
    // The realization is written above the bass while it sounds, and stays until the piece is edited.
    await page.waitForFunction(() => document.querySelectorAll('#keys-struck [data-key]').length > 8, { timeout: 15000 });
    await shot(page, 'playing.png');
    const at = () => page.$eval('[data-sounding]', (p) => p.dataset.sounding);
    await page.click('#play');
    assert.equal(await page.$eval('#play', (b) => b.textContent.trim()), 'Play');
    await new Promise((r) => setTimeout(r, 400));                 // the browser takes a moment to stop its audio clock
    const held = await at();
    await new Promise((r) => setTimeout(r, 2500));
    assert.equal(await at(), held, 'pause holds');
    await page.click('#play');
    await page.waitForFunction((h) => document.querySelector('[data-sounding]') && document.querySelector('[data-sounding]').dataset.sounding !== h, { timeout: 8000 }, held);
    await page.click('#stop');
    assert.equal(await page.$('[data-sounding]') === null, true, 'stop clears the marker');
    assert.ok(await page.$('#keys-struck [data-key]'), 'the realization can be read afterwards');
    await page.keyboard.press('ArrowUp'); await page.evaluate(() => document.activeElement.blur()); await page.keyboard.press('ArrowUp');
    assert.equal(await page.$('#keys-struck [data-key]'), null, 'an edited bass has none yet');
    return `paused on note ${held}`;
  },
  async 'unreadable figures are marked before Play'() {
    const page = await visit('#k=C&m=4/4&n=1&b=' + encodeURIComponent('C3*2 G3:22*2 | C3*4'));
    await page.waitForFunction(() => document.querySelector('g[data-note="1"] text'), { timeout: 55000 });
    return 'marked';
  },
  async 'any first move begins a bass, and none is there before'() {
    const page = await visit(''), b = async () => (await params(page)).b, fresh = async () => { await page.goto('about:blank'); await page.goto(url); await open(page); };
    await standIn(page);
    const moves = {
      'C3*1': () => page.keyboard.type('c'), 'C3:6*1': () => page.keyboard.type('6'), 'C3:7*1': () => page.click('#held label:has([value="7"])'), 'C3*1 ': () => page.click('#held label:has([value=""])'),
      'C#3*1': () => page.click('#alters label:nth-child(3)'), 'D3*1': () => page.keyboard.press('ArrowUp'), 'C3*1  ': () => page.click('#more'), 'C3:#*1': async () => { await page.click('#figure'); await page.keyboard.type('#'); },
      'C3*2': async () => { await page.click('#lengthDrawer .pull'); await page.click('#lengths label:has([value="2"])'); },
    };
    for (const [want, move] of Object.entries(moves)) {
      await fresh();
      assert.deepEqual([await b(), await page.$('g[data-note]'), await page.$eval('#play', (p) => p.disabled), await page.$eval('#preset', (p) => p.value)], [undefined, null, true, ''], 'nothing is written yet');
      await move();
      assert.equal(await b(), want.trim());
      assert.ok(await page.$eval('#intro', (p) => p.hidden));
    }
    return `${Object.keys(moves).length} ways to begin`;
  },
  async 'its own instructions lead a newcomer to a figured bass'() {
    const found = await Promise.all([[1440, 820], [1024, 690], [390, 780, true], [360, 640, true]].map(async ([width, height, touch]) => {
      const page = await visit('', width), lines = [];
      await page.setViewport({ width, height, isMobile: Boolean(touch), hasTouch: Boolean(touch) });
      await page.reload();
      await open(page);
      const intro = await page.evaluate(() => { const p = document.getElementById('intro').getBoundingClientRect(), s = document.getElementById('scroll').getBoundingClientRect(); return p.height > 0 && p.bottom <= s.bottom + 1 && document.getElementById('scroll').scrollHeight <= Math.ceil(s.height); });
      assert.ok(intro, `the explanation fits at ${width}`);
      for (let i = 0, n = 0; i < 9; i += 1) {
        const [text, cut] = await page.$eval('#status', (o) => [o.value, o.scrollWidth > o.clientWidth + 1 || o.scrollHeight > o.clientHeight + 3]);
        lines.push(text);
        assert.ok(!cut, `cut off at ${width}: ${text}`);
        if (/Press Play/.test(text)) break;
        if (/type 6/.test(text)) await page.keyboard.type('6');
        else if (/tap a figure/.test(text)) await page.tap('#held label:nth-child(2)');
        else if (/Press a letter/.test(text)) await page.keyboard.type('cgfa'[n++]);
        else if (/[Tt]ap the staff/.test(text)) {
          const [x, y] = await page.$eval('#staff', (s, n) => { const r = s.getBoundingClientRect(); return [r.x + r.width * Math.min(0.92, 0.45 + 0.17 * n), r.y + (74 + 13 * (5.4 - n % 3)) * r.width / s.viewBox.baseVal.width]; }, n++);
          await page.touchscreen.tap(x, y);
        } else assert.fail(`no instruction in: ${text}`);
      }
      const { b } = await params(page);
      assert.equal(lines.length, 6, `one step for each line: ${lines.join(' / ')}`);
      assert.match(b, /^[A-G]3:6\*1( [A-G][23]\*1){3}$/);
      await shot(page, `newcomer-${width}.png`);
      if (width === 1440) {
        await page.click('#play');
        await page.waitForSelector('[data-sounding]', { timeout: 55000 });
        assert.match(await page.$eval('#status', (o) => o.value), /^The upper staff shows/);
      }
      return b;
    }));
    return found.join('; ');
  },
  async 'a shared take is the one that was heard'() {
    const { readTake } = await import('../workers/seb-feed/src/continuonet/links.js');
    const ended = (page) => page.waitForFunction(() => document.querySelector('#play').dataset.on !== 'true' && !document.querySelector('#take').hidden, { timeout: 45000 });
    const keys = (page) => page.evaluate(async () => (await import('./audio.js')).Performance.heard);
    // Keeps the keys of the last performance where the check can read them.
    const listen = (page) => page.evaluate(async () => {
      const { Performance } = await import('./audio.js'), { add } = Performance.prototype;
      Performance.prototype.add = function (...all) { const out = add.apply(this, all); Performance.heard = this.notes.map((n) => n.slice(0, 3)); return out; };
    });
    const page = await visit(BASS.replace('n=0', 'n=1&q=170'));
    await page.browser().defaultBrowserContext().setPermission(new URL(url).origin, { permission: { name: 'clipboard-write' }, state: 'granted' }, { permission: { name: 'clipboard-read' }, state: 'granted' });
    await listen(page);
    await page.evaluate(() => {
      const real = window.fetch;
      window.fetch = async (to, init) => { if (!String(to).includes('/api/continuonet')) return real(to, init); window.sent = init.body; return Response.json({ url: 'https://cbassuarez.com/continuonet/abcdefgh' }); };
    });
    await page.click('#play');
    await page.waitForFunction(() => document.querySelector('#play').dataset.on === 'true', { timeout: 40000 });
    await ended(page);
    const heard = await keys(page);
    await page.click('#share');
    await page.waitForFunction(() => !document.querySelector('#copy').disabled, { timeout: 5000 });
    await shot(page, 'share.png');
    await page.click('#copy');
    await page.waitForFunction(() => document.querySelector('#copy').textContent.trim() === 'Copied', { timeout: 3000 });
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'https://cbassuarez.com/continuonet/abcdefgh');
    const stored = readTake(await page.evaluate(() => window.sent));
    assert.ok(stored, 'the Worker accepts what the page sends');
    // Someone else, on a phone, whose player never arrives.
    const other = await (await launch()).newPage();
    other.on('pageerror', (e) => errors.push(String(e)));
    await other.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await other.setRequestInterception(true);
    other.on('request', (r) => (/jsdelivr|player\.zip/.test(r.url()) ? r.abort() : r.continue()));
    await other.goto(`${url}#${stored.query}`);
    await open(other);
    await listen(other);
    assert.match(await other.$eval('#take', (e) => e.innerText), /^Someone shared this take/);
    assert.ok(await other.$('#keys-struck [data-key]'), 'the take is on the staff before it plays');
    await other.tap('#play');
    await other.waitForFunction(() => document.querySelector('#play').dataset.on === 'true', { timeout: 20000 });
    await ended(other);
    const again = await keys(other), order = (all) => [...all].sort((a, b) => a[0] - b[0] || a[1] - b[1]), [a, b] = [order(heard), order(again)];
    assert.deepEqual(b.map(([m]) => m), a.map(([m]) => m));
    const worst = Math.max(...a.map((n, i) => Math.max(Math.abs(n[1] - b[i][1]), Math.abs(n[2] - b[i][2]))));
    assert.ok(worst <= 0.0051, `${worst} s apart`);
    await other.tap('#again');
    await other.waitForFunction(() => document.querySelector('#play').dataset.on === 'true', { timeout: 10000 });
    await other.tap('#stop');
    // On a phone the link and its button are in view without scrolling.
    await page.setViewport({ width: 390, height: 780, deviceScaleFactor: 2 });
    await page.evaluate(() => { document.querySelector('#sharing').hidePopover(); document.querySelector('#share').click(); });
    await page.waitForFunction(() => !document.querySelector('#copy').disabled, { timeout: 5000 });
    await shot(page, 'share-phone.png');
    assert.ok(await page.evaluate(() => { const s = document.querySelector('#sharing'), r = document.querySelector('#copy').getBoundingClientRect(), t = s.getBoundingClientRect(); return r.top > t.top && r.bottom < t.bottom && s.scrollWidth <= s.clientWidth + 1; }), 'Copy link is in view');
    return `${a.length} keys, ${(worst * 1000).toFixed(1)} ms at most`;
  },
  async 'the first paint stands where the finished page does'() {
    // Once with the scripts withheld and once with them, at sizes on either side of every change of layout.
    const sizes = [[1920, 1080], [1440, 900], [1280, 800], [1100, 700], [990, 800], [900, 1100], [820, 1180], [768, 1024], [430, 932], [390, 844], [360, 640]];
    const parts = ['h1', '#choose', '#preset', '#instrument', '#play', '#setting', '#key', '#meter', '#passes', '#undo', '#clear', '#status', '#scroll', '#staff', '#hand', '#intro', '#note', 'footer'];
    const browser = await launch(), shifts = [];
    const look = async ([width, height], bare) => {
      const page = await browser.newPage(), phone = width < 700;
      await page.setViewport({ width, height, isMobile: phone, hasTouch: phone });
      await page.evaluateOnNewDocument(() => { globalThis.moved = 0; new PerformanceObserver((list) => { for (const e of list.getEntries()) moved += e.value; }).observe({ type: 'layout-shift', buffered: true }); });
      if (bare) { await page.setRequestInterception(true); page.on('request', (r) => (/\.js/.test(r.url()) ? r.abort() : r.continue())); }
      await page.goto(url);
      if (!bare) await page.waitForFunction(() => document.querySelector('#held svg') && document.querySelector('#staff [data-line] [opacity=".35"]'));
      await new Promise((r) => setTimeout(r, 300));
      const seen = await page.evaluate((all) => [all.map((at) => { const r = document.querySelector(at).getBoundingClientRect(); return [at, ...[r.x, r.y, r.width, r.height].map(Math.round)].join(' '); }), moved], parts);
      await page.close();
      return seen;
    };
    for (const size of sizes) {
      const [first] = await look(size, true), [done, moved] = await look(size, false);
      assert.deepEqual(first, done, `at ${size.join(' by ')}`);
      assert.ok(moved <= 0.01, `at ${size.join(' by ')} the page moved by ${moved}`);
      shifts.push(moved);
    }
    return `${sizes.length} sizes, moved by ${Math.max(...shifts).toFixed(4)} at most`;
  },
  async 'the page opens when Play will sound, and not before'() {
    const said = [];
    for (const [name, hash, width] of [['a bass', BASS, 1280], ['an empty staff', '', 390]]) {
      const page = await (await launch()).newPage(), shut = () => page.evaluate(() => document.documentElement.classList.contains('loading'));
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.setViewport({ width, height: 844 });
      await page.evaluateOnNewDocument(() => {
        const start = AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start = function (...a) { globalThis.sounded ??= performance.now(); return start.apply(this, a); };
      });
      await page.goto(url + hash);
      await page.waitForFunction(() => document.querySelector('#held svg'));
      const before = await params(page);
      for (const at of ['#play', '#staff', '#more']) { const box = await (await page.$(at)).boundingBox(); await page.mouse.click(box.x + 30, box.y + 20); }
      await page.keyboard.press('g'); await page.keyboard.press('Space');
      assert.ok(await shut(), 'it opened before it could be tried');
      assert.deepEqual([await params(page), await page.evaluate(() => globalThis.sounded)], [before, undefined], 'it answered while it was shut');
      await open(page);
      if (!hash) { await page.keyboard.press('d'); await new Promise((r) => setTimeout(r, 3000)); }
      const pressed = await page.evaluate(() => { globalThis.sounded = undefined; return performance.now(); });
      await page.click('#play');
      await page.waitForFunction(() => globalThis.sounded, { timeout: 10000 });
      const wait = await page.evaluate(() => globalThis.sounded) - pressed;
      assert.ok(wait < 1000, `${name}: Play took ${Math.round(wait)} ms`);
      said.push(`${name} sounds ${Math.round(wait)} ms after Play`);
    }
    return said.join(', ');
  },
  async 'without the player the page stays shut, and can be tried again'() {
    const page = await (await launch()).newPage();
    await page.setRequestInterception(true);
    const block = (r) => (/jsdelivr|worker\.js/.test(r.url()) ? r.abort() : r.continue());
    page.on('request', block);
    await page.goto(url + BASS);
    await page.waitForSelector('#status button', { timeout: 20000 });
    assert.equal(await page.$eval('#status', (e) => e.textContent), 'The player could not load. Try again');
    assert.ok(await page.evaluate(() => document.documentElement.classList.contains('loading') && document.getElementById('scroll').inert));
    page.off('request', block);
    await page.setRequestInterception(false);
    await page.click('#status button');
    await open(page);
    return 'it said so, and opened on the second try';
  },
  async 'the site fetches it ahead, but not at the visitor’s cost'() {
    // Any page with a link to it. What is fetched ahead is only counted here, not downloaded.
    const QUICK = { effectiveType: '4g', downlink: 10 };
    const look = async (line, act = () => {}) => {
      const page = await (await launch()).newPage(), asked = new Set();
      await page.evaluateOnNewDocument((line) => Object.defineProperty(Navigator.prototype, 'connection', { get: () => line ?? undefined }), line);
      await page.setRequestInterception(true);
      page.on('request', (r) => { if (/jsdelivr|player\.zip|\.mp3/.test(r.url())) { asked.add(r.url().split('/').pop()); r.abort(); } else r.continue(); });
      await page.goto(new URL('./instrument.json', url).href);
      await page.evaluate(() => { document.body.innerHTML = '<a href="/labs/continuonet/">ContinuoNet</a><p>something else</p>'; return import('/labs/continuonet/early.js'); });
      await act(page);
      await new Promise((r) => setTimeout(r, 4000));
      await page.close();
      return asked;
    };
    const reach = (page) => page.hover('a'), [seen, saving, slow, mobile, reached, never] = await Promise.all([
      look(QUICK), look({ ...QUICK, saveData: true }, reach), look({ effectiveType: '3g', downlink: 1 }), look({ ...QUICK, type: 'cellular' }), look({ ...QUICK, type: 'cellular' }, reach), look({ effectiveType: '3g', downlink: 1 }, (page) => page.hover('p')),
    ]);
    for (const name of ['player.zip', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide.asm.mjs']) assert.ok(seen.has(name) && reached.has(name), `${name} is not fetched ahead`);
    assert.deepEqual([saving.size, slow.size, mobile.size, never.size], [0, 0, 0, 0]);
    return `${seen.size} large files on a quick line or when reached for, none otherwise`;
  },
  async 'pointer entry at phone width'() {
    const page = await visit('#k=G&m=4/4&n=1&b=', 390);
    let box;
    const scale = await page.$eval('#staff', (e) => e.clientWidth / e.viewBox.baseVal.width), line = (n) => box.y + (74 + (3.4 + n) * 13) * scale, top = async () => { await page.evaluate(() => scrollTo(0, 0)); box = await (await page.$('#staff')).boundingBox(); };
    await top();
    await page.mouse.click(box.x + 200, line(2));
    assert.equal((await params(page)).b, 'D3*1');
    await page.click('#figures label:has([value="65"])');
    assert.equal(await page.$eval('#chord', (o) => o.value), 'F♯ A B');
    await top();
    await page.mouse.click(box.x + 300, line(0));
    assert.equal((await params(page)).b, 'D3:65*1 A3*1');
    // Drag the first note up two steps, then take everything back.
    const x = await page.$eval('g[data-note="0"]', (g) => g.getBoundingClientRect().x + 8);
    await page.mouse.move(x, line(2)); await page.mouse.down(); await page.mouse.move(x, line(1), { steps: 4 }); await page.mouse.up();
    assert.equal((await params(page)).b, 'F#3:65*1 A3*1');
    for (let i = 0; i < 9 && !(await page.$eval('#undo', (b) => b.disabled)); i += 1) await page.click('#undo');
    assert.equal((await params(page)).b, '');
    assert.equal(await page.$eval('#intro', (p) => p.hidden), false, 'an empty staff explains itself');
    await page.keyboard.type('d65 a');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'page scrolls sideways');
    await page.evaluate(() => scrollTo(0, 0));
    await page.evaluate(() => document.activeElement.blur());
    await shot(page, 'phone.png');
    return 'D3:65*1 A3*1';
  },
};
// Five at a time leaves the machine usable. JOBS=3 suits one that is busy with other things.
// A second argument runs only the checks whose names contain it.
const queue = Object.entries(checks).filter(([name]) => name.includes(process.argv[3] ?? '')), results = [];
await Promise.all(Array.from({ length: Number(process.env.JOBS) || 5 }, async () => { while (queue.length) results.push(await attempt(queue.shift())); }));
async function attempt([name, run]) {
  const began = Date.now(), done = (pass, detail) => {
    console.log(pass ? 'pass' : 'FAIL', `${name} (${((Date.now() - began) / 1000).toFixed(1)} s):`, detail);
    return { name, pass, detail };
  };
  const limit = new Promise((_, no) => setTimeout(() => no(new Error('no result in 70 s')), 70000).unref());
  const browsers = [];
  try { return done(true, await Promise.race([checking.run(browsers, run), limit])); } catch (e) { return done(false, String(e.message).slice(0, 500)); }
  finally { await Promise.all(browsers.map((b) => Promise.race([b.close().catch(() => {}), new Promise((r) => setTimeout(r, 5000))]).then(() => { b.process()?.kill('SIGKILL'); running.delete(b); }))); }
}
for (const profile of profiles) await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
server.close();
if (errors.length) console.log('page errors', [...new Set(errors)]);
if (evidence) await writeFile(join(evidence, 'results.json'), JSON.stringify({ results, errors }, null, 1));
process.exit(errors.length || results.some((r) => !r.pass) ? 1 : 0);
