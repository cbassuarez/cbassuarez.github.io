// The piece, and the player's text notation for it. Passes is how many times it goes round, 0 for ever.
import { clean, keyAlter, layout, realize, stacks } from './figures.js?v=4e80dcf1b0ec';

export { clean, keyAlter, layout, stacks };
export const LETTERS = 'CDEFGAB';
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
const SIGN = { '-1': 'b', 0: '', 1: '#' };
export const LENGTHS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6];
export const LONG = [8, 16];                       // breve and longa, on the historical staff
export const repeats = (piece) => piece.passes !== 1;
export const KEYS = ['C', 'G', 'D', 'A', 'E', 'F', 'Bb', 'Eb', 'Am', 'Em', 'Bm', 'F#m', 'Dm', 'Gm', 'Cm', 'Fm'];
export const METERS = ['4/4', '2/2', '2/4', '3/4', '3/2', '3/8', '6/8', '6/4', '12/8'];

export function signature(key) {
  const [, letter, sign, minor] = key.match(/^([A-G])([#b]?)(m?)$/);
  return [0, 2, 4, -1, 1, 3, 5][LETTERS.indexOf(letter)] + (sign === '#' ? 7 : sign === 'b' ? -7 : 0) - (minor ? 3 : 0);
}
export const barLength = (meter) => { const [n, d] = meter.split('/').map(Number); return n * 4 / d; };

// A note is { step, acc, dur, fig }: step counts letters from C0, acc is null when the key signature decides.
// A rest is { rest: true, dur, ... } and always has a note somewhere before it.
export const restOf = (dur) => ({ rest: true, step: 22, acc: null, dur, fig: '' });
export const alterOf = (note, sig) => note.acc ?? keyAlter(note.step % 7, sig);
export const midiOf = (note, sig) => NATURAL[note.step % 7] + 12 * (Math.floor(note.step / 7) + 1) + alterOf(note, sig);
export const inRange = (note, sig) => { const m = midiOf(note, sig); return m >= 35 && m <= 64; };
export const nameOf = (note, sig) => LETTERS[note.step % 7] + SIGN[alterOf(note, sig)] + Math.floor(note.step / 7);

const token = (note, sig) => (note.rest ? 'r' : nameOf(note, sig) + (note.fig ? ':' + note.fig : '')) + '*' + note.dur;

export function upbeat(piece) {
  const bar = barLength(piece.meter);
  const body = piece.finish && piece.notes.length > 1 ? piece.notes.slice(0, -1) : piece.notes;
  let time = 0, head = 0;
  for (const n of body) {
    time += n.dur;
    if (!n.barAfter) continue;
    if (!head) head = time;
    if (head >= bar || (time - head) % bar) return 0;
  }
  return head && time >= 2 * bar && !(time % bar) ? bar - head : 0;
}

export function write(piece, start = upbeat(piece)) {
  const sig = signature(piece.key), bar = barLength(piece.meter);
  const final = piece.finish && (start || repeats(piece)) && piece.notes.length > 1;
  const body = final ? piece.notes.slice(0, -1) : piece.notes;
  let t = start, text = '';
  body.forEach((note, i) => {
    if (i) text += Math.abs(t / bar - Math.round(t / bar)) < 1e-9 ? ' | ' : ' ';
    text += token(note, sig);
    t += note.dur;
  });
  return { text, finish: final ? token(piece.notes.at(-1), sig) : null };
}

const read = (notes, sig) => realize(notes.map((n) => (n.rest ? n : { letter: n.step % 7, alter: alterOf(n, sig), fig: n.fig })), sig);

// The player has no rests, no bare bass and fewer figures than the page. A rest is the bass note again, silenced;
// `hands` marks stretches without a chord, as [note, from, to, mode] in fractions of the note; `light` lists the
// changes of figure to leave unadorned. A figure nobody can read goes out as "?", which the player refuses.
export function forPlayer(piece) {
  const silent = [], hands = [], light = [], all = read(piece.notes, signature(piece.key));
  let held, last, slot = 0;
  const notes = piece.notes.map((note, i) => {
    if (note.rest) { silent.push(i); slot += 1; return { ...held, dur: note.dur, fig: last }; }
    held = note;
    const parts = all[i];
    if (parts.error) { slot += 1; last = ''; return { ...note, fig: '?' }; }
    parts.forEach(({ mode, light: easy }, k) => {
      if (mode !== 'chord') hands.push([i, k / parts.length, (k + 1) / parts.length, mode]);
      if (easy) light.push(slot + k);
    });
    slot += parts.length;
    last = parts.at(-1).text === '_' ? '' : parts.at(-1).text;
    return { ...note, fig: parts.length === 1 ? last : parts.map((p) => p.text).join('-') };
  });
  return { ...write({ ...piece, notes }, upbeat(piece)), silent, hands, light };
}

export function parse(text, key) {
  const sig = signature(key);
  const notes = text.replace(/\|/g, ' ').split(/\s+/).filter(Boolean).map((word) => {
    const r = word.match(/^r\*([\d.]+)$/), whole = (d, most) => d >= 0.25 && d <= most && Number.isInteger(d * 4);
    if (r && whole(Number(r[1]), 64)) return restOf(Number(r[1]));
    const m = word.match(/^([A-G])([#b]?)([1-5])(?::([^*]+))?\*([\d.]+)$/);
    if (!m || !whole(Number(m[5]), 16)) throw new Error('Cannot read ' + word);
    const letter = LETTERS.indexOf(m[1]), alter = m[2] === '#' ? 1 : m[2] ? -1 : 0;
    const note = { step: letter + 7 * Number(m[3]), acc: alter === keyAlter(letter, sig) ? null : alter, dur: Number(m[5]), fig: clean(m[4] || '') };
    if (!inRange(note, sig)) throw new Error('Out of range ' + word);
    return note;
  });
  // Keep boundaries with the preceding note so duration edits re-evaluate them.
  let at = 0;
  if (!text.trimStart().startsWith('|')) for (const bar of text.split('|').slice(0, -1)) {
    at += bar.split(/\s+/).filter(Boolean).length;
    if (at && at < notes.length) notes[at - 1].barAfter = true;
  }
  return notes;
}

// The bass doubled comes first, unless its octave is what the figure names.
const place = ({ k, named }) => (k === 8 && !named ? 1 : k);
// Each change of figure over notes[i] as { mode, notes: [{ name, pc }] } from the bass up, or null if it cannot be read.
export function chords(notes, i, sig) {
  const parts = read(notes.slice(0, i + 1), sig)[i];
  return parts.error ? null : parts.map(({ mode, notes: found }) => ({
    mode,
    notes: [...found].sort((a, b) => place(a) - place(b)).map(({ letter, alter }) => ({
      name: LETTERS[letter] + ['♭♭', '♭', '', '♯', '♯♯'][alter + 2], pc: (NATURAL[letter] + alter + 12) % 12,
    })),
  }));
}
// The same chords on the staff: { step, alter, pc } for each note, counted up from the bass.
export function voicing(notes, i, sig) {
  const parts = read(notes.slice(0, i + 1), sig)[i], { step } = notes[i];
  return parts.error ? null : parts.map(({ notes: found }) => found.map(({ k, letter, alter }) => ({
    step: step + k - 1, alter, pc: (NATURAL[letter] + alter + 12) % 12, given: alter === keyAlter(letter, sig),
  })).sort((a, b) => a.step - b.step));
}

// How to write a key the player struck: as the chord spells it, as the signature does, or else as the nearest
// neighbour on the line of fifths. `known` is what voicing() gives for the bass note underneath.
export function spell(midi, known, sig) {
  const pc = midi % 12, at = (letter, alter) => ({ step: letter + 7 * ((midi - alter - NATURAL[letter]) / 12 - 1), alter, given: alter === keyAlter(letter, sig) });
  const named = known.find((k) => k.pc === pc);
  if (named) return at(named.step % 7, named.alter);
  let best = null, least = Infinity;
  for (let letter = 0; letter < 7; letter += 1) for (const alter of [-1, 0, 1]) {
    if ((NATURAL[letter] + alter + 12) % 12 !== pc) continue;
    const fifths = [0, 2, 4, -1, 1, 3, 5][letter] + 7 * alter, far = alter === keyAlter(letter, sig) ? 0 : Math.abs(fifths - sig - 2.5);
    if (far < least) { least = far; best = at(letter, alter); }
  }
  return best;
}
