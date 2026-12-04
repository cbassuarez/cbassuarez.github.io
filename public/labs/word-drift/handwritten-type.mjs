/** Actual photographed A/B ink, laid out in fixed source-font coordinates. */
export function validateManifest(input) {
  if (!input || !Number.isFinite(input.unitsPerEm) || input.unitsPerEm <= 0 || !input.glyphs) {
    throw new Error('Invalid handwriting manifest');
  }
  for (const [character, glyph] of Object.entries(input.glyphs)) {
    if ([...character].length !== 1 || !Number.isFinite(glyph.advance) || glyph.advance < 0) {
      throw new Error(`Invalid advance for ${character}`);
    }
    if (!glyph.box || !['x', 'y', 'width', 'height'].every((key) => Number.isFinite(glyph.box[key])) ||
        glyph.box.width <= 0 || glyph.box.height <= 0 || !glyph.frames?.A || !glyph.frames?.B) {
      throw new Error(`Incomplete paired geometry for ${character}`);
    }
  }
  return input;
}

export function glyphGeometry(manifest, character) {
  const glyph = manifest.glyphs[character];
  if (!glyph) return null;
  const up = manifest.unitsPerEm;
  const ascent = Math.max(...Object.values(manifest.glyphs).map(({ box }) => -box.y));
  const descent = Math.max(...Object.values(manifest.glyphs).map(({ box }) => box.y + box.height));
  return {
    advance: glyph.advance / up,
    lineHeight: (ascent + descent) / up,
    descent: descent / up,
    left: glyph.box.x / up,
    top: (ascent + glyph.box.y) / up,
    width: glyph.box.width / up,
    height: glyph.box.height / up,
  };
}

export class HandwrittenFont {
  constructor(manifest, manifestUrl, { assetVersion } = {}) {
    this.manifest = validateManifest(manifest);
    this.baseUrl = new URL('.', manifestUrl);
    this.assetVersion = assetVersion;
    this.unitsPerEm = manifest.unitsPerEm;
    this.frameDurationMs = manifest.frameDurationMs || 210;
    this.count = Object.keys(manifest.glyphs).length;
    this.ascent = Math.max(...Object.values(manifest.glyphs).map(({ box }) => -box.y));
    this.descent = Math.max(...Object.values(manifest.glyphs).map(({ box }) => box.y + box.height));
    this.lineHeight = (this.ascent + this.descent) / this.unitsPerEm;
    this.images = [];
  }

  asset(path) {
    const url = new URL(path, this.baseUrl);
    if (url.origin !== this.baseUrl.origin || !url.pathname.startsWith(this.baseUrl.pathname)) {
      throw new Error('Handwriting assets must stay inside the manifest directory');
    }
    if (this.assetVersion != null) url.searchParams.set('v', String(this.assetVersion));
    return url.href;
  }

  async preload() {
    const sources = Object.values(this.manifest.glyphs).flatMap(({ frames }) => [frames.A, frames.B]);
    let cursor = 0;
    const loadNext = async () => {
      while (cursor < sources.length) {
        const source = sources[cursor++];
        const img = new Image();
        img.src = this.asset(source);
        this.images.push(img);
        await img.decode();
        if (!img.naturalWidth || !img.naturalHeight) throw new Error(`Empty mask: ${source}`);
      }
    };
    await Promise.all(Array.from({ length: Math.min(8, sources.length) }, loadNext));
  }

  render(element, text, { uppercase = true } = {}) {
    const original = String(text);
    const displayText = uppercase ? original.normalize('NFC').toUpperCase() : original.normalize('NFC');
    const document = element.ownerDocument;
    const visual = document.createElement('span');
    visual.className = 'handwritten-visual';
    visual.setAttribute('aria-hidden', 'true');
    visual.style.height = `${this.lineHeight}em`;
    visual.style.verticalAlign = `${-this.descent / this.unitsPerEm}em`;
    const unsupported = [];
    for (const character of displayText) {
      const cell = document.createElement('span');
      cell.className = 'handwritten-glyph';
      cell.dataset.character = character;
      if (character === ' ') {
        cell.classList.add('handwritten-space');
        cell.style.width = `${this.manifest.spaceAdvance / this.unitsPerEm}em`;
      } else {
        const glyph = this.manifest.glyphs[character];
        if (!glyph) {
          cell.classList.add('handwritten-fallback');
          cell.textContent = character;
          unsupported.push(character);
        } else {
          const g = glyphGeometry(this.manifest, character);
          cell.style.width = `${g.advance}em`;
          for (const frame of ['A', 'B']) {
            const ink = document.createElement('span');
            ink.className = 'handwritten-ink';
            ink.dataset.drawing = frame;
            ink.style.left = `${g.left}em`;
            ink.style.top = `${g.top}em`;
            ink.style.width = `${g.width}em`;
            ink.style.height = `${g.height}em`;
            const image = `url(${JSON.stringify(this.asset(glyph.frames[frame]))})`;
            ink.style.maskImage = image;
            ink.style.webkitMaskImage = image;
            cell.append(ink);
          }
        }
      }
      visual.append(cell);
    }
    const copy = document.createElement('span');
    copy.className = 'handwritten-copy';
    copy.textContent = original;
    element.classList.add('handwritten-label');
    element.dataset.handwrittenText = original;
    element.dataset.handwrittenFallback = [...new Set(unsupported)].join('');
    element.replaceChildren(copy, visual);
    return { unsupported: [...new Set(unsupported)], characters: [...displayText].length };
  }
}

export async function loadHandwrittenFont(manifestUrl, { cacheBust = false } = {}) {
  const url = new URL(manifestUrl, document.baseURI);
  const response = await fetch(url, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`Handwriting manifest returned ${response.status}`);
  const font = new HandwrittenFont(await response.json(), url, { assetVersion: cacheBust ? Date.now() : undefined });
  await font.preload();
  return font;
}

/** One shared cadence. Every letter switches together; no travelling phase offsets. */
export class InkFrames {
  constructor(root, { frameDurationMs = 210, onModeChange = () => {} } = {}) {
    this.root = root;
    this.duration = frameDurationMs;
    this.onModeChange = onModeChange;
    this.mode = 'A';
    this.frame = 'A';
    this.timer = null;
    this.motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.changed = () => this.setMode(this.mode);
    this.motion.addEventListener('change', this.changed);
    document.addEventListener('visibilitychange', this.changed);
    this.setMode('A');
  }

  setFrame(frame) {
    this.frame = frame;
    this.root.dataset.inkFrame = frame;
  }

  setMode(mode) {
    if (!['A', 'B', 'animate'].includes(mode)) throw new Error('Unknown ink mode');
    clearInterval(this.timer);
    this.timer = null;
    if (mode === 'animate' && this.motion.matches) mode = 'A';
    this.mode = mode;
    this.root.dataset.inkMode = mode;
    this.setFrame(mode === 'B' ? 'B' : 'A');
    const reduced = this.motion.matches;
    if (mode === 'animate' && !reduced && !document.hidden) {
      this.timer = setInterval(() => this.setFrame(this.frame === 'A' ? 'B' : 'A'), this.duration);
    }
    this.onModeChange({ mode, reducedMotion: reduced, paused: document.hidden });
  }

  destroy() {
    clearInterval(this.timer);
    this.motion.removeEventListener('change', this.changed);
    document.removeEventListener('visibilitychange', this.changed);
  }
}
