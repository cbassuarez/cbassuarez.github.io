// Writes what /labs/continuonet looks like before its script arrives into index.html: the signs and creatures on the buttons, the
// choices in the menus, and an empty staff. All of it is taken from the page itself, so run this after changing any of them.
//   node scripts/draw-continuonet-first-paint.mjs [--check]
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import puppeteer from 'puppeteer-core';
import { castOff, engrave, handStaff } from '../public/labs/continuonet/staff.js';

const root = new URL('../public/', import.meta.url).pathname, file = join(root, 'labs/continuonet/index.html');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.webp': 'image/webp' };
const server = createServer(async (req, res) => {
  try {
    const path = join(root, normalize(new URL(req.url, 'http://x').pathname));
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
let drawn;
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  await page.goto(`http://127.0.0.1:${server.address().port}/labs/continuonet/index.html`);
  await page.waitForFunction(() => document.querySelector('#play .w') && document.querySelector('#preset').options.length > 1 && document.querySelector('#staff [data-line]'));
  drawn = await page.evaluate(() => {
    // Written without the state that the page has reached since.
    const inside = (e) => { const copy = e.cloneNode(true); for (const art of copy.querySelectorAll('.whole')) art.classList.remove('whole'); return copy.innerHTML; };
    const all = {};
    for (const e of document.querySelectorAll('#top button, .tiles button, footer button')) if (e.dataset.shown) all[e.id || `for ${e.getAttribute('popovertarget')}`] = { html: inside(e), shown: e.dataset.shown };
    for (const e of document.querySelectorAll('#top label .art')) all[`art ${e.closest('label').dataset.art}`] = { html: e.outerHTML.replace(' whole', '') };
    for (const id of ['key', 'meter', 'passes']) all[id] = { html: document.getElementById(id).innerHTML };
    all.preset = { html: document.querySelector('#preset option').outerHTML };
    return all;
  });
} finally { await browser.close(); server.close(); }

// The staff is ruled with a straight pen here, as far as any window goes. The hand-ruled lines take its place.
const piece = { notes: [], key: 'C', meter: '4/4', passes: 0, old: true, finish: false }, image = engrave(piece, { ...castOff(piece, 354, 203), selected: -1, sounding: -1, unreadable: new Set(), width: 300 });
const signs = (svg) => svg.replace(/<path transform="scale\(13\)" d="M(?:0 |-)[^>]*>/g, '');
const lines = (top) => `<path d="${[0, 1, 2, 3, 4].map((i) => `M0 ${+((top + i) * 13).toFixed(2)}H9999`).join('')}" stroke="currentColor" stroke-width="1"/>`;
const bass = signs(image.svg).replace('</g>', `${lines(3.4)}<path d="M0 -46V97.5" stroke="currentColor"/></g>`), hand = signs(handStaff(piece, image)).replace('</g>', `${lines(2.8)}</g>`);

const before = await readFile(file, 'utf8');
let html = before;
const put = (pattern, text) => { const next = html.replace(pattern, text); if (!pattern.test(html)) throw new Error(`Not in the page: ${pattern}`); html = next; };
for (const [id, { html: inner, shown }] of Object.entries(drawn)) {
  if (id.startsWith('art ')) {
    const name = id.slice(4), king = name === 'king';
    put(new RegExp(`(<label data-art="${name}">)(?:<span class="art.*?</span></span>)?(<span class="say">.*?</select>)(?:<span class="art.*?</span></span>)?(</label>)`), (_, a, b, c) => a + (king ? inner : '') + b + (king ? '' : inner) + c);
  } else if (shown) {
    const mark = id.startsWith('for ') ? `popovertarget="${id.slice(4)}"` : `id="${id}"`;
    put(new RegExp(`(<button(?=[^>]* ${mark})[^>]*?)(?: data-shown="[^"]*")?>.*?</button>`), (_, a) => `${a} data-shown="${shown}">${inner}</button>`);
  } else put(new RegExp(`(<select id="${id}"[^>]*>).*?</select>`), (_, a) => `${a}${inner}</select>`);
}
put(/(<svg id="staff"[^>]*>).*?<\/svg>/, (_, a) => `${a}${bass}</svg>`);
put(/(<g id="lines">).*?(<\/g><g id="keys-struck">)/, (_, a, b) => a + hand + b);
if (process.argv.includes('--check')) {
  if (html !== before) { console.error('The first paint in index.html is out of date. Run node scripts/draw-continuonet-first-paint.mjs'); process.exit(1); }
  console.log('The first paint in index.html is up to date.');
} else { await writeFile(file, html); console.log(`Written, ${html.length - before.length} characters longer.`); }
