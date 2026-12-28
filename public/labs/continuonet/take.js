// A take is what was heard: the keys struck, and when. It is small enough for an address, and plays without the player.
import { midiOf, signature, spell, voicing, write } from './music.js?v=e2d43e880efc';

const STEP = 200;                                  // times are kept to 5 ms
const VERSION = 1, LONGEST = 600, MOST = 6000;     // seconds, and keys struck

// How many of the piece's notes make a round. The last may be saved for the very end.
import { expand, project } from './repeats.js?v=e2d43e880efc';
export const body = (piece) => expand(piece).notes.length - (write(piece).finish ? 1 : 0);

export function pack({ notes, bass, length, rounds }) {
  const out = [VERSION, rounds], put = (v) => { let x = Math.max(0, v); while (x > 127) { out.push((x & 127) | 128); x >>>= 7; } out.push(x); };
  let last = 0;
  const since = (t) => { const at = Math.round(t * STEP), gap = at - last; last = at; return gap; };
  put(bass.length);
  for (const t of bass) put(since(t));
  put(Math.round(length * STEP));
  last = 0;
  for (const [m, on, off, octave] of [...notes].sort((a, b) => a[1] - b[1] || a[0] - b[0])) {
    out.push(m | (octave ? 128 : 0));
    put(since(on));
    put(Math.round(off * STEP) - last);
  }
  let text = '';
  for (const byte of out) text += String.fromCharCode(byte);
  return btoa(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
// The take in an address, or null if there is none that belongs to this piece.
export function unpack(text, piece) {
  if (!text || !piece.notes.length) return null;
  try {
    const data = Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
    let i = 2, at = 0;
    const byte = () => { if (i >= data.length) throw new Error('cut short'); return data[i++]; };
    const get = () => { for (let v = 0, s = 0; s < 28; s += 7) { const b = byte(); v |= (b & 127) << s; if (b < 128) return v; } throw new Error('too large'); };
    const rounds = data[1], count = body(piece), wanted = count * rounds, notes = [];
    if (data[0] !== VERSION || !rounds) return null;
    // The end can be a note of its own. Otherwise it is the piece's first note again, or silence.
    const size = get();
    if (size !== wanted && size !== wanted + 1) return null;
    const bass = Array.from({ length: size }, () => (at += get()) / STEP), length = get() / STEP;
    at = 0;
    while (i < data.length) {
      const key = byte(), m = key & 127, on = at += get(), off = on + get();
      if (m < 30 || m > 90 || off <= on || notes.length >= MOST) return null;
      notes.push([m, on / STEP, off / STEP, key >> 7]);
    }
    if (!notes.length || length > LONGEST || bass.at(-1) >= length || notes.at(-1)[1] > length) return null;
    return { notes, bass, length, rounds };
  } catch { return null; }
}

// A playing that has ended, or was stopped, in rounds that are complete.
export function heard({ notes, bass, rounds, length, now }, stopped) {
  const end = stopped ? rounds.findLast((t) => t <= now) ?? 0 : length, starts = rounds.filter((t) => t < end - 0.01);
  return starts.length ? { notes: [...notes], bass: bass.map(([t]) => t), starts, end } : null;
}
// Its last `count` rounds, as a take.
export function last({ notes, bass, starts, end }, count) {
  const from = starts.at(-count) ?? starts[0], inside = (t) => t >= from - 0.02 && t < end - 0.02;
  return {
    rounds: Math.min(count, starts.length), length: end - from, bass: bass.filter(inside).map((t) => Math.max(0, t - from)),
    notes: notes.filter(([, on]) => inside(on)).map(([m, on, off, octave]) => [m, Math.max(0, on - from), Math.min(off, end) - from, octave]).filter(([, on, off]) => off - on > 0.01),
  };
}
// As many rounds as fit into `most` seconds, and at least one.
export const fitting = ({ starts, end }, most) => Math.max(1, starts.filter((t) => end - t <= most).length);

// ---- the realization, written out as it is played ----
// Each bass note keeps the keys last struck over it, until the bass comes round to it again. `from` is how far the writing has got.
export function strike(written, from, { notes, bass, length, now }, piece) {
  bass = project(bass, piece, from);
  const sig = signature(piece.key);
  let changed = false;
  // A single frame can span several bass changes or even a repeat. Merge by onset.
  const advance = (time) => {
    while (from.bass + 1 < bass.length && bass[from.bass + 1][0] <= time + 0.02) {
      from.bass += 1;
      const [, i] = bass[from.bass], previous = bass[from.bass - 1]?.[1];
      if (i <= previous) {
        for (let j = i; j <= previous; j++) written[j]?.forEach((mark) => { mark.past = true; });
      }
      written[i] = [];
      changed = true;
    }
  };
  // Where a moment falls: in which bass note, and how far through it.
  const place = (t, k) => {
    while (k + 1 < bass.length && bass[k + 1][0] <= t && bass[k + 1][1] > bass[k][1]) k += 1;
    const next = bass[k + 1]?.[0] ?? length;
    return [bass[k][1], Math.min(1, Math.max(0, (t - bass[k][0]) / (next - bass[k][0])))];
  };
  while (from.note < notes.length && notes[from.note][1] <= now) {
    advance(notes[from.note][1]);
    const [m, on, off] = notes[from.note], k = from.bass, i = bass[k]?.[1], under = piece.notes[i];
    from.note += 1;
    if (!under) continue;
    if (!under.rest && m === midiOf(under, sig) && Math.abs(on - bass[k][0]) < 0.03) continue;     // the bass itself
    const known = under.rest ? [] : (voicing(piece.notes, i, sig) ?? []).flat(), { step, alter, given } = spell(m, known, sig);
    const shown = written[i].some((mark) => mark.step === step && mark.alter === alter);
    written[i].push({ m, on: place(on, k), off: place(off, k), step, alter, sign: given || shown ? null : alter });
    changed = true;
  }
  advance(now);
  return changed;
}
// A whole take at once, as it stands when it has ended.
export function inWriting(take, piece) {
  const written = [], from = { bass: -1, note: 0 }, count = body(piece), stay = count * take.rounds;
  const bass = take.bass.map((t, i) => [t, i < stay ? i % count : count]), notes = [...take.notes].sort((a, b) => a[1] - b[1]);
  strike(written, from, { ...take, notes, bass, now: take.length }, piece);
  return written;
}
// Those moments as places on the page, wherever its lines end now. A key held over the end of a line stops at the margin.
export function placed(written, columns, margin) {
  const spot = ([i, share]) => {
    const { parts } = columns[i], at = share * parts.reduce((sum, p) => sum + p.d, 0), p = parts.findLast((q) => q.from <= at + 1e-9);
    return { line: p.line, x: p.x + (at - p.from) / p.d * (p.right - p.x - 8) };
  };
  return written.flat().filter((mark) => mark && columns[mark.on[0]] && columns[mark.off[0]])
    .map((mark) => { const from = spot(mark.on), to = spot(mark.off); return { ...mark, ...from, to: to.line === from.line ? to.x : margin }; });
}
