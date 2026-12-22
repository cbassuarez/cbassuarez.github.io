// What ContinuoNet's page does before it calls the player, for the SSH server. The reading of the bass, the figures,
// the kind of piece and its tempo all come from the page's own modules. scripts/build-continuonet.sh bundles this.
import { REGIONS, characterOf, genreName } from '../../public/labs/continuonet/character.js';
import { KEYS, METERS, forPlayer, midiOf, nameOf, parse, signature } from '../../public/labs/continuonet/music.js';
import { PRESETS } from '../../public/labs/continuonet/presets.js';

const ALL = Object.values(PRESETS).flat();
export const keys = KEYS, meters = METERS;
export const presets = () => JSON.stringify(ALL.map(({ name, by, k, m }) => ({ name, by, key: k, meter: m })));

// Typing is freer than the page's notation: no length means one quarter, and no octave means the nearest one.
function spellOut(text, key) {
  const sig = signature(key);
  let near = 48;
  return text.replace(/\|/g, ' ').split(/\s+/).filter(Boolean).map((word) => {
    if (/^r(\*[\d.]+)?$/i.test(word)) return 'r*' + (word.split('*')[1] ?? 1);
    const m = word.match(/^([A-Ga-g])([#b]?)([1-5]?)(?::([^*]+))?(?:\*([\d.]+))?$/);
    if (!m) throw new Error(`Can’t read “${word.slice(0, 24)}”. Write a note like G2, or G2:6 with a figure.`);
    const spelled = (octave) => `${m[1].toUpperCase()}${m[2]}${octave}${m[4] ? ':' + m[4] : ''}*${m[5] ?? 1}`;
    const found = (m[3] ? [m[3]] : [1, 2, 3, 4]).flatMap((octave) => {
      try { const [note] = parse(spelled(octave), key); return [[Math.abs(midiOf(note, sig) - near), octave, midiOf(note, sig)]]; }
      catch (error) { if (m[3]) throw new Error(/^Out/.test(error.message) ? `“${word}” is outside the bass, which runs from B1 to E4.` : `Can’t read “${word.slice(0, 24)}”.`); return []; }
    }).sort((a, b) => a[0] - b[0])[0];
    if (!found) throw new Error(`Can’t read “${word.slice(0, 24)}”. A length is a number of quarter notes, such as G2*2.`);
    near = found[2];
    return spelled(found[1]);
  }).join(' ');
}

export function plan(request) {
  const { preset, text, instrument, seed, most } = JSON.parse(request);
  let { key, meter, rounds } = JSON.parse(request);
  const from = preset && ALL.find((p) => p.name.toLowerCase() === preset.toLowerCase());
  if (preset && !from) throw new Error(`There is no bass called “${preset.slice(0, 40)}”.`);
  if (from) { key = from.k; meter = from.m; rounds = from.n ?? rounds; }
  if (!KEYS.includes(key)) throw new Error(`The keys are ${KEYS.join(', ')}.`);
  if (!METERS.includes(meter)) throw new Error(`The meters are ${METERS.join(', ')}.`);
  const notes = parse(from ? from.b : spellOut(text ?? '', key), key);
  if (!notes.length) throw new Error('Write at least one bass note.');
  if (notes[0].rest) throw new Error('Begin with a note, not a rest.');
  if (notes.length > 96) throw new Error('That is more than 96 bass notes. Try a shorter bass here, or the web page.');
  const set = {};
  if (from?.g) set.genre = from.g;
  if (from?.r) set.region = from.r;
  if (from?.q) set.bpm = from.q;
  const last = from?.f ? parse(from.f, key) : [];
  const make = (passes) => ({ key, meter, passes, finish: last.length > 0 && passes > 1, notes: passes > 1 ? [...notes, ...last] : notes, seed, instrument, set, ornaments: true });
  // As many rounds as fit the time there is, and never fewer than one.
  const { bpm } = characterOf(make(rounds)), round = notes.reduce((sum, n) => sum + n.dur, 0) * 60 / bpm;
  rounds = Math.max(1, Math.min(rounds, Math.floor(most / round)));
  const piece = make(rounds), character = characterOf(piece), sig = signature(key), [top, bottom] = meter.split('/').map(Number);
  const { text: bass, finish, silent, hands, light } = forPlayer(piece);
  const config = {
    text: bass, key, meter: bottom === 4 && top < 5 ? top : meter, passes: rounds, seed, tries: 4, silent, instrument,
    bpm: character.bpm, timing: character.timing, closing: character.closing, school: REGIONS[character.region].school, florid: character.florid,
  };
  if (finish) config.finish = finish;
  if (hands.length) config.hands = hands;
  if (light.length) config.light = light;
  return JSON.stringify({
    config, rounds, key, meter, bpm: character.bpm, count: notes.length, name: from?.name ?? '', by: from?.by ?? '',
    genre: genreName(character.genre, character.region), region: REGIONS[character.region].label,
    labels: piece.notes.map((n) => (n.rest ? { name: 'rest', fig: '' } : { name: nameOf(n, sig), fig: n.fig })),
  });
}
