import test from 'node:test';
import assert from 'node:assert/strict';
import { eyeSvg, mountEye } from '../src/eye.js';

const ink = '#0000CC';
const open = (x = 0, y = 0) => 'data:image/svg+xml,' + encodeURIComponent(eyeSvg(ink, x, y));

function setup(t, reduced = false) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const media = Object.assign(new EventTarget(), { matches: reduced });
  const win = globalThis.window = Object.assign(new EventTarget(), {
    innerWidth: 500, innerHeight: 300, matchMedia: () => media,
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
  assert.equal(current.href, open());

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
  return { eye, doc, win, writes, pointer, advance, url: () => current.href };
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
  assert.ok(settled > count + 1);
  advance(10000);
  assert.equal(writes.length, settled, 'no loop while held');
  pointer('pointerup');
  assert.equal(url(), open());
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
