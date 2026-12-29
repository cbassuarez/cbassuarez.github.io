// The figure reader against thoroughbass practice, in every key signature the page offers and beyond.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clean, layout, parse as read, realize } from '../public/labs/continuonet/figures.js';
import { KEYS, chords, voicing, forPlayer, parse, signature, write } from '../public/labs/continuonet/music.js';
import { PRESETS } from '../public/labs/continuonet/presets.js';
import { cell, engrave } from '../public/labs/continuonet/staff.js';

const NATURAL = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// Notes above the last bass of a line, as "F♯ A C" from the bass up.
function over(key, line) {
  const notes = parse(line.split(' ').map((w) => (/\*/.test(w) ? w : w + '*1')).join(' '), key);
  const found = chords(notes, notes.length - 1, signature(key));
  return found && found.map((p) => (p.mode === 'chord' ? p.notes.map((x) => x.name).join(' ') : p.mode)).join(', ');
}
// The same chords, whichever note is named first.
const sorted = (text) => text?.split(', ').map((chord) => chord.split(' ').sort().join(' ')).join(', ');
const all = (cases) => { for (const [key, line, want] of cases) assert.equal(sorted(over(key, line)), sorted(want), `${line} in ${key}`); };

test('the key signature decides a plain figure', () => all([
  ['C', 'E3:6', 'E G C'], ['E', 'E3:6', 'E G♯ C♯'], ['Cm', 'C3:6', 'C E♭ A♭'], ['Am', 'C3:6', 'C E A'],
  ['C', 'G2:7', 'B D F'], ['Fm', 'F2:7', 'A♭ C E♭'], ['Dm', 'D3', 'D F A'],
]));
test('unmarked figures follow all fifteen signatures', () => {
  for (let sig = -7; sig <= 7; sig += 1) {
    const flat = [...'BEADGCF'].slice(0, Math.max(0, -sig)), sharp = [...'FCGDAEB'].slice(0, Math.max(0, sig));
    const own = (l) => (sharp.includes(l) ? 1 : flat.includes(l) ? -1 : 0);
    [...'CDEFGAB'].forEach((l, letter) => {
      for (const [fig, steps] of [['', [8, 3, 5]], ['6', [6, 8, 3]], ['7', [7, 3, 5]], ['2', [2, 4, 6]], ['9', [9, 3, 5]], ['65', [6, 5, 3]], ['43', [4, 3, 6]]]) {
        const [[chord]] = realize([{ letter, alter: own(l), fig }], sig);
        for (const k of steps) {
          const note = chord.notes.find((x) => x.k === k);
          assert.ok(note, `${fig} over ${l} has a ${k}`);
          assert.equal(note.alter, own('CDEFGAB'[(letter + k - 1) % 7]), `${fig} over ${l}, signature ${sig}`);
        }
      }
    });
  }
});
test('a sign on a note the signature already alters', () => all([
  ['F', 'G2:#', 'G B D'], ['F', 'D3:#6', 'D F B'], ['G', 'D3:b', 'D F A'], ['G', 'A2:b6', 'A C F'],
  ['G', 'D3:#', 'D F♯ A'], ['F', 'G2:b', 'G B♭ D'], ['C', 'D3:#', 'D F♯ A'], ['Bb', 'C3:n', 'C E G'], ['A', 'A2:n', 'A C E'],
]));
test('a lone sign is the third, also under other figures', () => all([
  ['Am', 'E3:#', 'E G♯ B'], ['C', 'C3:b', 'C E♭ G'], ['C', 'D3:6/#', 'D F♯ B'], ['C', 'D3:6#3', 'D F♯ B'], ['C', 'D3:7/#', 'F♯ A C'],
]));
test('signs before or after the number', () => {
  for (const [a, b] of [['#6', '6#'], ['b7', '7b'], ['n6', '6n'], ['#4/2', '4#/2'], ['#6#4', '6#4#'], ['x4', '4x'], ['##4', '4##'], ['bb7', '7bb'], ['+6', '6+'], ['-6', '6-']]) {
    assert.equal(over('Eb', 'F3:' + a), over('Eb', 'F3:' + b), `${a} and ${b}`);
  }
  all([['C', 'D3:6#', 'D F B♯'], ['C', 'D3:6#4', 'E G♯ B'], ['Am', 'E3:54-5#3', 'E A B, E G♯ B']]);
});
test('plus and minus move the signature’s note a half step', () => all([
  ['Cm', 'C3:6+', 'C E♭ A'], ['F', 'G2:6-', 'G B♭ E♭'], ['C', 'F2:6+', 'F A D♯'], ['G', 'D3:-6', 'D F♯ B♭'], ['Bb', 'F2:4+2', 'G B D'],
  // Already augmented or diminished: the sign confirms it.
  ['C', 'F2:4+', 'G B D'], ['C', 'B2:5-', 'B D F'],
]));
test('double signs', () => {
  all([['E', 'D#3:x', 'D♯ F♯♯ A'], ['Eb', 'C3:bb7', 'E♭ G B♭♭'], ['C', 'D3:6/x4', 'D B G♯♯']]);
});
test('strokes', () => all([
  ['C', 'E3:6/', 'E G C♯'], ['C', 'E3:6\\', 'E G C♯'], ['C', 'E3:6+', 'E G C♯'], ['Bb', 'F2:4/', 'G B D'],
  ['C', 'C3:5/', 'C E G♭'], ['C', 'B2:5/', 'B D F'], ['C', 'B2:7/', 'D F A♭'], ['Am', 'G#2:7/', 'B D F'], ['C', 'C3:5\\', 'C E G♯'],
]));
test('a stroke and a divider are told apart', () => {
  assert.equal(clean('6 / 4'), '6/4');
  assert.equal(clean('6/ 4'), '6//4');
  assert.deepEqual(read('6//4').parts[0].items, [{ n: 6, slash: 'through' }, { n: 4 }]);
  assert.deepEqual(read('6/4').parts[0].items, [{ n: 6 }, { n: 4 }]);
  assert.deepEqual(read('4/2/').parts[0].items, [{ n: 4 }, { n: 2, slash: 'through' }]);
  assert.deepEqual(read('6*').parts[0].items, [{ n: 6, sign: '+', after: true }]);
});
test('compound intervals', () => {
  all([['C', 'C3:10', 'C E G'], ['C', 'C3:X', 'C E G'], ['C', 'C3:12/10', 'C E G'], ['C', 'C3:11-10', 'C F G, C E G'], ['Am', 'E3:11-#10', 'E A B, E G♯ B'], ['C', 'C3:13', 'C E A'], ['C', 'C3:14', 'E G B'], ['C', 'C3:15', 'C E G']]);
  assert.deepEqual(read('x6').parts[0].items, [{ n: 6, sign: 'x' }]);
});
test('implied figures', () => {
  for (const [a, b] of [['7', '7/5/3'], ['6', '6/3'], ['2', '6/4/2'], ['4/2', '6/4/2'], ['9', '9/5/3'], ['5', '5/3'], ['3', '5/3'], ['8', '8/5/3'], ['4', '5/4'], ['6/5', '6/5/3'], ['4/3', '6/4/3'], ['9/7', '9/7/3'], ['9/7', '9/7/5/3']]) {
    for (const key of ['C', 'E', 'Fm']) assert.equal(over(key, `A2:${a}`), over(key, `A2:${b}`), `${a} is ${b}`);
  }
});
test('voices moving over a held bass', () => all([
  ['C', 'C3:4-3', 'C F G, C E G'], ['C', 'C3:9-8', 'D E G, C E G'], ['C', 'E3:7-6', 'G B D, E G C'],
  ['C', 'C3:5-6', 'C E G, C E A'], ['C', 'G2:6/4-5/3', 'G C E, G B D'], ['C', 'G2:7/4-3', 'C D F, B D F'], ['Am', 'E3:64-#', 'E A C, E G♯ B'], ['C', 'C3:6--5', 'C E A, C E G♭'],
]));
test('lines hold the harmony over a moving bass', () => {
  for (const line of ['_', '-']) all([['C', `C3 D3:${line}`, 'E G C'], ['C', `C3 E3:${line}`, 'E G C'], ['C', `G2:7 A2:${line} B2:${line}`, 'D F B']]);
  const names = (line) => over('C', line).split(' ').sort().join(' ');
  assert.equal(names('C3 D3:_'), 'C E G');
  assert.equal(names('C3 D3:- E3:-'), 'C E G');
  assert.equal(names('G2:7 A2:_ B2:_'), 'B D F');
  assert.equal(over('Am', 'E3:# F3:_ E3:_').split(' ').sort().join(' '), 'B E G♯');
  assert.equal(over('C', 'C3 D3:_-6'), `${over('C', 'C3 D3:_')}, D F B`);
  all([['C', 'G2:6/4-_/3', 'G C E, G B E']]);
  assert.equal(over('C', 'C3 r D3:_'), over('C', 'C3 D3:_'));
  assert.equal(clean('6 —'), '6_'); assert.equal(clean('4 — 3'), '4-3'); assert.equal(clean('---'), '_'); assert.equal(clean('9 – 8'), '9-8');
  assert.deepEqual(layout('6_').map((p) => Boolean(p.hold)), [false, true]);
});
test('parentheses, brackets and arcs', () => {
  for (const f of ['(6)', '[6]', '6⌒', '6^']) all([['C', 'E3:' + f, 'E G C']]);
  assert.equal(over('C', 'F2:[4/2]'), over('C', 'F2:42'));
  assert.equal(over('C', 'D3:(#)6'), over('C', 'D3:#6'));
  const light = (b) => forPlayer({ key: 'C', meter: '4/4', passes: 1, notes: parse(b, 'C') }).light;
  assert.deepEqual(light('C3*1 E3:(6)*1 F3:5-6⌒*1 G3:[6]*1'), [1, 3]);
});
test('directions in words', () => {
  for (const [w, mode] of [['t.s.', 'solo'], ['tasto solo', 'solo'], ['T.S.', 'solo'], ['0', 'solo'], ['unis.', 'unison'], ["all'unisono", 'unison'], ['1', 'unison'], ['s.a.', 'tacet'], ['senza accompagnamento', 'tacet']]) {
    assert.equal(over('C', 'C3:' + clean(w)), mode, w);
  }
  all([['C', 'C3:t.s. D3 E3', 'solo'], ['C', 'C3:t.s. D3:6 E3', 'E G B'], ['C', 'C3:0 D3', 'D F A'], ['C', 'C3:t.s. D3:5', 'D F A'], ['C', 'C3:0-6', 'solo, C E A']]);
  assert.deepEqual(forPlayer({ key: 'C', meter: '4/4', passes: 1, notes: parse('C3:t.s.*1 D3*1 E3:0-6*1 F3:unis.*1', 'C') }).hands,
    [[0, 0, 1, 'solo'], [1, 0, 1, 'solo'], [2, 0, 0.5, 'solo'], [3, 0, 1, 'unison']]);
});
test('what cannot be read says so', () => {
  for (const f of ['22', '(6', '6)', '6//', '/6', '0/6', '6/6', 'tast', '\\', '##b#6']) {
    assert.equal(layout(f), null, f);
    assert.equal(over('C', 'C3:' + f), null, f);
    assert.match(forPlayer({ key: 'C', meter: '4/4', passes: 1, notes: parse(`C3:${f}*1`, 'C') }).text, /\?/);
  }
});

const MARKS = ['', '#', 'b', 'n', 'x', 'bb', '+', '-'], NUMBERS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const FIGURES = [...MARKS.flatMap((m) => NUMBERS.flatMap((k) => [m + k, k + m])), ...NUMBERS.flatMap((k) => [`${k}/`, `${k}\\`, `${k}⌒`, `(${k})`, `[${k}]`]),
  ...MARKS.slice(1, 7), '64', '65', '43', '42', '97', '6/#', '7/#', '4+2', '7b5', '#6#4', '7/4-3', '9/7-8/6', '4-3', '64-53', '9-8', '7-6', '5-6', '0', '1', 't.s.', 'unis.', 's.a.', '_', '-'];
test('cleaning settles at once, and addresses keep their figures', () => {
  for (const f of [...FIGURES, '6 / 4', '6/ 4', '6 —', '4 — 3', 'tasto', 'all’unisono', '♯6', '6♭', '6 4 3', '- 6', '( 6 )', 'X6']) {
    const once = clean(f);
    assert.equal(clean(once), once, f);
    assert.doesNotMatch(once, /[\s:*|]/);
    const piece = { key: 'D', meter: '4/4', passes: 1, notes: parse(`D3:${once}*1`, 'D') };
    assert.equal(write(piece).text, `D3:${once}*1`);
  }
});
test('presets keep their figures', () => {
  for (const p of Object.values(PRESETS).flat()) {
    const notes = parse(p.b, p.k);
    assert.ok(!forPlayer({ key: p.k, meter: p.m, passes: 1, notes }).text.includes('?'), p.name);
    const plain = (t) => t.replace(/[|\s]+/g, ' ').replace(/(\*\d+)\.0+\b/g, '$1');
    assert.equal(plain(write({ key: p.k, meter: p.m, passes: 1, notes }).text), plain(p.b), p.name);
  }
});
// The keys the player takes from a figure: a port of decode() in its figures.py.
function decode(name, fig, sig) {
  const letter = 'CDEFGAB'.indexOf(name[0]), bass = NATURAL[name[0]] + ({ '#': 1, b: -1 }[name[1]] ?? 0);
  const given = new Map(fig === '_' ? [] : [...fig.matchAll(/([#bn]?)([2-9])/g)].map((m) => [Number(m[2]), m[1]])), has = (...n) => n.every((k) => given.has(k));
  const rest = has(7, 4) ? [4, 5, 7] : has(9, 7) ? [3, 7, 9] : has(6, 7) ? [3, 6, 7] : has(9) ? [3, 5, 9] : has(7) ? [3, 5, 7] : has(2) ? [2, 4, 6]
    : has(4, 3) ? [3, 4, 6] : has(6, 4) ? [1, 4, 6] : has(6, 5) ? [3, 5, 6] : has(6) ? [1, 3, 6] : has(4) ? [1, 4, 5] : [1, 3, 5];
  const numbers = [...given.keys(), ...rest.map((k) => (k === 1 && has(8) ? 8 : k)).filter((k) => !given.has(k))].slice(0, 3);
  assert.ok(given.size <= 3, fig);
  const own = (l) => (sig > 0 && 'FCGDAEB'.slice(0, sig).includes(l) ? 1 : sig < 0 && 'BEADGCF'.slice(0, -sig).includes(l) ? -1 : 0);
  return numbers.map((k) => {
    const mark = given.get(k), l = 'CDEFGAB'[(letter + k - 1) % 7];
    return ((!mark && (k === 1 || k === 8) ? bass : NATURAL[l] + (mark ? { '#': 1, b: -1, n: 0 }[mark] : own(l))) + 12) % 12;
  }).sort((a, b) => a - b);
}
// Every line reaches the player in signs it knows, with exactly the keys worked out here.
function* lines() {
  for (const key of KEYS) for (const l of 'CDEFGAB') for (const fig of FIGURES) yield { key, line: `${l}3:${fig}*2` };
}
test('the player is asked for the same keys', () => {
  let count = 0; const refused = new Map();
  for (const { key, line } of lines()) {
    const notes = parse(line, key), sig = signature(key), sounded = chords(notes, 0, sig), { text } = forPlayer({ key, meter: '4/4', passes: 1, notes });
    count += 1;
    if (!sounded) { refused.set(line.slice(3), (refused.get(line.slice(3)) ?? 0) + 1); continue; }
    const [, name, figs] = text.match(/^([A-G][#b]?)3(?::([^*]+))?/);
    (figs ?? '_').split('-').forEach((f, i) => {
      assert.match(f, /^(_|([#bn]?[2-9])+)$/, line);
      if (sounded[i].mode !== 'chord') return;
      const want = sounded[i].notes.map((x) => x.pc).sort((a, b) => a - b);
      assert.deepEqual(decode(name, f, sig), want, `${line} in ${key} went out as ${f}`);
    });
  }
  assert.deepEqual([...refused], [], `of ${count} figures`);
});
test('everything can be drawn, by print and by pen', () => {
  for (const old of [false, true]) for (const fig of [...FIGURES, '6/4-_/3', '[4/2]', '(#)6', '22']) {
    const { svg } = engrave({ key: 'D', meter: '4/4', passes: 1, old, notes: parse(`D3:${fig}*2 E3:6*2`, 'D') }, { selected: 0, sounding: -1, unreadable: new Set() });
    assert.doesNotMatch(svg, /NaN|undefined/, fig);
  }
  assert.doesNotMatch(cell({ fig: '64-53', wide: 74 }, true) + cell({ dur: 0.75, step: 14, alter: 1, wide: 74 }), /NaN|undefined/);
});

test('the notes drawn for a figure are the ones named and sounded', () => {
  let count = 0;
  for (const key of KEYS) for (let step = 14; step <= 29; step += 1) for (const fig of ['', '6', '65', '43', '42', '64', '7', '4-3', '7-6', '9-8', '64-53', '#', 'b', 'n', '9', '54', '97', '#6', 'b6', 'n6', 'b5', '6b5', '#42', 'b7', '7#3', '#742', '5-6', '6-5', '4-#', '7-#6', '8-7', '64-#', '54-#', '94-83', 't.s.', 'unis.']) {
    const sig = signature(key), notes = [{ step, acc: null, dur: 1, fig }], heard = chords(notes, 0, sig), drawn = voicing(notes, 0, sig);
    if (!heard) { assert.equal(drawn, null); continue; }
    const svg = cell({ step, fig, chords: drawn, wide: 82 }, true);
    const pcs = svg.split('data-chord=').slice(1).map((part) => [...part.matchAll(/data-pc="(\d+)"/g)].map((m) => Number(m[1])).sort((a, b) => a - b));
    assert.deepEqual(pcs, heard.map((c) => c.notes.map((x) => x.pc).sort((a, b) => a - b)), `${key} ${step} ${fig}`);
    // The written place and sign give the same key.
    for (const x of drawn.flat()) assert.equal(([0, 2, 4, 5, 7, 9, 11][x.step % 7] + x.alter + 12) % 12, x.pc);
    assert.ok(drawn.flat().every((x) => x.step > step), 'above the bass');
    count += 1;
  }
  assert.ok(count > 3000, String(count));
});

test('Phaéton pairs two pickup quarters with the closing downbeat and delays both sixths', () => {
  const p = Object.values(PRESETS).flat().find(x => x.name.includes('Chaconne from Phaéton'));
  assert.match(p.name, /excerpt/i);
  assert.equal(p.f, undefined);
  assert.equal(p.m, '3/4');
  assert.equal(p.k, 'G');
  const notes = parse(p.b, p.k);
  const piece = { key: p.k, meter: p.m, notes, passes: 2 };
  assert.equal(notes.length, 17);
  assert.equal(notes.reduce((sum, n) => sum + n.dur, 0), 24);
  assert.equal(write(piece).text, p.b);
  assert.deepEqual(forPlayer(piece), {
    text: 'G3*1 G3*1 | D3*2 D3*1 | E3:_-6*2 C3*1 | D3:7*1 D2*2 | G2*1 G3*2 | D3*2 D3*1 | E3:_-6*2 C3*1 | D3:64*1 D2*2 | G2*1',
    finish: null, silent: [], hands: [], light: [],
  });
  assert.equal(sorted(over('G', 'D3 E3:[]-6')), sorted('E G B, E G C'));
  assert.notEqual(over('G', 'D3 E3:[]-6'), over('G', 'D3 E3:_-6'));
  assert.equal(layout('[]-'), null);
  for (const old of [false, true]) {
    const { svg } = engrave({ ...piece, old }, { selected: -1, sounding: -1, unreadable: new Set() });
    const figures = [...svg.matchAll(/<g data-note="(\d+)"><g data-fig>(.*?)<\/g>/g)];
    assert.deepEqual(figures.map(m => Number(m[1])), [4, 6, 12, 14]);
    for (const [, , glyphs] of [figures[0], figures[2]]) {
      assert.match(glyphs, /^<path data-pen="f?6"/);
      assert.equal(glyphs.match(/<path /g).length, 1);
      assert.doesNotMatch(glyphs, /<rect/);
    }
  }
});
