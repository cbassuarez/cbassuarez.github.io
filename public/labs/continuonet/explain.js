// Says what a figure asks for, over the bass note it stands under, and what to do next on a first visit.
// The order is that of the French tutors of 1689: a plain note has its third, fifth and octave, and a figure changes that.
import { LETTERS, alterOf } from './music.js?v=6670e39ae20f';
import { layout, realize } from './figures.js?v=6670e39ae20f';

const INTERVALS = { 2: 'second', 3: 'third', 4: 'fourth', 5: 'fifth', 6: 'sixth', 7: 'seventh', 8: 'octave', 9: 'ninth' };
const SIGNS = { '#': 'sharp', b: 'flat', n: 'natural' };
const spelled = ({ letter, alter }) => LETTERS[letter] + ['♭♭', '♭', '', '♯', '♯♯'][alter + 2];
const list = (words) => (words.length < 2 ? words.join() : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
const intervals = (notes) => `the ${list(notes.map(({ k }) => INTERVALS[k]))}`;
const both = (notes) => `${intervals(notes)}, ${list(notes.map(spelled))}`;
const down = (a, b) => b.k - a.k, up = (a, b) => a.k - b.k;
const upper = (text) => text[0].toUpperCase() + text.slice(1);
// A figure as it is said in a sentence, from the top down.
const WRITTEN = { '#': '♯', b: '♭', n: '♮', x: '×', bb: '♭♭', '+': '+', '-': '−' };
const pretty = (fig) => layout(fig)[0].items.map(({ n, sign, after, slash, alone, hold }) => {
  const mark = WRITTEN[sign] ?? '';
  return hold ? 'a line' : alone ? mark : `${slash ? 'slashed ' : ''}${after ? '' : mark}${n}${after ? mark : ''}`;
}).join('/');

export function reading(notes, i, sig) {
  const heard = notes.slice(0, i + 1).map((n) => (n.rest ? n : { letter: n.step % 7, alter: alterOf(n, sig), fig: n.fig }));
  return realize(heard, sig)[i];
}

// [what the figure asks for, what goes with it unwritten], or null if it cannot be read.
export function explain(notes, i, sig) {
  const note = notes[i], parts = reading(notes, i, sig);
  if (!parts || parts.error) return null;
  const bass = spelled({ letter: note.step % 7, alter: alterOf(note, sig) }), [first] = parts;
  if (parts.length > 1) return [moving(parts, bass), ''];
  if (first.mode !== 'chord') {
    const what = { solo: 'The bass sounds alone', unison: 'The bass sounds with its octave', tacet: 'The bass sounds without chords' }[first.mode];
    return [what + (note.fig === '0' || note.fig === '1' ? ' on this note.' : ' until the next figure.'), ''];
  }
  if (first.held) return [`The line keeps the chord before it, now over ${bass}.`, ''];
  const chord = [...first.notes].sort(up), named = chord.filter((x) => x.named).sort(down), rest = chord.filter((x) => !x.named), fig = named.length ? pretty(note.fig) : '';
  if (!named.length) return [`A plain ${bass} takes ${intervals(chord).replace('the ', 'its ')}: ${list(chord.map(spelled))}.`, ''];
  if (chord.map(({ k }) => k).join() === '3,5,8' && !named.some((x) => x.marked)) return [`${fig} asks for the chord a plain ${bass} has: ${list(chord.map(spelled))}.`, ''];
  const others = rest.length ? `${upper(both(rest))}, ${rest.length > 1 ? 'go' : 'goes'} with ${named.length > 1 ? 'them' : 'it'}.` : '';
  if (SIGNS[note.fig]) return [`A ${SIGNS[note.fig]} by itself belongs to the third, ${spelled(named[0])}.`, others];
  const [only] = named, replaced = named.length === 1 && { 4: 'third', 6: 'fifth' }[only.k];
  // The sixth stands in the fifth's place and the fourth in the third's, if the rest of the plain chord is still there.
  const instead = replaced && !rest.some(({ k }) => INTERVALS[k] === replaced) && rest.every(({ k }) => [3, 5, 8].includes(k)) ? ` in place of the ${replaced}` : '';
  return [`${fig} asks for ${both(named)}${instead ? ',' : ''}${instead}.`, others];
}
function moving(parts, bass) {
  if (parts.every((p) => p === parts[0])) return `The chord stays while ${bass} holds.`;
  const marks = parts.map(({ notes }) => notes.filter((x) => x.named).sort(down));
  if (parts.length === 2 && parts.every((p) => p.mode === 'chord') && marks.every((m) => m.length)) {
    const same = (a, b) => a.k === b.k && a.alter === b.alter;
    const from = marks[0].filter((a) => !marks[1].some((b) => same(a, b))), to = marks[1].filter((b) => !marks[0].some((a) => same(a, b)));
    if (from.length === 1 && to.length === 1 && from[0].k === to[0].k) return `The ${INTERVALS[to[0].k]} moves from ${spelled(from[0])} to ${spelled(to[0])} while ${bass} holds.`;
    if (from.length && to.length) return `${upper(both(from))}, ${from.length > 1 ? 'move' : 'moves'} to ${both(to)}, while ${bass} holds.`;
  }
  return `The chord changes while ${bass} holds: ${parts.map(({ mode, notes }) => (mode === 'chord' ? [...notes].sort(up).map(spelled).join(' ') : 'the bass alone')).join(', then ')}.`;
}

// The first steps, each until it has been taken once. `keys` is false where there is likely no keyboard.
export const BEGIN = (keys) => (keys ? 'Press a letter from A to G, or click the staff, to write a bass note.' : 'Tap the staff to write a bass note.');
export function next({ figured, several, played }, keys) {
  if (!figured) return keys ? 'Now type 6, or choose a figure below.' : 'Now tap a figure below.';
  if (!several) return keys ? 'Press a letter for the next note.' : 'Tap the staff for the next note.';
  if (!played) return 'Press Play to hear it realized.';
  return '';
}
