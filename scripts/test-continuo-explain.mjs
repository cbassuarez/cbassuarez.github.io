// What the page says about a figure, against the fold-out table "ad pag. 256" in Heinichen, Der General-Bass in der
// Composition (Dresden, 1728), read from the scan at archive.org/details/dergeneralbassin00hein_0 (leaf 277).
import assert from 'node:assert/strict';
import test from 'node:test';
import { explain, reading } from '../public/labs/continuonet/explain.js';
import { KEYS, inRange, signature } from '../public/labs/continuonet/music.js';

// [as typed here, for each change over the bass: [written, must also sound, may also sound (his asterisk)]]
const TABLE = [
  ['2', [[2], [6, 4]]], ['3', [[3], [5], [8]]], ['#', [[3], [5, 8]]], ['b', [[3], [5, 8]]],
  ['42', [[4, 2], [6]]], ['4+', [[4], [6, 2]]], ['43', [[4, 3], [6]]], ['4', [[4], [5, 8]]], ['4-3', [[4], [5, 8]], [[3], [5, 8]]],
  ['5/', [[5], [6, 3], [8]]], ['5+', [[5], [3, 8]]],
  ['6', [[6], [3], [8]]], ['64', [[6, 4], [8]]], ['64-53', [[6, 4], [8]], [[5, 3], [8]]], ['6/4+', [[6, 4], [2]]], ['65', [[6, 5], [3], [8]]], ['6/5-4', [[6, 5], [8]], [[6, 4], [8]]],
  ['7', [[7], [5, 3], [8]]], ['7-6', [[7], [3], [5]], [[6], [3], [5, 8]]], ['72', [[7, 2], [4], [5]]], ['742', [[7, 4, 2], [], [5]]], ['74', [[7, 4], [5], [8]]],
  ['7/5-6', [[7, 5], [3], [8]], [[6], [3], [8]]], ['7/5/', [[7, 5], [3], [8]]], ['7/6-5', [[7, 6], [3], [8]], [[7, 5], [3], [8]]],
  ['9', [[9], [5, 3]]], ['9-8', [[9], [5, 3]], [[8], [5, 3]]], ['94', [[9, 4], [5]]], ['96', [[9, 6], [3]]], ['97', [[9, 7], [3], [5]]], ['974', [[9, 7, 4], [5]]],
  ['9/7/5-8/6', [[9, 7, 5], [3]], [[8, 6], [3]]],
];
// Where the player is known to depart from him. Its hand has three notes over the bass, and a flat fifth alone is a plain chord to it.
const DEPARTS = { '5/': 'the octave stands in for the sixth', 974: 'a fourth note, the fifth', '9/7/5-8/6': 'a fourth note, the third', '6/5-4': 'the sixth is not held over the fourth' };

test('the notes named are those of Heinichen’s table', () => {
  assert.equal(TABLE.length, 32);
  const wrong = {};
  let places = 0;
  for (const [fig, ...changes] of TABLE) for (const key of KEYS) for (let step = 14; step < 21; step += 1) {
    const sig = signature(key), note = { step, acc: null, dur: 1, fig };
    if (!inRange(note, sig)) continue;
    const parts = reading([note], 0, sig);
    places += 1;
    if (parts.error || parts.length !== changes.length) { wrong[fig] = parts.error ?? 'changes'; continue; }
    parts.forEach(({ notes }, i) => {
      const got = notes.map(({ k }) => (k === 2 && changes[i][0].includes(9) ? 9 : k)), [written, must, may = []] = changes[i];
      const lost = [...written, ...must].filter((k) => !got.includes(k)), extra = got.filter((k) => ![...written, ...must, ...may].includes(k));
      if (lost.length || extra.length) wrong[fig] = `${i ? 'then ' : ''}lost ${lost}, extra ${extra}`;
    });
  }
  console.log(`${places} places; ${32 - Object.keys(wrong).length} of 32 signatures agree`, wrong);
  assert.deepEqual(Object.keys(wrong).sort(), Object.keys(DEPARTS).sort());
});

test('the sentences', () => {
  const say = (fig, key = 'C', step = 21) => explain([{ step, acc: null, dur: 1, fig }], 0, signature(key))?.join(' ').trim();
  assert.equal(say(''), 'A plain C takes its third, fifth and octave: E, G and C.');
  assert.equal(say('6'), '6 asks for the sixth, A, in place of the fifth. The third and octave, E and C, go with it.');
  assert.equal(say('65'), '6/5 asks for the sixth and fifth, A and G. The third, E, goes with them.');
  assert.equal(say('#', 'Am', 16), 'A sharp by itself belongs to the third, G♯. The fifth and octave, B and E, go with it.');
  assert.equal(say('4-3'), 'The fourth, F, moves to the third, E, while C holds.');
  assert.equal(say('53'), '5/3 asks for the chord a plain C has: E, G and C.');
  assert.equal(say('t.s.'), 'The bass sounds alone until the next figure.');
  assert.equal(say('22'), undefined);
  for (const fig of ['', '6', '65', '43', '42', '64', '7', '9', '54', '97', 't.s.', 'unis.', '#', 'b', 'n', '#6', 'b6', 'n6', 'b5', '6b5', '#42', 'b7', '7#3', '#742', '5-6', '6-5', '4-3', '4-#', '7-6', '7-#6', '8-7', '9-8', '64-53', '64-#', '54-#', '94-83', '_', '0', '4+', '10', '5/', '7/4-3', '6-_', '3-#']) console.log(fig.padEnd(7), say(fig, 'Gm', 18));
});
