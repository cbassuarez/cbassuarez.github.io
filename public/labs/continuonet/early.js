// Fetches ContinuoNet ahead of a visit, from any page of the site that links to it, so that it opens at once.
// It is about 12 MB. Someone who reaches for the link gets it straight away. Someone who only has the link in view gets it
// a file at a time while nothing else is going on, and only over a line that is known to be quick and not paid by the byte.
// It all goes to the browser's own cache, where the page looks first.
import { NUMPY, PYODIDE, SMALL, WORKER } from './parts.js?v=4e80dcf1b0ec';

const LINK = 'a[href^="/labs/continuonet"]', here = new URL('.', import.meta.url), line = navigator.connection;
const at = (name) => new URL(name, here).href;
let list = null, started = false, hurried = false;

// A visitor who has been before has it all on their device already (sw.js).
const kept = async () => 'caches' in globalThis && await caches.has('continuo-1') && Boolean(await (await caches.open('continuo-1')).match(PYODIDE + 'pyodide.asm.wasm'));
async function files() {
  // The page itself says which scripts it needs, and at which addresses.
  const page = await (await fetch(here, { priority: 'low' })).text();
  const code = [...page.matchAll(/<link rel="modulepreload" href="([^"]+)"/g)].map(([, href]) => at(href));
  const python = [...SMALL, 'pyodide.asm.wasm', 'python_stdlib.zip', NUMPY].map((name) => PYODIDE + name);
  const pipes = Array.from({ length: 15 }, (_, i) => at(`samples/organ8-${46 + 2 * i}.mp3`));
  return [...code, at(WORKER), at('parts.js?v=4e80dcf1b0ec'), at('bridge.py?v=4e80dcf1b0ec'), at('organ_return.py?v=4e80dcf1b0ec'), at('source.css?v=4e80dcf1b0ec'), at('instrument.json'), ...python, at('player.zip?v=4e80dcf1b0ec'), ...pipes];
}
async function take() {
  while (list.length) {
    const url = list.shift();
    try {
      const body = (await fetch(url, { priority: hurried ? 'auto' : 'low' })).body.getReader();
      while (!(await body.read()).done);
    } catch { /* The page fetches whatever is missing. */ }
  }
}
async function begin(now) {
  if (now && !hurried) { hurried = true; if (list) for (let i = 0; i < 4; i += 1) take(); }
  if (started) return;
  started = true;
  try {
    if (await kept()) return;
    list = await files();
    await Promise.all(Array.from({ length: hurried ? 5 : 1 }, take));
  } catch { started = false; }
}

const reached = ({ target }) => { if (!line?.saveData && target.closest?.(LINK)) begin(true); };
for (const type of ['pointerover', 'focusin', 'touchstart']) document.addEventListener(type, reached, { passive: true });

// Browsers that say nothing about the line are taken at their word only on a computer.
const quick = line ? !line.saveData && line.effectiveType === '4g' && !(line.downlink < 5) && line.type !== 'cellular' : matchMedia('(hover: hover) and (pointer: fine)').matches;
if (quick) {
  const idle = globalThis.requestIdleCallback ?? ((then) => setTimeout(then, 1000));
  const seen = new IntersectionObserver((all) => { if (all.some((e) => e.isIntersecting)) { stop(); setTimeout(() => idle(() => begin(false)), 2000); } });
  // The site writes its pages as they are visited, so links come and go.
  const find = () => { for (const link of document.querySelectorAll(LINK)) seen.observe(link); };
  const pages = new MutationObserver(find), stop = () => { seen.disconnect(); pages.disconnect(); };
  const watch = () => { find(); pages.observe(document.body, { childList: true, subtree: true }); };
  if (document.readyState === 'complete') watch(); else addEventListener('load', watch, { once: true });
}
