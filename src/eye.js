import { dreamSvg, objects, objectSvg, steps } from './eye-dream.js';
export { eyeSvg } from './eye-dream.js';

const preference = 'seb.favicon';

// The app supplies its unvisited link color directly. No history lookup.
export function mountEye() {
  const fallback = document.querySelector('link[rel="icon"]');
  const icon = document.createElement('link');
  icon.rel = 'icon';
  icon.type = 'image/svg+xml';
  icon.sizes.value = 'any';
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const active = () => document.visibilityState === 'visible' && document.hasFocus();
  let ink;
  let dx = 0;
  let dy = 0;
  let session;
  let painted;
  let hold;

  let choice = 'eye';
  let localOnly = false;
  const lastStage = steps * (objects.length - 1);

  // Visit each other object once, beginning just after the current choice.
  // A single timeout runs only while a real press is still active.
  function beginHold(pointerId) {
    const press = { pointerId, stage: 0 };
    hold = press;
    function advance() {
      if (hold !== press || !active() || reduced.matches) return;
      press.stage++;
      paint(dx, dy);
      if (press.stage < lastStage) {
        press.timer = setTimeout(advance, press.stage % steps === 0 ? 520 : 70);
      }
    }
    press.timer = setTimeout(advance, 2200);
  }

  function release(commit = false) {
    if (!hold) return;
    clearTimeout(hold.timer);
    if (commit) {
      // Snap between frames to the nearer complete drawing.
      const offset = Math.round(hold.stage / steps);
      if (offset) {
        choice = objects[(objects.indexOf(choice) + offset) % objects.length];
        saveChoice();
      }
    }
    hold = undefined;
  }

  function saveChoice() {
    if (localOnly) return;
    try {
      if (choice === 'eye') window.localStorage.removeItem(preference);
      else window.localStorage.setItem(preference, choice);
    } catch {
      // Storage can be disabled. The current page still keeps the choice.
      localOnly = true;
    }
  }

  function paint(x, y) {
    if (!ink || !active()) return;
    dx = x;
    dy = y;
    const key = ink + choice + (hold ? ':' + hold.stage : ':' + x + ',' + y);
    if (painted === key) return;
    painted = key;
    const svg = hold?.stage
      ? dreamSvg(ink, objects.indexOf(choice) * steps + hold.stage)
      : objectSvg(ink, choice, x, y, Boolean(hold));
    icon.href = 'data:image/svg+xml,' + encodeURIComponent(svg);
    if (!icon.isConnected) fallback.replaceWith(icon);
  }

  function look(x, y) {
    const col = Math.min(4, Math.max(0, Math.floor(5 * x / window.innerWidth)));
    const row = Math.min(2, Math.max(0, Math.floor(3 * y / window.innerHeight)));
    paint(col - 2, row - 1);
  }

  function stop() {
    release();
    session?.abort();
    session = undefined;
  }

  // Restoring focus only reconnects input. Wait for a real gesture to redraw.
  function start() {
    if (session || !active()) return;
    // Pick up a swap from another tab without listening in the background.
    if (!localOnly) {
      try {
        const name = window.localStorage.getItem(preference);
        choice = objects.includes(name) ? name : 'eye';
      } catch {
        localOnly = true;
      }
    }
    if (reduced.matches) return;
    session = new AbortController();
    const options = { capture: true, passive: true, signal: session.signal };
    let keyboard = false;
    function pointer(event) {
      if (!event.isTrusted || !active() || !event.isPrimary) return;
      if (hold && event.pointerId !== hold.pointerId) return;
      switch (event.type) {
        case 'pointerdown':
          if (event.button !== 0 || hold) return;
          beginHold(event.pointerId);
          break;
        case 'pointermove':
          if (hold && !(event.buttons & 1)) release();
          else if (!event.movementX && !event.movementY) return;
          break;
        case 'pointerup':
          if (!hold) return;
          release(event.button === 0);
          break;
        case 'pointerout':
          if (event.relatedTarget !== null) return;
          // A release outside the page might never reach this document.
        case 'pointercancel':
          if (!hold) return;
          release();
          paint(dx, dy);
          return;
      }
      keyboard = false;
      look(event.clientX, event.clientY);
    }
    for (const type of ['pointermove', 'pointerdown', 'pointerup', 'pointercancel', 'pointerout']) {
      document.addEventListener(type, pointer, options);
    }
    document.addEventListener('keydown', event => { keyboard = event.isTrusted; }, options);
    document.addEventListener('focusin', event => {
      if (!keyboard || !event.isTrusted || !active() || !event.target.matches('a[href],button,input,select,textarea,[tabindex="0"]')) return;
      const box = event.target.getBoundingClientRect();
      look(box.left + box.width / 2, box.top + box.height / 2);
    }, options);
  }

  const lifecycle = new AbortController();
  const options = { signal: lifecycle.signal };
  window.addEventListener('blur', stop, options);
  window.addEventListener('pagehide', stop, options);
  window.addEventListener('focus', start, options);
  window.addEventListener('pageshow', start, options);
  document.addEventListener('visibilitychange', () => active() ? start() : stop(), options);
  reduced.addEventListener('change', () => {
    if (reduced.matches) {
      stop();
      paint(0, 0);
    } else start();
  }, options);
  start();

  return {
    color(value) {
      ink = value;
      if (reduced.matches) paint(0, 0);
      else paint(dx, dy);
    },
    dispose() {
      stop();
      lifecycle.abort();
      if (icon.isConnected) icon.replaceWith(fallback);
    }
  };
}
