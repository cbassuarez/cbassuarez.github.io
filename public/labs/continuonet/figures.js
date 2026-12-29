// Reads thoroughbass figures as written and works out the notes they ask for over a bass, in any key signature.
// The player knows fewer spellings than the sources do, so realize() also restates each chord in its terms.
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
const SHARPS = [3, 0, 4, 1, 5, 2, 6];              // F C G D A E B as letter indices
const mod = (a, n) => ((a % n) + n) % n;
export function keyAlter(letter, sig) {
  return sig > 0 && SHARPS.slice(0, sig).includes(letter) ? 1
    : sig < 0 && SHARPS.slice(sig).includes(letter) ? -1 : 0;
}

// ---- spelling ----
const WORDS = { ts: 't.s.', tastosolo: 't.s.', unis: 'unis.', unisono: 'unis.', allunisono: 'unis.', sa: 's.a.', senzaaccompagnamento: 's.a.' };
const MODES = { 't.s.': 'solo', 'unis.': 'unison', 's.a.': 'tacet' };

// One spelling for each sign, safe inside the page's address: no spaces, bars, colons or asterisks.
export function clean(fig) {
  const letters = fig.toLowerCase().replace(/[^a-z]/g, '');
  if (!/[\d#♯♭♮]/.test(fig) && letters) {
    if (WORDS[letters]) return WORDS[letters];
    if (!/^[bnx]+$/.test(letters) && Object.keys(WORDS).some((w) => w.startsWith(letters))) return letters;
  }
  return fig.trim()
    .replace(/𝄪|×/gu, 'x').replace(/𝄫/gu, 'bb').replace(/♯/g, '#').replace(/♭/g, 'b').replace(/♮/g, 'n').replace(/−/g, '-')
    .replace(/[⌢⁀^]/g, '⌒').replace(/\*/g, '+').replace(/[A-WYZ]/g, (c) => c.toLowerCase())
    // A line between two figures joins them. Anywhere else it holds the harmony.
    .replace(/\s*(?:-{3,}|[–—―→])\s*/g, (m, at, all) => (at > 0 && !/[([/_-]$/.test(all.slice(0, at)) && /^[^)\]/_-]/.test(all.slice(at + m.length)) ? '-' : '_'))
    .replace(/\s*([-_])\s*/g, '$1').replace(/([([])\s+/g, '$1').replace(/\s+([)\]])/g, '$1')
    // "6/ 4" is a slashed 6 over a 4, "6 / 4" and "6 4" a plain one.
    .replace(/(\d)\/\s+(?=[^\s/])/g, '$1//').replace(/\s*\/\s*/g, '/').replace(/\s+/g, '/')
    .replace(/[^0-9#bnxX+\-/\\⌒()[\]_]/g, '');
}

// ---- reading ----
const TOKEN = /1[0-5]|[0-9X]|##|bb|[#bnx+\-/\\⌒()[\]_]/g;
const SIGNS = ['#', 'b', 'n', 'x', '##', 'bb', '+'];
const isNumber = (t) => /^(\d+|X)$/.test(t ?? '');
const fail = (why) => { throw new Error(why); };

// Which sign belongs to which number, for one run such as 6#4 or #64.
function bind(run) {
  const out = [], number = (i) => run[i] && run[i].n !== undefined;
  const after = number(0) && !number(run.length - 1);            // 6#, 6#4#: this writer puts signs after
  const give = (item, sign) => { if (item.sign) fail('two signs on one figure'); item.sign = sign.sign; if (sign.after) item.after = true; if (sign.aside) item.signAside = sign.aside; };
  let waiting = null;
  run.forEach((item, i) => {
    if (item.n !== undefined) {
      if (waiting) { give(item, waiting); waiting = null; }
      out.push(item);
      return;
    }
    if (waiting) { out.push(alone(waiting)); waiting = null; }
    // The French plus follows its number, as in 4+2.
    if (number(i - 1) && !run[i - 1].sign && (after || (item.sign === '+' && number(0)))) give(run[i - 1], { ...item, after: true });
    else waiting = item;
  });
  if (waiting) out.push(alone(waiting));
  return out;
}
const alone = ({ sign, aside }) => ({ n: 3, sign, alone: true, ...(aside && { aside }) });

// { mode } for a direction in words, or { parts }: one per change over the held bass.
// A part is { hold }, { mode } or { items }, an item { n, sign, after, slash, arc, aside, alone } or { hold }.
export function parse(fig) {
  const text = clean(fig);
  if (!text) return { parts: [] };
  if (MODES[text]) return { word: text, mode: MODES[text], parts: [{ mode: MODES[text], word: text }] };
  if (/[a-z]/.test(text.replace(/[bnx]/g, ''))) fail('not a direction');
  if (text === '-') return { parts: [{ hold: true }] };
  const tokens = text.match(TOKEN) ?? [], parts = [];
  // [] before a change leaves the first subdivision unfigured.
  if (text.startsWith('[]-')) {
    tokens.splice(0, 3);
    if (!tokens.length) fail('missing change after blank');
    parts.push({ blank: true, items: [] });
  }
  let items = [], run = [], aside = null, slashed = false;          // slashed: a separator has just been read
  const endRun = () => { items.push(...bind(run)); run = []; };
  const endPart = () => {
    endRun();
    if (slashed || !items.length) fail('nothing beside a divider');
    parts.push({ items });
    items = [];
  };
  tokens.forEach((t, i) => {
    const before = tokens[i - 1], next = tokens[i + 1], last = run.at(-1), opens = before === undefined || ['-', '/', '(', '['].includes(before);
    const wasSlashed = slashed;
    slashed = false;
    if (isNumber(t)) run.push({ n: t === 'X' ? 10 : Number(t), ...(t === 'X' && { roman: true }), ...(aside && { aside }) });
    else if (SIGNS.includes(t)) run.push({ sign: t === '##' ? 'x' : t, ...(aside && { aside }) });
    else if (t === '\\' || t === '⌒') {
      if (last?.n === undefined) fail('a stroke needs a number');
      if (t === '⌒') last.arc = true; else last.slash = 'up';
    } else if (t === '(' || t === '[') {
      if (aside || next === ')' || next === ']') fail('brackets do not match');
      aside = t; slashed = wasSlashed;
    } else if (t === ')' || t === ']') {
      if (aside !== (t === ')' ? '(' : '[')) fail('brackets do not match');
      aside = null; slashed = wasSlashed;
    } else if (t === '/') {
      const ends = next === undefined || ['/', '-', ')', ']', '⌒'].includes(next);
      if (ends && last?.n !== undefined && !last.slash) last.slash = 'through';
      else { endRun(); if (wasSlashed || !items.length) fail('nothing above a divider'); slashed = true; }
    } else if (t === '_') {
      if (before === '/' || next === '/') { endRun(); items.push({ hold: true }); }
      else { if (run.length || items.length) endPart(); parts.push({ hold: true, ...(aside && { aside }) }); }
    } else if (t === '-') {
      const lowers = last?.n !== undefined && !last.sign && before !== ')' && before !== ']' && (next === undefined || ['/', ')', ']'].includes(next));
      if (opens && (isNumber(next))) run.push({ sign: '-', ...(aside && { aside }) });
      else if (lowers) { last.sign = '-'; last.after = true; }
      else if (before === '_' || next === '_') { if (run.length || items.length) endPart(); } // the line itself divides
      else if (['(', '['].includes(before) || next === undefined) { if (run.length || items.length) endPart(); parts.push({ hold: true }); }
      else endPart();
      slashed = wasSlashed && opens;
    }
  });
  if (aside) fail('brackets do not match');
  if (run.length || items.length || slashed) endPart();
  for (const part of parts) {
    if (part.blank || part.hold) continue;
    if (part.items.every((x) => x.hold)) { delete part.items; part.hold = true; continue; }
    const only = part.items.length === 1 && !part.items[0].sign && !part.items[0].slash ? part.items[0].n : null;
    if (only === 0 || only === 1) { part.mode = only ? 'unison' : 'solo'; continue; }
    if (part.items.some((x) => x.n === 0)) fail('0 stands alone');
    const numbers = part.items.filter((x) => !x.hold).map((x) => reduce(x.n));
    if (new Set(numbers).size < numbers.length) fail('the same interval twice');
  }
  return { parts };
}
// Compound intervals fall within the octave. The ninth keeps its name, since it is treated differently from a second.
const reduce = (n) => (n === 1 ? 8 : n > 9 ? n - 7 : n);

// The parts of a figure for drawing, or null if it cannot be read.
export function layout(fig) { try { return parse(fig).parts; } catch { return null; } }
// Per change, [[interval, sign], ...] from the top down.
export function stacks(fig) {
  return (layout(fig) ?? []).map(({ items = [], mode }) => (mode ? [] : items.filter((x) => !x.hold)
    .map((x) => [reduce(x.n), x.sign ?? (x.slash ? '/' : '')]).sort((a, b) => b[0] - a[0])));
}

// ---- sounding ----
const AUGMENTED = { 2: 3, 3: 5, 4: 6, 5: 8, 6: 10, 7: 12, 8: 13, 9: 3 }, DIMINISHED = { 2: 0, 3: 2, 4: 4, 5: 6, 6: 7, 7: 9, 8: 11, 9: 0 };

// `bass` is { letter, alter }. Returns the alteration of the note k steps above it.
function altered(k, { sign, slash }, bass, sig) {
  const letter = mod(bass.letter + k - 1, 7), own = k === 8 ? bass.alter : keyAlter(letter, sig);
  const size = (alter) => mod(NATURAL[letter] - NATURAL[bass.letter], 12) + (k === 8 ? 12 : 0) + alter - bass.alter;
  // A step from the signature's own note, unless that already is the augmented or diminished interval.
  const raised = size(own) < AUGMENTED[k] ? own + 1 : own, lowered = size(own) > DIMINISHED[k] ? own - 1 : own;
  switch (sign) {
    case '#': return own < 0 ? 0 : 1;               // a sharp on a flattened note makes it natural
    case 'b': return own > 0 ? 0 : -1;
    case 'n': return 0;
    case 'x': return 2;
    case 'bb': return -2;
    case '+': return raised;
    case '-': return lowered;
    default:
  }
  if (slash === 'up') return raised;
  if (slash) return k === 5 || k === 7 ? own - (size(own) - DIMINISHED[k]) : raised;
  return own;
}
// What a figure leaves unsaid, as the player completes it (its figures.py, decode).
function usual(given) {
  const has = (...n) => n.every((k) => given.has(k));
  let rest = [8, 3, 5];
  if (has(7, 4)) rest = [4, 5, 7];
  else if (has(9, 7)) rest = [3, 7, 9];
  else if (has(6, 7)) rest = [3, 6, 7];
  else if (has(9)) rest = [3, 5, 9];
  else if (has(7)) rest = [3, 5, 7];
  else if (has(2)) rest = [2, 4, 6];
  else if (has(4, 3)) rest = [3, 4, 6];
  else if (has(6, 4)) rest = [8, 4, 6];
  else if (has(6, 5)) rest = [3, 5, 6];
  else if (has(6)) rest = [8, 3, 6];
  else if (has(4)) rest = [8, 4, 5];
  return rest;
}
const pitchClass = ({ letter, alter }) => mod(NATURAL[letter] + alter, 12);
const SPELL = { '-1': 'b', 0: 'n', 1: '#' };

// Three notes for the right hand, each { k, letter, alter, sign }, those the figure names first.
function voice(marks, bass, sig) {
  const given = new Map(marks.map((m) => [m.k, m]));
  const note = (k, mark = {}) => ({ k, letter: mod(bass.letter + k - 1, 7), alter: altered(k, mark, bass, sig), named: given.has(k), marked: Boolean(mark.sign || mark.slash) });
  let rest = usual(given), whole = false;
  let notes = marks.map((m) => note(m.k, m));
  // A raised fourth on its own is the 6/4/2 of the French and Italian tables, the fourth being the leading tone.
  if (notes.length === 1 && notes[0].k === 4 && notes[0].marked && mod(pitchClass(notes[0]) - pitchClass(bass), 12) === 6) { rest = [6, 2]; whole = true; }
  // Three chords the player would complete otherwise. Heinichen's table (1728, at p. 256) has the fifth with 9/4, the fourth with 7/2,
  // and the second with a 6 over a raised fourth.
  const only = (...n) => marks.length === n.length && n.every((k) => given.has(k)), tritone = () => mod(pitchClass(notes.find((x) => x.k === 4)) - pitchClass(bass), 12) === 6;
  const told = only(9, 4) ? 5 : only(7, 2) ? 4 : only(6, 4) && given.get(4).sign && tritone() ? 2 : null;
  if (told) { rest = [told]; whole = true; }
  notes.push(...rest.filter((k) => !given.has(k)).map((k) => note(k)));
  // Two names for one key are one note. Beyond three, the hand leaves out what the ear misses least.
  notes = notes.filter((x, i) => notes.findIndex((y) => pitchClass(y) === pitchClass(x)) === i);
  for (const k of [8, 5, 3, 6]) if (notes.filter((x) => x.named).length > 3) notes = notes.filter((x) => x.k !== k || x.marked || !x.named);
  if (notes.filter((x) => x.named).length > 3) fail('more notes than the hand takes');
  notes = notes.slice(0, 3);
  // A sign can move a note onto one the chord already has. Another note of the key makes up the three.
  for (const k of [8, 5, 6, 3]) {
    const more = note(k);
    if (notes.length < 3 && !given.has(k) && !notes.some((x) => pitchClass(x) === pitchClass(more))) { notes.push(more); whole = true; }
  }
  if (notes.length < 3) fail('fewer notes than the hand needs');
  return { notes, whole };
}
// The player has no double sharp or double flat, so those notes go under another figure for the same key,
// and move a neighbour along when its figure is the one they need.
function names(note, bass) {
  const pc = pitchClass(note), near = [2, 3, 4, 5, 6, 7, 8].sort((a, b) => Math.abs(a - note.k) - Math.abs(b - note.k));
  return [note, ...near.filter((k) => k !== note.k).map((k) => {
    const letter = mod(bass.letter + k - 1, 7);
    return { ...note, k, letter, alter: [-1, 0, 1].find((a) => pitchClass({ letter, alter: a }) === pc) ?? 9 };
  })].filter((x) => Math.abs(x.alter) < 2);
}
function respell([first, ...rest], bass, taken = []) {
  if (!first) return [];
  for (const x of names(first, bass)) {
    if (taken.includes(x.k)) continue;
    const others = respell(rest, bass, [...taken, x.k]);
    if (others) return [x, ...others];
  }
  return null;
}
function forHand({ notes, whole }, bass, sig) {
  const doubled = notes.some((x) => Math.abs(x.alter) > 1);
  const plain = doubled ? respell(notes, bass) ?? fail('no plainer spelling') : notes;
  return plain.filter((x) => x.named || whole || doubled).map((x) => {
    const own = x.k === 8 ? bass.alter : keyAlter(x.letter, sig);
    return (x.marked || x.alter !== own ? SPELL[x.alter] : '') + x.k;
  }).join('') || '_';
}

// Every bass note's figures in order, since a line holds what came before and "t.s." lasts until the next figure.
// `notes` are { letter, alter, fig, rest }. Gives, per note, null for a rest, { error }, or a list of
// { mode: 'chord' | 'solo' | 'unison' | 'tacet', notes, text, light }, where `text` is for the player.
export function realize(notes, sig) {
  let harmony = null, direction = null;             // direction: a mode given in words, still in force
  return notes.map((bass) => {
    if (bass.rest) return null;
    const plain = () => { const v = voice([], bass, sig); return { mode: 'chord', ...v, text: '_' }; };
    const silent = (mode) => ({ mode, notes: mode === 'unison' ? [{ k: 8, letter: bass.letter, alter: bass.alter }] : [], text: '_' });
    let read;
    try { read = parse(bass.fig || ''); } catch (e) { harmony = null; return { error: e.message }; }
    if (!read.parts.length) {
      const only = direction ? silent(direction) : plain();
      harmony = only;
      return [only];
    }
    direction = null;
    let before = null;                               // the part just read, over this same bass
    try {
      return read.parts.map((part, i) => {
        let now, marks = null;
        if (part.blank) now = plain();
        else if (part.mode) { now = silent(part.mode); if (part.word) direction = part.mode; }
        else if (part.hold) {
          if (!harmony) now = plain();
          else if (harmony.mode !== 'chord') { now = silent(harmony.mode); if (i === 0 && read.parts.length === 1) direction = harmony.lasting ?? null; }
          else if (before) { now = harmony; marks = before; }
          else {
            // The same keys, named again from the new bass.
            const kept = harmony.notes.map((x) => { const k = mod(x.letter - bass.letter, 7) + 1; return { k: k === 1 ? 8 : k, letter: x.letter, alter: x.alter, named: true }; });
            now = { mode: 'chord', notes: kept, held: true, text: forHand({ notes: kept, whole: true }, bass, sig) };
          }
        } else {
          marks = part.items.map((x, row) => (x.hold ? (before ?? [])[row] ?? fail('nothing to hold') : { k: reduce(x.n), sign: x.sign, slash: x.slash }));
          // In 7/4-3 only the fourth moves. The seventh or ninth above it stays.
          if (before && marks.length < before.length) {
            const near = (a, b) => Math.abs(a.k - b.k) <= 1, stays = before.filter((b) => [7, 9].includes(b.k) && !marks.some((m) => near(m, b)));
            const others = before.filter((b) => !stays.includes(b));
            if (marks.every((m) => others.some((b) => near(m, b)))) marks = [...stays, ...marks];
          }
          const v = voice(marks, bass, sig);
          now = { mode: 'chord', ...v, text: forHand(v, bass, sig), light: part.items.every((x) => x.hold || x.arc || x.aside === '(') };
        }
        if (part.word) now.lasting = part.mode;
        before = marks;
        harmony = now;
        return now;
      });
    } catch (e) { harmony = null; return { error: e.message }; }
  });
}
