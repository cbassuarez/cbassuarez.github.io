// Engraves one bass staff, in modern or in historical signs. Distances are in staff spaces until the last moment.
import { sections } from './repeats.js?v=4e80dcf1b0ec';
import G from './glyphs.js';
import N from './numerals.js';
import S from './signs.js';
import { HAIR, inked, ruled, swelled, wet } from './ink.js';
import { alterOf, barLength, upbeat, keyAlter, layout, repeats, signature } from './music.js?v=4e80dcf1b0ec';

export const SPACE = 13;
export const MIDDLE = 22;                         // D3, the middle line
export const TOP = 3.4;
const STAFF = TOP + 2, FIGURES = TOP + 7.7, HEIGHT = FIGURES + 2.9;
const SIGNATURE = { 1: [24, 21, 25, 22, 19, 23, 20], '-1': [20, 23, 19, 22, 18, 21, 17] };
const PIECES = [6, 4, 3, 2, 1.5, 1, 0.75, 0.5, 0.25], RESTS = [4, 2, 1, 0.5, 0.25];
const SINGLE = [24, 16, 12, 8, ...PIECES];       // one historical sign, which may run over a barline
const REST_NAMES = { 16: 'longa', 8: 'breve', 4: 'whole', 2: 'half', 1: 'black', 0.5: '8', 0.25: '16' };
// Signs for the meters as period sources write them. The rest stay as two numbers.
const METER_SIGNS = { '4/4': 'mC', '2/2': 'mCut', '2/4': 'm2', '3/4': 'm3', '6/8': 'm6' };
export const FIGURES_Y = (FIGURES - 1.4) * SPACE;             // above this is the staff, below it the figures

const n = (v) => +(v * SPACE).toFixed(2);
const y = (step) => STAFF - (step - MIDDLE) / 2;
let old = false;                                  // drawing with the pen
const printed = (x, top, w, h) => `<rect x="${n(x)}" y="${n(top)}" width="${n(w)}" height="${n(h)}"/>`;
const rect = (x, top, w, h) => (old ? `<path transform="scale(${SPACE})" d="${ruled(x, top, w, h)}" opacity="${wet(x, top)}"/>` : printed(x, top, w, h));
// The pen adds a little width all round, so corners fill in as they do when ink spreads.
function glyph(name, x, top, scale = 1) {
  const at = `transform="translate(${n(x)} ${n(top)}) scale(${SPACE * scale})"`;
  if (!old) return `<path ${at} d="${G[name].d}"/>`;
  return `<path ${at} d="${inked(G[name].d, Math.abs(Math.round(x * 3 + top * 5)) % 5)}" stroke="currentColor" stroke-width=".07" stroke-linejoin="round" opacity="${wet(x, top)}"/>`;
}
// A traced numeral or sign, as it was engraved.
const traced = (name, x, base, scale = 1) => `<path transform="translate(${n(x)} ${n(base)}) scale(${SPACE * scale})" d="${N[name].d}"/>`;
const SIGNS = { '-1': 'b', 0: 'n', 1: 'sharp' };
const sign = (alter) => (old ? 'm' : '') + SIGNS[alter];

const FIGURE_SIGNS = { '#': 'fsharp', b: 'fb', n: 'fn', x: 'fx', bb: 'fbb', '+': 'fplus' }, OLD_SIGNS = { '#': 'sharp', b: 'flat', n: 'natural', x: 'double', bb: 'flats', '+': 'plus' };
const signWidth = (s, scale) => (old ? (N[OLD_SIGNS[s]].w + 0.12) * scale : wide(FIGURE_SIGNS[s], scale));
// Each numeral and sign carries the name of its strokes in pens.js.
const penned = (name, svg) => svg.replace('<path', `<path data-pen="${name}"`);
const signGlyph = (s, x, base, scale) => (old ? penned(OLD_SIGNS[s], traced(OLD_SIGNS[s], x, base, scale)) : penned(FIGURE_SIGNS[s], glyph(FIGURE_SIGNS[s], x, base, scale)));
const digitWidth = (d, scale) => (old ? (N[d].w + 0.06) * scale : wide('f' + d, scale));
const digitGlyph = (d, x, base, scale) => (old ? penned(d, traced(d, x, base, scale)) : penned('f' + d, glyph('f' + d, x, base, scale)));
const stroke = (x1, y1, x2, y2, w = 0.13) => `<path d="M${n(x1)} ${n(y1)}L${n(x2)} ${n(y2)}" fill="none" stroke="currentColor" stroke-width="${n(w)}"/>`;
const wide = (name, scale) => G[name].w * scale;
// One change of figure: numbers from the top down, a line where the harmony is held, or a direction in words.
function figureStack({ items, hold, word, mode, aside }, x, top, scale) {
  if (word) return `<text x="${n(x)}" y="${n(top + 1.25 * scale)}" font-size="${n(1.3 * scale)}">${word}</text>`;
  const line = (base) => rect(x - 0.1, base - 0.5 * scale, 1.5 * scale, 0.13);
  if (hold) return line(top + 1.25 * scale);
  // Written high to low, unless a line has to keep its row.
  const rows = !items || items.some((i) => i.hold || i.n < 2) ? items ?? [{ n: mode === 'solo' ? 0 : 1, aside }] : [...items].sort((a, b) => b.n - a.n);
  return rows.map((item, row) => {
    const base = top + (row + 1) * 1.25 * scale, middle = base - 0.5 * scale;
    if (item.hold) return line(base);
    const minus = item.sign === '-', mark = FIGURE_SIGNS[item.sign], signWide = minus ? 0.7 * scale : mark ? signWidth(item.sign, scale) : 0;
    const drawSign = (at) => (minus ? rect(at + 0.1, middle - 0.06, 0.5 * scale, 0.13) : mark ? signGlyph(item.sign, at, base, scale) : '');
    const bracket = (at, right) => {
      if (item.aside === '(') return glyph(right ? 'fparenR' : 'fparenL', at, base, scale);
      const inner = right ? at : at + 0.3, outer = right ? at + 0.3 : at, up = rows[row - 1]?.aside === '[', down = rows[row + 1]?.aside === '[';
      const from = base - (up ? 1.25 : 1.1) * scale, to = base + 0.1;
      return stroke(outer, from, outer, to, 0.1) + (up ? '' : stroke(outer, from, inner, from, 0.1)) + (down ? '' : stroke(outer, to, inner, to, 0.1));
    };
    const side = item.aside === '(' ? wide('fparenL', scale) : 0.4;
    const room = item.signAside && !item.aside && !item.alone ? wide('fparenL', scale) : 0;   // for (#)6
    let out = '', left = x, right;
    if (item.alone) { out += drawSign(x); right = x + signWide; }   // an altered third is written as the sign alone
    else {
      const digits = item.roman ? null : [...String(item.n)];
      let at = x;
      if (digits) for (const d of digits) { out += digitGlyph(d, at, base, scale); at += digitWidth(d, scale); }
      else { out += stroke(x, base - scale, x + 0.8 * scale, base, 0.22) + stroke(x + 0.8 * scale, base - scale, x, base, 0.1); at += 0.85 * scale; }
      if (item.slash) out += item.slash === 'up' ? stroke(x - 0.12, base - 0.95 * scale, at + 0.12, base - 0.05 * scale) : stroke(x - 0.12, base - 0.05 * scale, at + 0.12, base - 0.95 * scale);
      if (item.arc) out += `<path d="M${n(x - 0.05)} ${n(base - 1.08 * scale)}Q${n((x + at) / 2)} ${n(base - 1.6 * scale)} ${n(at + 0.05)} ${n(base - 1.08 * scale)}" fill="none" stroke="currentColor" stroke-width="${n(0.12)}"/>`;
      right = at;
      if (item.sign && item.after) { out += drawSign(at + room); right += room + signWide; } else if (item.sign) { left -= room + signWide; out += drawSign(left); }
    }
    if (item.signAside && !item.aside) {
      const at = item.after ? right - signWide : left;
      out += glyph('fparenL', at - wide('fparenL', scale), base, scale) + glyph('fparenR', at + signWide, base, scale);
    }
    return out + (item.aside ? bracket(left - side, false) + bracket(right + (item.aside === '(' ? 0 : 0.1), true) : '');
  }).join('');
}
// Staff lines, and barlines that run a little past them.
const line = (at, w) => (old ? rect(0, at - HAIR / 2, w, HAIR) : rect(0, at - 0.065, w, 0.13));
const bars = (at) => (old ? rect(at, TOP - 0.12, 0.1, 4.24) : rect(at, TOP, 0.16, 4));

function value(d) {
  const dotted = [24, 12, 6, 3, 1.5, 0.75].includes(d), plain = dotted ? d / 1.5 : d;
  const head = plain >= 16 ? 'longa' : plain >= 8 ? 'breve' : plain >= 4 ? 'whole' : plain === 2 ? 'half' : 'black';
  return { dotted, head: old ? 'm' + head : head, stem: plain < 4, flag: plain === 0.5 ? 'flag8' : plain === 0.25 ? 'flag16' : '' };
}

// A lozenge carries its stem in the middle.
function lozengeStem(x, top, up, flag, head) {
  return glyph((up ? 'mUp' : 'mDown') + flag.replace('flag', ''), x + G[head].w / 2 - 0.05, top + (up ? -0.55 : 0.55));
}
// The choices are written the way d'Anglebert sets out his table of ornaments: each in a bar of its own on one
// staff, with its name underneath. A cell is one such bar, `wide` pixels across.
const CELL = 7.6;                                 // pixels to a staff space, or fewer to keep a tall chord within `tall`
// `chords` are the notes a figure implies, one list for each change of figure. They are lighter than the bass.
export function cell({ step = MIDDLE, dur = 4, alter = null, fig = null, chords = [], above = 1.6, wide, tall = 100, first = false, last = false }, pen = false) {
  old = pen;
  const under = fig === null ? 5.9 : 5.6, height = above + under + (fig === null ? 0 : 3.7), size = Math.min(CELL, tall / height);
  const w = wide / size, { dotted, head, stem, flag } = value(dur), hw = G[head].w, up = step < MIDDLE, top = y(step), signed = alter === null ? 0 : G[sign(alter)].w + 0.35;
  const moving = chords.length > 1, x = moving ? w / 2 - 2.5 : (w - hw - signed - (dotted ? 0.8 : 0)) / 2 + signed;
  let out = '';
  for (let i = 0; i < 5; i += 1) out += line(TOP + i, w);
  out += bars(0) + (first ? bars(0.5) : '') + (last ? bars(w - (old ? 0.1 : 0.16)) : '');
  if (alter !== null) out += glyph(sign(alter), x - signed, top);
  const ledgers = (at, on) => {
    let more = '';
    for (let s = 16; s >= at; s -= 2) more += rect(on - 0.35, y(s) - 0.05, hw + 0.7, 0.1);
    for (let s = 28; s <= at; s += 2) more += rect(on - 0.35, y(s) - 0.05, hw + 0.7, 0.1);
    return more;
  };
  out += glyph(head, x, top) + ledgers(step, x);
  if (stem && old) out += lozengeStem(x, top, up, flag, head);
  else if (stem) {
    const sx = up ? x + 1.06 : x;
    out += up ? rect(sx, top - 3.5, 0.12, 3.33) : rect(sx, top + 0.17, 0.12, 3.33);
    if (flag) out += glyph(flag + (up ? 'u' : 'd'), sx, up ? top - 3.5 : top + 3.5);
  }
  if (dotted) out += glyph('dot', x + hw + 0.4, step % 2 ? top : top - 0.5);
  chords.forEach((notes, i) => {
    let below = i ? -9 : step, aside = false, group = '';
    const on = x + i * 3.9;
    for (const note of notes) {
      aside = note.step - below === 1 && !aside;       // a second stands beside its neighbour
      below = note.step;
      const at = on + (aside ? hw * 0.95 : 0);
      group += `<g data-step="${note.step}" data-pc="${note.pc}">${glyph(head, at, y(note.step))}${ledgers(note.step, at)}${note.given ? '' : glyph(sign(Math.sign(note.alter)), on - G[sign(Math.sign(note.alter))].w * 0.85 - 0.25, y(note.step), 0.85)}</g>`;
    }
    out += `<g data-chord="${i}" opacity=".5">${group}</g>`;
  });
  if (fig !== null) {
    const all = layout(fig) ?? [], scale = all.some((p) => p.items?.length > 2) ? 0.95 : 1.4;
    all.forEach((part, i) => {
      const digits = part.items?.[0], one = digits?.alone ? signWidth(digits.sign, scale) : part.word ? 2.6 * scale / 1.4 : digitWidth(digits?.n ?? 6, scale);
      const at = moving ? x + i * 3.9 + (hw - one) / 2 : (w - one) / 2;
      out += figureStack(part, at, TOP + under, scale);
      const hang = Math.max(0, ...(part.items ?? []).map((p) => (p.sign && !p.alone && !p.after ? signWidth(p.sign, scale) : 0)));
      if (i && !all[i - 1].blank) out += rect(at - hang - (3.9 - one - hang) / 2 - 0.35, TOP + under + 1.2, 0.7, 0.12);
    });
  }
  return `<svg aria-hidden="true" width="${wide}" height="${tall}" viewBox="0 ${n(TOP - above)} ${n(w)} ${n(tall / size)}" fill="currentColor">${out}</svg>`;
}
// The knot after the last double bar, redrawn from page 121 of the same book. One strand and its mirror image.
const KNOT = [[415, 197, 1], [[425, 226, 466, 236, 488, 254, 7], [506, 272, 480, 282, 463, 263, 1.5], [446, 240, 480, 206, 518, 206, 3], [556, 206, 578, 238, 578, 268, 8],
  [578, 302, 545, 329, 508, 329, 1.5], [480, 329, 458, 311, 468, 301, 3], [482, 289, 515, 318, 553, 341, 7], [592, 364, 620, 374, 650, 374, 10], [700, 374, 730, 346, 726, 318, 5], [724, 306, 718, 300, 704, 298, 1]]];
export function flourish(width, pen) {
  old = pen;
  const w = width / SPACE, strand = swelled(...KNOT), size = 1 / 45.5, at = 2.7, mid = at + 4;
  let out = '';
  for (let i = 0; i < 5; i += 1) out += line(TOP + i, w);
  out += rect(at - 2.7, TOP - 0.12, 0.2, 4.24) + bars(at - 1.9) + [0.5, 1.5, 2.5, 3.5].map((d) => glyph('dot', at - 2.32, TOP + d, 0.6)).join('');
  for (const side of [1, -1]) out += `<path transform="scale(${SPACE}) translate(${mid} ${TOP}) scale(${side * size} ${size}) translate(-555 -204)" d="${strand}"/>`;
  return `<svg aria-hidden="true" width="${width}" height="${n(5)}" viewBox="0 ${n(TOP - 0.5)} ${width} ${n(5)}" fill="currentColor">${out}</svg>`;
}

// Brackets and signs after a number need more room between changes.
const gap = (parts) => (parts?.some((p) => p.word || p.items?.some((i) => i.aside || i.signAside || i.after || i.n > 9)) ? 3.6 : 2.5);

// The engraver cut every sign afresh. A piece keeps the same ones for as long as its key, meter and character last.
const varied = (name, piece, place) => {
  let h = place * 7919 + (piece.seed ?? 0);
  for (const c of piece.key + piece.meter) h = (h * 31 + c.charCodeAt(0)) % 1000003;
  return S[name][h % S[name].length];
};
const cut = ({ d }, x, top, scale) => `<path data-cut transform="translate(${n(x)} ${n(top)}) scale(${SPACE * scale})" d="${d}" stroke="currentColor" stroke-width=".04" stroke-linejoin="round"/>`;
const CLEFS = { G: 1.3, F: 1.5 };                 // a little larger than his, to carry the longer staff
const clef = (name, piece, x, line) => cut(varied(name, piece, name === 'G' ? 1 : 2), x, line, CLEFS[name]);
const LONE = { 2: 1.7, 3: 1.25, 6: 1.5 }, STACKED = { 1: 1.45, 2: 1.45 };
// The meter at `x`, around the middle line at `mid`. Gives back the room it took.
function meter(piece, x, mid, place) {
  const alone = METER_SIGNS[piece.meter]?.slice(1), italian = piece.set?.region === 'italian', numbers = piece.meter.split('/');
  const sign = (name, at) => { const v = varied(name, piece, place); return { out: cut(v, at, mid, 1.15), wide: v.w * 1.15 }; };
  if (alone && !(italian && piece.meter === '3/4')) {
    if (alone.startsWith('C')) return sign(alone, x);
    const v = varied(alone, piece, place), k = LONE[alone];
    return { out: cut(v, x, mid - k * (v.top + v.bottom) / 2, k), wide: v.w * k };
  }
  let out = '', left = x;
  // Lully's prints have a lone 3; Corelli's have 3 over 4, and a C before 3/2 and 12/8.
  if (italian && ['3/2', '12/8'].includes(piece.meter)) { const c = sign('C', x); out += c.out; left += c.wide + 0.6; }
  const rows = numbers.map((digits, row) => [...digits].map((c, i) => ({ ...varied(c, piece, place + 3 * row + i), k: STACKED[c] ?? 1.05 })));
  const length = (row) => row.reduce((sum, v) => sum + v.w * v.k + 0.15, -0.15), wide = Math.max(...rows.map(length));
  rows.forEach((row, i) => {
    let at = left + (wide - length(row)) / 2;
    for (const v of row) { out += cut(v, at, mid + (i ? 1.02 : -1.02) - v.k * (v.top + v.bottom) / 2, v.k); at += v.w * v.k + 0.15; }
  });
  return { out, wide: left - x + wide };
}

// ---- a page of music ----
// A system is the player's staff over the bass, with room for figures underneath. Systems stand at least one PITCH apart.
const SMALL = 10 / SPACE, HAND = 2.8, HAND_HEIGHT = 9.6;
const BASS = Math.round(HAND_HEIGHT * SMALL * SPACE) - 22;     // the top of the bass part, below the top of its system
export const PITCH = BASS + Math.round(HEIGHT * SPACE);
export const UNDER = BASS + (TOP + 5.6) * SPACE;         // just below the bass staff
const ROOM = 5;                                   // the last line keeps this much empty staff for the next note

// Clef, signature and, on the first line, the meter. Gives back where the music starts.
function opening(piece, first) {
  const sig = signature(piece.key), way = Math.sign(sig);
  let x = 0.6, out = old ? clef('F', piece, x, STAFF - 1) : glyph('fClef', x, STAFF - 1);
  x += 3.5;
  for (let i = 0; i < Math.abs(sig); i += 1) { out += glyph(sign(way), x, y(SIGNATURE[way][i])); x += old ? G[sign(way)].w + 0.15 : 1.05; }
  if (!first) return { out, x: x + 0.9 };
  x += 0.5;
  const meterAt = x;
  if (old) { const m = meter(piece, x, STAFF, 11); out += m.out; x += m.wide - 0.9; }
  else {
    const numbers = piece.meter.split('/'), wide = Math.max(...numbers.map((c) => c.length));
    numbers.forEach((digits, row) => [...digits].forEach((c, i) => { out += glyph('t' + c, x + (i + (wide - digits.length) / 2) * 1.6, STAFF - 1 + 2 * row); }));
    x += 1.6 * (wide - 1);
  }
  x += 2.4;
  if (outerSigns(piece)) { out += thick(x) + bars(x + 0.9) + colon(x + 1.4); x += 2; }
  return { out, x: x + 1, meterAt };
}
const thick = (at) => rect(at, TOP, 0.5, 4), colon = (at) => glyph('dot', at, STAFF - 0.5) + glyph('dot', at, STAFF + 0.5);

// The whole-piece pass control stays independent of written repeats.
const outerSigns = (piece) => repeats(piece) && !sections(piece).length;
// Place the heavy stroke at the same horizontal position on both staves. At
// a shared boundary the second sign borrows it from the first, unless wrapped.
function repeatSign({ x, start, joined, boundary }, upper = false) {
  const at = x / SPACE / (upper ? SMALL : 1), top = upper ? HAND : TOP;
  const thin = start ? at + 0.9 : at - 0.5, dots = start ? at + 1.4 : at - 1.3;
  let ink = joined ? '' : rect(at, top, 0.5, 4);
  ink += old ? rect(thin, top - 0.12, 0.1, 4.24) : rect(thin, top, 0.16, 4);
  ink += glyph('dot', dots, top + 1.5) + glyph('dot', dots, top + 2.5);
  return `<g data-${upper ? 'hand' : ''}repeat="${start ? 'start' : 'end'}" data-boundary="${boundary}">${ink}</g>`;
}

// The music as a row of parts, each with its natural width: the notes (cut where a barline cuts them), the barlines,
// the sign before a saved last note, and the end.
function partsOf(piece) {
  const sig = signature(piece.key), bar = barLength(piece.meter), last = piece.notes.length - 1;
  const ranges = sections(piece), starts = new Set(ranges.map((s) => s.from)), stops = new Set(ranges.map((s) => s.to));
  const final = piece.finish && (repeats(piece) || upbeat(piece)) && last > 0 ? last : -1, all = [];
  let t = upbeat(piece), accidentals = new Map();
  piece.notes.forEach((note, i) => {
    if (i === final) {
      if (!stops.has(i - 1)) all.push({ kind: 'final', i, wide: 2.4 });
      t = upbeat(piece); accidentals.clear();
    }
    if (starts.has(i)) { all.push({ kind: 'forward', i, wide: 2.9 }); accidentals.clear(); }
    const alter = alterOf(note, sig), { rest } = note;
    let left = note.dur, first = true;
    while (left > 1e-9) {
      // A note longer than its bar is written as tied notes, and a rest that fills its bar is one whole rest.
      const room = bar - (t % bar), fits = Math.min(left, room) + 1e-9, filled = rest && Math.abs(room - bar) < 1e-6 && left > bar - 1e-9;
      const d = filled ? bar : rest ? RESTS.find((p) => p <= fits) : old && SINGLE.includes(left) ? left : PIECES.find((p) => p <= fits);
      const signed = first && !rest && (accidentals.get(note.step) ?? keyAlter(note.step % 7, sig)) !== alter ? sign(alter) : null;
      const lead = !signed ? 0 : old ? G[signed].w + 0.35 : 1.25, figures = first ? layout(note.fig) ?? [] : [];
      all.push({ kind: 'note', i, d, from: note.dur - left, first, filled, signed, lead, wide: lead + (rest ? 2.6 + 1.2 * Math.sqrt(d) : Math.max(2.6 + 2.2 * Math.sqrt(d), figures.length * gap(figures))) });
      if (!rest) accidentals.set(note.step, alter);
      left -= d; t += d; first = false;
      const ends = left <= 1e-9 && (i === last || i === final - 1 || stops.has(i) || starts.has(i + 1));
      if (Math.abs(t / bar - Math.round(t / bar)) < 1e-9 && !ends) { all.push({ kind: 'bar', i, wide: 1.2 }); accidentals = new Map(); }
    }
    if (stops.has(i)) {
      all.push({ kind: 'back', i, wide: starts.has(i + 1) || i === last ? 1.9 : 2.8 });
      accidentals.clear();
    }
  });
  if (!stops.has(last)) all.push({ kind: 'end', i: last, wide: 1.5 });
  return all;
}

// Where to end each line: the cheapest way through the whole piece, counting how far each line has to be stretched.
// Lines end at barlines. Early prints also end them inside a bar when the bar would not fit, and so does this page.
export function breaks(all, measure, starts) {
  const best = all.map(() => null), count = all.length, tail = old ? 1.9 : 0.2;
  const cost = (a, b) => {
    const end = b === count - 1, room = measure - starts[a ? 1 : 0] - (end ? 0 : tail);
    let wide = 0;
    for (let k = a; k <= b; k += 1) wide += all[k].wide;
    if (all[b].kind === 'bar') wide -= 0.9;                        // its barline stands at the margin
    const over = wide + (end ? ROOM : 0) - room;
    if (wide > room && b > a) return 100 + wide - room;             // only when there is no other way
    if (end) return (over > 0 ? 0.3 : 0) + (a && wide < 0.3 * room ? 1.5 : 0);
    const loose = Math.max(0, room / wide - 1), inside = all[b].kind === 'note' && all[b + 1].kind === 'note';
    return 0.4 + 6 * loose ** 2 + (inside ? (old ? 3 : 8) : 0);
  };
  for (let b = 0; b < count; b += 1) {
    // A closing sign travels with its last note, an opening with its first.
    if (all[b].kind === 'forward') continue;
    if (b < count - 1 && all[b + 1].kind !== 'forward' && all[b + 1].kind !== 'note' && !(all[b + 1].kind === 'final' && all[b].kind === 'bar')) continue;
    for (let a = 0; a <= b; a += 1) {
      if (a && !best[a - 1]) continue;
      const total = (a ? best[a - 1].total : 0) + cost(a, b);
      if (total < (best[b]?.total ?? Infinity)) best[b] = { total, a };
    }
  }
  const lines = [];
  for (let b = count - 1; b >= 0; b = best[b].a - 1) lines.unshift([best[b].a, b]);
  return lines;
}

// `width` is the length of a line in pixels. Everything returned is in pixels at full size, from the top of the page.
// Casting off: before anything is set, the size of the staff and the lengths of the lines are chosen so that the piece
// fills its page with whole systems. `tight` breaks lines early, to be spaced out to the margin; `airy` opens up a single line.
export function castOff(piece, wide, high) {
  old = Boolean(piece.old);
  const all = partsOf(piece), starts = [opening(piece, true).x, opening(piece, false).x], put = (a, b) => all.slice(a, b + 1).reduce((sum, p) => sum + p.wide, 0);
  const least = wide < 900 ? 0.6 : 0.48, big = Math.max(1, wide / 1500), sizes = [1.1 * big, 1.2, 1.1, 1.05, 1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.56, 0.52, 0.48];
  let best = { cost: Infinity, zoom: least, tight: 1, airy: 0, systems: 1, pitch: PITCH };
  for (let systems = 1; systems <= 8; systems += 1) for (const zoom of [...sizes, high / (systems * PITCH)]) {
    if (zoom < least || zoom > 1.1 * big || systems * PITCH * zoom > high + 0.5) continue;
    // What is left over goes between the systems.
    const pitch = Math.min(1.3 * PITCH, Math.floor(high / systems / zoom)), blank = 1 - systems * pitch * zoom / high, measure = Math.max(wide / zoom / SPACE, starts[0] + 20);
    const page = 1.2 * Math.max(0, Math.log(0.8 / zoom)) + 0.4 * Math.max(0, Math.log(zoom / 0.9 / big)) + 2 * blank + 0.3 * (pitch / PITCH - 1);
    for (const tight of [1, 0.9, 0.8, 0.7, 0.6, 0.5]) {
      const spans = piece.notes.length ? breaks(all, Math.max(measure * tight, starts[0] + 10), starts) : [[0, 0]], rooms = spans.map((_, i) => measure - starts[i ? 1 : 0] - 2);
      const stretch = spans.slice(0, -1).map(([a, b], i) => rooms[i] / put(a, b)), most = Math.max(1, ...stretch), over = Math.max(...spans.map(([a, b], i) => put(a, b) - rooms[i]));
      if (tight < 1 && (most > 2.1 || over > 0)) continue;
      const airy = spans.length > 1 ? 0 : Math.min(1.4, Math.max(0, 0.85 * rooms[0] / (put(...spans[0]) || 1) - 1)), end = put(...spans.at(-1)) * (stretch.at(-1) ?? 1 + airy) / rooms.at(-1);
      // A line should end with its bar, and the top of the next should show when there are more than fit.
      const more = spans.length > systems, split = spans.slice(0, -1).filter(([, b]) => all[b].kind === 'note').length / spans.length, tucked = more && systems * PITCH * zoom > 0.92 * high ? 0.3 : 0;
      const cost = page + 0.8 * split + tucked + (spans.length > systems ? 1.4 * (1 - systems / spans.length) : 0.8 * (1 - spans.length / systems)) + 0.35 * (most - 1) ** 2 + 0.9 * Math.max(0, 0.65 - end);
      if (cost < best.cost) best = { cost, zoom, tight, airy, systems, pitch: more ? Math.max(PITCH, Math.min(pitch, Math.floor(0.92 * high / systems / zoom))) : pitch };
    }
  }
  return best;
}
export function engrave(piece, { selected, sounding, unreadable, ghost, width: least = 1200, tight = 1, airy = 0, systems = 1, pitch = PITCH }) {
  old = Boolean(piece.old);
  const all = partsOf(piece), first = opening(piece, true), later = opening(piece, false), repeated = outerSigns(piece), sig = signature(piece.key);
  const measure = least / SPACE, spans = piece.notes.length ? breaks(all, measure * tight, [first.x, later.x]) : [[0, 0]];
  const columns = [], lines = [];
  let out = '', before = 0;
  spans.forEach(([a, b], row) => {
    const start = row ? later : first, end = b === all.length - 1, parts = piece.notes.length ? all.slice(a, b + 1) : [];
    const notes = parts.filter((p) => p.kind === 'note'), weigh = (p) => 0.5 + Math.sqrt(p.d), total = notes.reduce((sum, p) => sum + weigh(p), 0);
    const natural = parts.reduce((sum, p) => sum + p.wide, 0) - (parts.at(-1)?.kind === 'bar' ? 0.9 : 0), room = measure - start.x - (old ? 1.9 : 0.2) - natural;
    // Full lines reach the margin. The last keeps the spacing of the one before it, and its empty staff.
    if (!row) before = airy * natural / (total || 1);
    const spread = end ? Math.min(before, Math.max(0, (measure - start.x - natural - ROOM) / (total || 1))) : Math.max(0, room / total);
    before = spread;
    let x = start.x, body = start.out, behind = '', group = '', at = -1, previous = null, done = null;
    const turns = [], barlines = [], close = () => { if (group) body += `<g data-${columns[at]?.line === row ? 'note' : 'more'}="${at}">${group}</g>`; group = ''; };
    if (row && parts[0]?.from > 0) previous = -1;                  // a tie arrives from the line above
    for (const part of parts) {
      if (part.i !== at && part.kind === 'note') { close(); at = part.i; previous = part.from > 0 ? previous : null; }
      if (part.kind === 'forward' || part.kind === 'back') {
        close();
        const start = part.kind === 'forward', joined = start && part !== parts[0] && turns.at(-1)?.boundary === part.i;
        const turn = { start, joined, boundary: start ? part.i : part.i + 1, x: joined ? turns.at(-1).x : n(x + (start ? 0 : 1.3)) };
        turns.push(turn); body += repeatSign(turn); x += part.wide;
      }
      else if (part.kind === 'final') { close(); body += (repeated ? colon(x - 0.6) : '') + bars(x + 0.2) + thick(x + 0.7); barlines.push(n(x + 0.2)); x += part.wide; }
      else if (part.kind === 'bar') { group += bars(x); barlines.push(n(x)); x += part.wide; }
      else if (part.kind === 'end') { close(); done = x + 0.4; x += part.wide; }
      else {
        const note = piece.notes[part.i], { step } = note, up = step < MIDDLE, top = y(step), wide = part.wide + spread * weigh(part), next = x + wide;
        const { dotted, head, stem, flag } = value(part.d);
        if (part.signed) group += glyph(part.signed, x, top);
        const left = x;
        x += part.lead;
        if (part.first) columns[part.i] = { x, left, right: next, line: row, parts: [] };
        columns[part.i].parts.push({ line: row, x, right: next, from: part.from, d: part.d });
        if (part.first === true) columns[part.i].left = left;
        if (note.rest) {
          const name = 'r' + REST_NAMES[part.filled ? 4 : part.d];
          group += glyph(old ? 'm' + name : name, x + 0.2, name === 'rwhole' && !old ? STAFF - 1 : STAFF);
        } else {
          group += glyph(head, x, top);
          const ledger = (s) => rect(x - 0.4, y(s) - (old ? 0.045 : 0.08), G[head].w + 0.8, old ? 0.09 : 0.16);
          for (let s = 16; s >= step; s -= 2) group += ledger(s);
          for (let s = 28; s <= step; s += 2) group += ledger(s);
          if (stem && old) group += lozengeStem(x, top, up, flag, head);
          else if (stem) {
            const tip = up ? Math.min(top - 3.5, STAFF) : Math.max(top + 3.5, STAFF), sx = up ? x + 1.18 - 0.12 : x;
            group += up ? rect(sx, tip, 0.12, top - 0.168 - tip) : rect(sx, top + 0.168, 0.12, tip - top - 0.168);
            if (flag) group += glyph(flag + (up ? 'u' : 'd'), sx, tip);
          }
          if (dotted) group += glyph('dot', x + G[head].w + 0.4, step % 2 ? top : top - 0.5);
          const side = up ? 1 : -1, tie = (from, to) => {
            const ty = top + side * 0.8, m = (from + to) / 2;
            return `<path d="M${n(from)} ${n(ty)}Q${n(m)} ${n(ty + side)} ${n(to)} ${n(ty)}Q${n(m)} ${n(ty + side * 0.75)} ${n(from)} ${n(ty)}"/>`;
          };
          if (previous !== null) group += tie(previous === -1 ? x - 2.2 : previous + 1.2, x - 0.1);
          previous = x;
          if (part.from + part.d < note.dur - 1e-9 && part === notes.at(-1)) group += tie(x + 1.2, measure - 0.4);
        }
        x = next;
      }
    }
    close();
    if (!end && parts.at(-1)?.kind === 'note' && all[b + 1].kind === 'forward') {
      body += bars(x); barlines.push(n(x));
    }
    if (piece.notes.length && end && done !== null) {
      const shut = repeated && !all.some((p) => p.kind === 'final');
      body += (shut ? colon(done - 0.7) : '') + bars(done) + thick(done + 0.5);
      // The custos shows which note comes next: here the first, and at the end of a line the one below.
      if (old && shut && done + 3.5 < measure) body += glyph('custos', done + 1.6, y(piece.notes[0].step ?? MIDDLE), 0.8);
    } else if (piece.notes.length && !end && old) {
      const next = piece.notes[all.slice(b + 1).find((p) => p.kind === 'note').i];
      if (!next.rest) body += glyph('custos', measure - 1.75, y(next.step), 0.8);
    }
    if (ghost?.line === row) body += `<g opacity=".35">${glyph(old ? 'mblack' : 'black', ghost.x / SPACE - 0.59, y(ghost.step))}</g>`;
    for (let i = 0; i < 5; i += 1) body += line(TOP + i, measure);
    lines.push({ turns, barlines, meterAt: row ? null : n(first.meterAt), end: done === null ? null : n(done), behind, body });
  });
  // The rest of the page is ruled and left empty, ready to be written on.
  while (lines.length < systems) {
    const row = lines.length;
    let body = ghost?.line === row ? `<g opacity=".7">${glyph(old ? 'mblack' : 'black', ghost.x / SPACE - 0.59, y(ghost.step))}</g>` : '';
    for (let i = 0; i < 5; i += 1) body += line(TOP + i, measure);
    lines.push({ barlines: [], meterAt: null, end: null, spare: true, behind: '', body });
  }
  columns.forEach((c, i) => {
    const note = piece.notes[i], parts = note.fig ? layout(note.fig) : [], here = c.parts.filter((p) => p.line === c.line).at(-1);
    const width = Math.max(here.right - c.x - 0.8, (parts?.length ?? 0) * gap(parts));
    let more = '';
    // Figures that cannot be read stay as they were typed.
    if (!parts) more += `<text x="${n(c.x + 0.1)}" y="${n(FIGURES)}" font-size="${n(1.3)}">${note.fig}</text>`;
    // Three in a stack are written smaller, to keep clear of the line under the shaded note.
    const stack = Math.max(1, ...(parts ?? []).map((p) => p.items?.length ?? 1)), size = (old ? 1.25 : 1.15) * Math.min(1, 2.4 / stack);
    parts?.forEach((part, k) => {
      const fx = c.x + 0.15 + k * width / parts.length;
      more += figureStack(part, fx, FIGURES - 1.2, size);
      if (k && ![part, parts[k - 1]].some((p) => p.blank || p.hold || p.items?.some((item) => item.hold))) more += rect(fx - 1.35, FIGURES - 0.5, 0.8, 0.13);
    });
    if (more) more = `<g data-fig>${more}</g>`;
    if (unreadable.has(i)) more += `<text x="${n(c.x + 0.1)}" y="${n(FIGURES + 3.2)}" font-size="${n(1.6)}">?</text>`;
    const row = lines[c.line];
    row.body = row.body.replace(`<g data-note="${i}">`, `<g data-note="${i}">${more}`);
    const shade = (color, name) => { row.behind += `<rect ${name}="${i}" x="${n(c.x - 0.9)}" y="0" width="${n(3)}" height="${n(HEIGHT)}" style="fill:var(${color})"/><rect x="${n(c.x - 0.9)}" y="${n(HEIGHT) - 3}" width="${n(3)}" height="3" style="fill:var(--pen)"/>`; };
    if (i === sounding) shade('--sound', 'data-sounding');
    else if (i === selected) shade('--shade', 'data-selected');
  });
  // One line down the left side holds the two staves of a system together.
  const upper = HAND * SMALL - BASS / SPACE, joined = rect(0, upper, old ? 0.1 : 0.16, TOP + 4 - upper);
  out = lines.map(({ behind, body, spare }, row) => `<g ${spare ? 'data-spare opacity=".45"' : `data-line="${row}"`} transform="translate(0 ${row * pitch + BASS})">${behind}${body}${joined}</g>`).join('');
  const px = (c) => ({ ...c, x: n(c.x), left: n(c.left), right: n(c.right), ...(c.parts && { parts: c.parts.map(px) }) });
  return { svg: out, width: n(measure), height: lines.length * pitch, pitch, lines, columns: columns.map(px) };
}
// The line a point on the page is in, and its height within that line's bass part.
export const lineAt = (py, count, pitch) => { const line = Math.min(count - 1, Math.max(0, Math.floor(py / pitch))); return { line, y: py - line * pitch - BASS }; };

export const stepAt = (py) => Math.round(MIDDLE - (py / SPACE - STAFF) * 2);

// The realization goes on a smaller staff above the bass, as editors print theirs. `marks` are the keys the player
// struck: { line, x, to, step, sign } in pixels, with `past` for those of an earlier round.
const TREBLE = { 1: [38, 35, 39, 36, 33, 37, 34], '-1': [34, 37, 33, 36, 32, 35, 31] };
const high = (step) => HAND + 4 - (step - 30) / 2;
export function handStaff(piece, { width, lines, pitch }) {
  old = Boolean(piece.old);
  const sig = signature(piece.key), w = width / SPACE / SMALL, at = (px) => px / SPACE / SMALL;
  return lines.map(({ turns, barlines, meterAt, end, spare }, row) => {
    let out = '', x = at(0.6 * SPACE);
    for (let i = 0; i < 5; i += 1) out += (old ? rect(0, HAND + i - HAIR / 2, w, HAIR) : rect(0, HAND + i - 0.065, w, 0.13));
    if (spare) return `<g opacity=".45" transform="translate(0 ${row * pitch}) scale(${SMALL})">${out}</g>`;
    out += old ? clef('G', piece, x, HAND + 3) : glyph('gClef', x, HAND + 3);
    x = at(4.1 * SPACE);
    for (let i = 0; i < Math.abs(sig); i += 1) { const name = sign(Math.sign(sig)); out += glyph(name, x, high(TREBLE[Math.sign(sig)][i])); x += old ? G[name].w + 0.15 : 1.05; }
    if (old && meterAt !== null) out += meter(piece, at(meterAt), HAND + 2, 23).out;
    for (const turn of turns) out += repeatSign(turn, true);
    for (const px of barlines) out += rect(at(px), HAND, 0.12, 4);
    if (end !== null) out += rect(at(end), HAND, 0.12, 4) + rect(at(end) + 0.55, HAND, 0.5, 4);
    return `<g transform="translate(0 ${row * pitch}) scale(${SMALL})">${out}</g>`;
  }).join('');
}
export function handNotes(piece, marks, pitch) {
  old = Boolean(piece.old);
  const head = old ? 'mblack' : 'black', size = 0.8, wideHead = G[head].w * size;
  return marks.map(({ line: row, x: px, to, step, sign: alter, past, m }) => {
    const x = px / SPACE / SMALL, last = to / SPACE / SMALL, top = high(step);
    let out = glyph(head, x, top, size);
    if (last > x + wideHead + 0.2) out += `<rect x="${n(x + wideHead / 2)}" y="${n(top - 0.1)}" width="${n(last - x - wideHead / 2)}" height="${n(0.2)}" opacity=".45"/>`;
    for (let s = 28; s >= step; s -= 2) out += printed(x - 0.3, high(s) - 0.04, wideHead + 0.6, 0.08);
    for (let s = 40; s <= step; s += 2) out += printed(x - 0.3, high(s) - 0.04, wideHead + 0.6, 0.08);
    if (alter !== null) out += glyph(sign(alter), x - G[sign(alter)].w * 0.7 - 0.2, top, 0.7);
    return `<g transform="translate(0 ${row * pitch}) scale(${SMALL})" data-key="${m}" data-step="${step}"${past ? ' opacity=".28"' : ''}>${out}</g>`;
  }).join('');
}
