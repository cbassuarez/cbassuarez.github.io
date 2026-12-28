// The piece, kept in the address.
import { decode, encode, sections } from './repeats.js?v=1a07b437a9e7';
import { KEYS, METERS, parse, write } from './music.js?v=1a07b437a9e7';
import { CLOSING, FLORID, GENRES, REGIONS, TIMING } from './character.js?v=1a07b437a9e7';

const START = { k: 'C', m: '4/4', n: '0', s: '71102', b: '', f: '' };           // an empty staff
export const CHOICES = { genre: GENRES, region: REGIONS, florid: FLORID, timing: TIMING, closing: CLOSING };
const SHORT = { genre: 'g', region: 'r', florid: 'e', timing: 't', closing: 'c' };
function chosen(params) {
  const set = {};
  for (const [id, choices] of Object.entries(CHOICES)) {
    const v = params.get(SHORT[id]);
    if (v !== null && Object.hasOwn(choices, v)) set[id] = id === 'florid' ? Number(v) : v;
  }
  const q = Math.round(Number(params.get('q')));
  if (q >= 30 && q <= 200) set.bpm = q;
  return set;
}
export function open(params) {
  const get = (k) => params.get(k) ?? START[k];
  const whole = (k, low, high) => Math.min(high, Math.max(low, Number.isFinite(Number(get(k))) ? Math.round(Number(get(k))) : Number(START[k])));
  const key = KEYS.includes(get('k')) ? get('k') : START.k;
  const finish = params.get('f') ?? (params.has('b') ? '' : START.f);
  const piece = {
    key, meter: METERS.includes(get('m')) ? get('m') : START.m, passes: whole('n', 0, 8),
    seed: whole('s', 1, 999999), notes: [...parse(get('b'), key), ...parse(finish, key)], finish: Boolean(finish),
    // A link to a bass that names no instrument was made when the harpsichord went without saying.
    instrument: params.get('i') === 'harpsichord' || (params.has('b') && params.get('i') !== 'organ') ? 'harpsichord' : 'organ', ornaments: params.get('o') !== '0', old: params.get('h') !== '0', set: chosen(params),
  };
  if (params.has('z')) piece.sections = decode(piece, params.get('z'));
  return piece;
}
export function address(piece) {
  const { text, finish } = write(piece);
  const params = new URLSearchParams({ k: piece.key, m: piece.meter, n: piece.passes, s: piece.seed, b: text });
  if (finish) params.set('f', finish);
  if (sections(piece).length) params.set('z', encode(piece.sections));
  params.set('i', piece.instrument);
  if (!piece.ornaments) params.set('o', '0');
  if (!piece.old) params.set('h', '0');
  if (piece.set.bpm) params.set('q', piece.set.bpm);
  for (const [id, key] of Object.entries(SHORT)) if (id in piece.set) params.set(key, piece.set[id]);
  return params;
}
