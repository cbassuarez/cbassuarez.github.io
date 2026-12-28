// What kind of piece is this? Guessed from the bass, its figures and the seed. Any answer can be set by hand.
// The weights and tempo ranges are editorial. The tempos are for listening: well under the pendulum marks of the 1700s.
import { alterOf, barLength, upbeat, midiOf, repeats, signature, stacks } from './music.js?v=e2d43e880efc';

// byHand: too close to another genre to tell from a bass, so it is only ever chosen, never guessed.
// names: French, Italian, Spanish. tempo: quarters per minute for each meter the genre is usually in.
export const GENRES = {
  air: { names: ['air', 'aria', 'tono'], florid: 0.5, tempo: { '4/4': [54, 68], '3/4': [60, 76], '2/4': [50, 64], '2/2': [66, 84], '3/2': [84, 104], '3/8': [58, 74], '6/8': [64, 82], '6/4': [76, 96], '12/8': [56, 72] } },
  allemande: { names: ['allemande', 'allemanda', 'alemana'], florid: 0.75, tempo: { '4/4': [50, 62], '2/2': [64, 78] } },
  bourree: { byHand: true, names: ['bourrée', 'borea', 'borea'], florid: 0.25, tempo: { '2/2': [112, 130], '4/4': [112, 130], '2/4': [60, 72] } },
  canarie: { byHand: true, names: ['canarie', 'canario', 'canario'], florid: 0.25, tempo: { '3/4': [108, 126], '3/8': [86, 102], '6/8': [86, 102] } },
  chaconne: { names: ['chaconne', 'ciaccona', 'chacona'], florid: 0.75, tempo: { '3/4': [80, 98], '3/2': [120, 144], '4/4': [46, 58] } },
  courante: { names: ['courante', 'corrente', 'corriente'], florid: 0.5, tempo: { '3/2': [96, 116], '3/4': [90, 108] } },
  folia: { names: ['folie', 'follia', 'folía'], florid: 0.75, tempo: { '3/4': [58, 72], '3/2': [92, 112] } },
  gaillarde: { byHand: true, names: ['gaillarde', 'gagliarda', 'gallarda'], florid: 0.5, tempo: { '3/2': [104, 126], '3/4': [72, 90] } },
  gavotte: { names: ['gavotte', 'gavotta', 'gavota'], florid: 0.25, tempo: { '2/2': [84, 102], '4/4': [84, 102], '2/4': [54, 66] } },
  gigue: { names: ['gigue', 'giga', 'giga'], florid: 0.25, tempo: { '6/8': [82, 100], '6/4': [116, 138], '12/8': [82, 100], '4/4': [88, 106] } },
  loure: { byHand: true, names: ['loure', 'loure', 'loure'], florid: 0.75, tempo: { '6/4': [62, 78] } },
  marche: { byHand: true, names: ['marche', 'marcia', 'marcha'], florid: 0.25, tempo: { '2/2': [84, 100], '4/4': [72, 88] } },
  menuet: { names: ['menuet', 'minuetto', 'minueto'], florid: 0.25, tempo: { '3/4': [90, 108] } },
  passacaille: { names: ['passacaille', 'passacaglia', 'pasacalle'], florid: 0.75, tempo: { '3/4': [60, 74], '3/2': [84, 102] } },
  passepied: { names: ['passepied', 'passepied', 'paspié'], florid: 0.25, tempo: { '3/8': [62, 76] } },
  pavane: { byHand: true, names: ['pavane', 'pavana', 'pavana'], florid: 0.5, tempo: { '2/2': [54, 68], '4/4': [54, 68] } },
  rigaudon: { byHand: true, names: ['rigaudon', 'rigaudon', 'rigodón'], florid: 0.25, tempo: { '2/2': [112, 130], '4/4': [112, 130], '2/4': [60, 72] } },
  sarabande: { names: ['sarabande', 'sarabanda', 'zarabanda'], florid: 0.75, tempo: { '3/4': [46, 58], '3/2': [70, 86] } },
  sicilienne: { byHand: true, names: ['sicilienne', 'siciliana', 'siciliana'], florid: 0.5, tempo: { '12/8': [44, 54], '6/8': [44, 54] } },
  toccata: { names: ['toccata', 'toccata', 'tiento'], florid: 1, tempo: { '4/4': [46, 60], '2/2': [54, 70] } },
};
// Only the practices the player has been given. Add a row when it learns another.
export const REGIONS = {
  french: { label: 'French', school: 'couperin', timing: 'auto', names: 0 },
  italian: { label: 'Italian (around 1600)', school: 'diruta', timing: 'micro', names: 1 },
  spanish: { label: 'Spanish (1500s)', school: 'santamaria', timing: 'micro', names: 2 },
  mixed: { label: 'Mixed', school: 'continuo', timing: 'auto', names: 0 },
};
export const FLORID = { 0.25: 'sparse', 0.5: 'moderate', 0.75: 'rich', 1: 'florid' };
export const TIMING = { micro: 'even', inegal: 'unequal', auto: 'player decides' };
export const CLOSING = { key: 'as in the key', italian: 'major third', open: 'no third' };
export const genreName = (genre, region) => GENRES[genre].names[REGIONS[region].names];

// A fixed draw for each question, so one answer never disturbs another.
function draw(seed, question) {
  let h = seed ^ 0x9e3779b9;
  for (const c of question) h = Math.imul(h ^ c.charCodeAt(0), 0x5bd1e995) ^ (h >>> 13);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32;
}
// The strongest reading usually wins; close ones can trade places from seed to seed.
function choose(scores, seed, question) {
  const noisy = Object.entries(scores).map(([k, v]) => [k, v - 0.45 * Math.log(-Math.log(0.001 + 0.998 * draw(seed, question + k)))]);
  return noisy.sort((a, b) => b[1] - a[1])[0][0];
}

function hear(piece) {
  const sig = signature(piece.key), minor = piece.key.endsWith('m'), bar = barLength(piece.meter);
  const tonic = ((7 * sig + (minor ? 9 : 0)) % 12 + 12) % 12;
  const repeated = repeats(piece);
  // A rest counts as part of the note before it.
  const body = (repeated && piece.finish && piece.notes.length > 1 ? piece.notes.slice(0, -1) : piece.notes).reduce(
    (all, n) => (n.rest && all.length ? [...all.slice(0, -1), { ...all.at(-1), dur: all.at(-1).dur + n.dur }] : [...all, n]), []);
  const length = body.reduce((sum, n) => sum + n.dur, 0), figures = body.flatMap((n) => stacks(n.fig));
  let t = upbeat(piece);
  let first = 0, second = 0;                          // bars leaning on the first or the second of three beats
  const strong = [];                                  // degrees on the barlines
  for (const n of body) {
    const beat = 3 * (t / bar - Math.floor(t / bar + 1e-9)), long = Math.abs(3 * n.dur / bar - 2) < 1e-9;
    if (Math.abs(beat) < 1e-9) { strong.push((midiOf(n, sig) - tonic + 120) % 12); if (long) first += 1; }
    if (Math.abs(beat - 1) < 1e-9 && long) second += 1;
    t += n.dur;
  }
  const degrees = body.map((n) => (midiOf(n, sig) - tonic + 120) % 12);
  const starts = (line, ...patterns) => patterns.some((p) => p.every((d, i) => line[i] === d));
  const falls = [[0, 10, 8, 7], [0, 11, 10, 9], [0, 11, 9, 7], [0, 10, 9, 7]];
  return {
    minor, repeated, first, second, bars: length / bar, mean: length / Math.max(1, body.length), shortest: Math.min(4, ...body.map((n) => n.dur / Math.max(1, stacks(n.fig).length))),
    ground: repeated && length / bar <= 8.01,
    fall: starts(strong, ...falls) || starts(degrees, ...falls),
    folia: starts(strong, [0, 7, 0, 10, 3], [0, 7, 0, 10, 3, 10]) || starts(degrees, [0, 7, 0, 10, 3]),
    dissonant: figures.filter((s) => s.some(([n]) => [2, 7, 9].includes(n))).length / Math.max(1, body.length),
    raised: figures.filter((s) => s.length === 1 && s[0][0] === 3 && s[0][1]).length / Math.max(1, body.length),
    chromatic: body.filter((n) => n.acc !== null && alterOf(n, sig)).length / Math.max(1, body.length),
  };
}

function guessGenre(piece, h) {
  const triple = ['3/4', '3/2', '3/8'].includes(piece.meter), scores = {};
  for (const [id, g] of Object.entries(GENRES)) if (g.tempo[piece.meter] && !g.byHand) scores[id] = 0;
  const add = (id, v) => { if (id in scores) scores[id] += v; };
  add('air', 0.4);
  if (triple) {
    add('chaconne', h.ground ? (h.minor ? 0.8 : 2.6) : -1.5);
    add('passacaille', h.ground ? (h.minor ? 2.6 : 0.8) : -1.5);
    if (h.fall) { add('passacaille', h.minor ? 1.6 : 0.6); add('chaconne', h.minor ? 0.2 : 1.6); }
    add('passepied', 2);
    add('folia', h.folia ? 6 : -4);
    add('sarabande', (h.mean >= 1.4 ? 1.2 : 0.2) + (h.second ? 2 : 0));
    add('menuet', (h.mean >= 1.4 ? 0.4 : 1.2) + (h.first > h.second ? 2 : 0));
    add('courante', h.mean < 1.2 || piece.meter === '3/2' ? 1 : -0.4);
  } else {
    add('toccata', h.mean >= 3 ? 3 : h.mean >= 2 ? 0.6 : -1.5);
    if (h.chromatic + h.dissonant > 0.6) add('toccata', 0.8);
    add('allemande', h.mean <= 1.5 ? 1.4 : 0.4);
    add('gavotte', piece.meter === '4/4' ? -0.6 : 1.6);
    add('gigue', piece.meter === '4/4' ? -2 : 3);
  }
  return choose(scores, piece.seed, 'genre');
}
function guessRegion(piece, h, genre) {
  const scores = { french: 1, italian: 0.6, spanish: -0.4, mixed: 0.4 };
  if (genre === 'toccata') scores.italian += 1.6;
  if (genre === 'folia') scores.spanish += 1.6;
  if (['menuet', 'gavotte', 'sarabande', 'passacaille'].includes(genre)) scores.french += 1;
  scores.italian += Math.min(1, 3 * h.raised);        // bare accidentals and little else
  scores.french += Math.min(1, 1.5 * h.dissonant);    // sevenths, ninths and seconds
  return choose(scores, piece.seed, 'region');
}

// piece.set holds what was chosen by hand. Everything else comes from the music.
export function characterOf(piece) {
  const h = hear(piece), set = piece.set, guess = {};
  guess.genre = guessGenre(piece, h);
  const genre = set.genre ?? guess.genre;
  guess.region = guessRegion(piece, h, genre);
  const region = set.region ?? guess.region, g = GENRES[genre];
  const [low, high] = g.tempo[piece.meter] ?? Object.values(g.tempo)[0];
  // Leave the hands time for the shortest bass note or change of figure.
  guess.bpm = Math.round(Math.max(30, Math.min(low + (high - low) * draw(piece.seed, 'tempo'), 60 * h.shortest / 0.17)));
  const bpm = set.bpm ?? guess.bpm;
  const amount = g.florid + (region === 'french' ? 0.1 : 0) + (bpm < low * 0.9 ? 0.2 : bpm > high * 1.1 ? -0.2 : 0) + 0.3 * (draw(piece.seed, 'florid') - 0.5);
  guess.florid = Math.min(1, Math.max(0.25, Math.round(amount * 4) / 4));
  guess.timing = REGIONS[region].timing;
  guess.closing = region === 'italian' && h.minor ? 'italian' : 'key';
  return { guess, ...guess, ...set };
}
