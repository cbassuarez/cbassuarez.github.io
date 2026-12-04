import { loadHandwrittenFont, InkFrames } from '../handwritten-type.mjs';

let font = null;
let frames = null;
let exited = false;
let fitFrame = null;

function fitLabels() {
  cancelAnimationFrame(fitFrame);
  fitFrame = requestAnimationFrame(() => {
    for (const element of document.querySelectorAll('h1[data-lettering],h2[data-lettering],.about-footer [data-lettering]')) {
      element.style.fontSize = '';
      const visual = element.querySelector('.handwritten-visual');
      if (!visual || !element.clientWidth) continue;
      const width = visual.getBoundingClientRect().width;
      if (width > element.clientWidth - 6) element.style.fontSize = `${Math.floor(parseFloat(getComputedStyle(element).fontSize) * (element.clientWidth - 6) / width)}px`;
    }
  });
}

function startFrames() {
  if (!font || exited) return;
  frames?.destroy();
  frames = new InkFrames(document.body, { frameDurationMs: font.frameDurationMs });
  frames.setMode('animate');
}

async function start() {
  try {
    font = await loadHandwrittenFont(new URL('../handwritten/glyphs.json', import.meta.url));
    applyFont();
  } catch (error) { console.warn('Keeping readable text because the lettering could not load.', error); }
}

function applyFont() {
  if (!font || exited) return;
  document.body.classList.add('daily-lettering');
  for (const element of document.querySelectorAll('[data-lettering]')) font.render(element, element.dataset.handwrittenText ?? element.textContent);
  fitLabels(); startFrames();
}

window.addEventListener('resize', fitLabels);
window.addEventListener('pagehide', () => { exited = true; frames?.destroy(); frames = null; cancelAnimationFrame(fitFrame); });
window.addEventListener('pageshow', event => { if (event.persisted) { exited = false; applyFont(); } });
void start();
