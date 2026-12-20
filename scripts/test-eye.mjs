import test from 'node:test';
import assert from 'node:assert/strict';
import { eyeSvg, mountEye } from '../src/eye.js';

import { dreamSvg, objects, objectSvg, steps } from '../src/eye-dream.js';
import { strips } from '../src/eye-art.js';

const urlOf = svg => 'data:image/svg+xml,' + encodeURIComponent(svg);
const ink = '#0000CC';
const open = (x = 0, y = 0) => 'data:image/svg+xml,' + encodeURIComponent(eyeSvg(ink, x, y));

function setup(t, reduced = false, saved, blocked = false) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const media = Object.assign(new EventTarget(), { matches: reduced });
  const store = new Map(saved ? [['seb.favicon', saved]] : []);
  const changes = [];
  const localStorage = {
    getItem(key) { return store.get(key) ?? null; },
    setItem(key, value) {
      if (blocked) throw Error('Storage is disabled');
      changes.push([key, value]);
      store.set(key, value);
    },
    removeItem(key) { changes.push([key, null]); store.delete(key); }
  };
  const win = globalThis.window = Object.assign(new EventTarget(), {
    localStorage, innerWidth: 500, innerHeight: 300, matchMedia: () => media,
    setTimeout, clearTimeout
  });
  const writes = [];
  const link = {
    sizes: {},
    set href(value) { writes.push(value); },
    get href() { return writes.at(-1); },
    replaceWith(next) { current = next; },
    get isConnected() { return current === this; }
  };
  const fallback = { href: '/favicon.ico', replaceWith: link.replaceWith };
  let current = fallback;
  const doc = globalThis.document = Object.assign(new EventTarget(), {
    visibilityState: 'visible', hasFocus: () => win.focused,
    querySelector: () => current, createElement: () => link
  });
  win.focused = true;
  const eye = mountEye();
  t.after(() => {
    if (current !== fallback) eye.dispose();
    delete globalThis.window;
    delete globalThis.document;
  });
  eye.color(ink);
  assert.equal(current.href, urlOf(objectSvg(ink, objects.includes(saved) ? saved : 'eye')));

  function pointer(type, extra = {}) {
    const event = Object.assign(new Event(type), {
      pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', buttons: type === 'pointerdown' ? 1 : 0,
      clientX: 250, clientY: 150, movementX: 1, movementY: 0, ...extra
    });
    Object.defineProperty(event, 'isTrusted', { value: true });
    doc.dispatchEvent(event);
  }
  // Step through chained timeouts so each frame schedules from its own time.
  function advance(ms) {
    while (ms > 0) { t.mock.timers.tick(Math.min(ms, 10)); ms -= 10; }
  }
  return { eye, doc, win, writes, store, changes, media, pointer, advance, url: () => current.href };
}

test('secondary clicks do not blink or start the sequence', t => {
  const { pointer, advance, writes } = setup(t);
  pointer('pointerdown', { button: 2, buttons: 2 });
  pointer('pointerdown', { pointerId: 2, isPrimary: false });
  advance(5000);
  assert.deepEqual(writes, [open()]);
});

for (const end of ['pointerup', 'pointercancel']) {
  test('the eyelid stays closed until ' + end, t => {
    const { pointer, advance, url, writes } = setup(t);
    pointer('pointerdown');
    const closed = url();
    assert.notEqual(closed, open());
    pointer('pointermove', { clientX: 450, buttons: 1 });
    advance(300);
    assert.equal(url(), closed);
    pointer(end, { clientX: 450 });
    assert.equal(url(), open(2, 0));
    const count = writes.length;
    advance(5000);
    assert.equal(writes.length, count, 'no egg after release');
  });
}

test('a long press starts one finite sequence at 2200 ms', t => {
  const { pointer, advance, url, writes } = setup(t);
  pointer('pointerdown');
  const closed = url();
  const count = writes.length;
  advance(2199);
  assert.equal(writes.length, count);
  advance(1);
  assert.notEqual(url(), closed);
  advance(10000);
  const settled = writes.length;
  assert.equal(settled, count + 80);
  assert.equal(url(), urlOf(objectSvg(ink, 'door')));
  advance(10000);
  assert.equal(writes.length, settled, 'no loop while held');
  pointer('pointerup');
  assert.equal(url(), urlOf(objectSvg(ink, 'door')));
});

for (const hide of ['blur', 'visibilitychange']) {
  test(hide + ' cancels the hold until fresh input', t => {
    const { doc, win, pointer, advance, writes, url } = setup(t);
    pointer('pointerdown');
    advance(2100);
    function active(on) {
      if (hide === 'blur') {
        win.focused = on;
        win.dispatchEvent(new Event(on ? 'focus' : 'blur'));
      } else {
        doc.visibilityState = on ? 'visible' : 'hidden';
        doc.dispatchEvent(new Event('visibilitychange'));
      }
    }
    const count = writes.length;
    active(false);
    advance(200);
    active(true);
    advance(5000);
    assert.equal(writes.length, count);
    pointer('pointermove', { clientX: 450 });
    assert.equal(url(), open(2, 0));
  });
}

test('reduced motion keeps the eye still', t => {
  const { pointer, advance, writes } = setup(t, true);
  pointer('pointerdown');
  pointer('pointermove', { clientX: 450, buttons: 1 });
  advance(5000);
  pointer('pointerup');
  assert.deepEqual(writes, [open()]);
});

test('disposing during the egg restores the fallback and stops pending frames', t => {
  const { eye, pointer, advance, writes, url } = setup(t);
  pointer('pointerdown');
  const closed = url();
  advance(2200);
  assert.notEqual(url(), closed);
  eye.dispose();
  const count = writes.length;
  pointer('pointerup');
  advance(5000);
  assert.equal(url(), '/favicon.ico');
  assert.equal(writes.length, count);
});

test('each strip has one pressed pose and eight complete 16px frames', () => {
  assert.equal(strips.length, objects.length);
  for (const strip of strips) {
    const rows = strip.split('\n');
    assert.equal(rows.length, 16);
    for (const row of rows) {
      const cells = row.split(' ');
      assert.equal(cells.length, steps + 1);
      for (const cell of cells) assert.match(cell, /^[.xo+#]{16}$/);
    }
  }
  const pass = Array.from({ length: 88 }, (_, n) => dreamSvg(ink, n + 1));
  assert.equal(new Set(pass).size, 88);
  assert.equal(pass.at(-1), eyeSvg(ink));
  for (const frame of pass) assert.ok(frame.includes(ink));
});

test('every object has 15 distinct directions and a separate pressed pose', () => {
  for (const name of objects) {
    const poses = new Set([objectSvg(ink, name, 0, 0, true)]);
    for (let y = -1; y <= 1; y++) {
      for (let x = -2; x <= 2; x++) poses.add(objectSvg(ink, name, x, y));
    }
    assert.equal(poses.size, 16, name);
    for (const svg of poses) assert.ok(svg.includes(ink), name);
  }
});

test('every swap continues from the previous object, including back to the eye', t => {
  const { eye, url, pointer, advance, changes, store } = setup(t);
  for (const [i, name] of objects.entries()) {
    const next = objects[(i + 1) % objects.length];
    pointer('pointerdown');
    advance(2690);
    assert.equal(url(), urlOf(objectSvg(ink, next)));
    assert.equal(changes.length, i);
    pointer('pointerup');
    assert.deepEqual(changes[i], ['seb.favicon', next === 'eye' ? null : next]);
    pointer('pointermove', { clientX: 50, clientY: 250 });
    assert.equal(url(), urlOf(objectSvg(ink, next, -2, 1)));
    pointer('pointerdown');
    advance(2199);
    assert.equal(url(), urlOf(objectSvg(ink, next, 0, 0, true)));
    pointer('pointerup');
    eye.color('#007733');
    assert.equal(url(), urlOf(objectSvg('#007733', next)));
    eye.color(ink);
    assert.equal(changes.length, i + 1, name + ' changed on a short click');
  }
  assert.equal(store.size, 0);
});

test('a full pass from the clock visits each other choice once and stops', t => {
  const { pointer, advance, writes, changes, url } = setup(t, false, 'clock');
  pointer('pointerdown');
  advance(30000);
  assert.equal(writes.length, 82);
  const poses = writes.slice(2).filter((_, i) => (i + 1) % steps === 0);
  const order = [...objects.slice(7), ...objects.slice(0, 6)];
  assert.deepEqual(poses, order.map(name => urlOf(objectSvg(ink, name))));
  assert.deepEqual(changes, []);
  pointer('pointerup');
  assert.equal(url(), urlOf(objectSvg(ink, 'planet')));
  assert.deepEqual(changes, [['seb.favicon', 'planet']]);
});

test('only a matching primary release commits the nearer complete drawing', t => {
  const { pointer, advance, changes, url } = setup(t);
  for (const [ms, expected] of [[2409, 'eye'], [2410, 'boat'], [3380, 'boat'], [3420, 'umbrella']]) {
    pointer('pointerdown');
    advance(ms);
    pointer('pointerup', { pointerId: 2 });
    const before = changes.length;
    pointer('pointerup');
    assert.equal(url(), urlOf(objectSvg(ink, expected)), String(ms));
    assert.ok(changes.length <= before + 1);
    if (expected !== 'eye') {
      // Return to the original eye for the next timing boundary.
      const remaining = objects.length - objects.indexOf(expected);
      pointer('pointerdown');
      advance(2690 + (remaining - 1) * 1010);
      pointer('pointerup');
      assert.equal(url(), open());
    }
  }
});

for (const end of ['pointercancel', 'pointerout', 'pointermove', 'blur', 'pagehide', 'visibilitychange', 'reduce']) {
  test(end + ' during the reveal cancels playback without saving', t => {
    const { win, doc, media, pointer, writes, advance, changes, url } = setup(t, false, 'flower');
    pointer('pointerdown');
    advance(2760);
    assert.equal(url(), urlOf(objectSvg(ink, 'balloon')));
    if (end === 'visibilitychange') {
      doc.visibilityState = 'hidden';
      doc.dispatchEvent(new Event(end));
    } else if (end === 'reduce') {
      media.matches = true;
      media.dispatchEvent(new Event('change'));
    } else if (end === 'blur' || end === 'pagehide') {
      win.dispatchEvent(new Event(end));
    } else pointer(end, { relatedTarget: null, buttons: 0 });
    const stopped = writes.length;
    pointer('pointerup');
    advance(20000);
    assert.equal(writes.length, stopped);
    assert.deepEqual(changes, []);
  });
}

test('invalid storage falls back to the eye and blocked writes keep the choice in memory', t => {
  const { win, pointer, advance, changes, url } = setup(t, false, 'invalid', true);
  pointer('pointerdown');
  advance(2690);
  pointer('pointerup');
  win.dispatchEvent(new Event('blur'));
  win.dispatchEvent(new Event('focus'));
  pointer('pointermove');
  assert.equal(url(), urlOf(objectSvg(ink, 'boat')));
  assert.deepEqual(changes, []);
});

test('a swap in another tab only paints after fresh input on return', t => {
  const { win, pointer, store, url, writes } = setup(t);
  win.dispatchEvent(new Event('blur'));
  store.set('seb.favicon', 'flower');
  win.dispatchEvent(new Event('focus'));
  assert.deepEqual(writes, [open()]);
  pointer('pointermove');
  assert.equal(url(), urlOf(objectSvg(ink, 'flower')));
});
