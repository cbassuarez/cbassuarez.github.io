// The iris moves in whole pixels inside a fixed 16 × 16 outline.
export function eyeSvg(ink, x = 0, y = 0) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="32" height="32" shape-rendering="crispEdges">
  <path d="M5 3H11V4H13V5H14V6H15V7H16V9H15V10H14V11H13V12H11V13H5V12H3V11H2V10H1V9H0V7H1V6H2V5H3V4H5Z"/>
  <clipPath id="lid"><path d="M5 4H11V5H13V6H14V7H15V9H14V10H13V11H11V12H5V11H3V10H2V9H1V7H2V6H3V5H5Z"/></clipPath>
  <g clip-path="url(#lid)">
    <rect width="16" height="16" fill="white"/>
    <g transform="translate(${x} ${y})">
      <path fill="${ink}" d="M6 4H10V5H11V6H12V10H11V11H10V12H6V11H5V10H4V6H5V5H6Z"/>
      <path fill="white" opacity=".22" d="M6 10H10V12H6Z"/>
      <path d="M6 6H10V10H6Z"/>
      <path fill="white" d="M6 6H8V8H6Z"/>
    </g>
  </g>
</svg>`;
}

function frame(art) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="32" height="32" shape-rendering="crispEdges">${art}</svg>`;
}

function closedEye(ink) {
  return frame(`
    <path fill="white" d="M0 4H2V5H3V6H5V7H11V6H13V5H14V4H16V8H14V10H11V11H5V10H2V8H0Z"/>
    <path fill="${ink}" d="M0 5H2V6H3V7H5V8H11V7H13V6H14V5H16V7H14V8H12V9H4V8H2V7H0Z"/>
    <path d="M0 6H2V7H3V8H5V9H11V8H13V7H14V6H16V8H14V9H15V10H13V9H11V10H12V12H11V11H10V10H6V11H5V12H4V10H5V9H3V10H1V9H2V8H0Z"/>`);
}

// Hold the lid closed long enough and a smaller eye looks out of Anteroom.
function door(ink, stage) {
  const ajar = stage === 1;
  const panel = ajar
    ? 'M8 3H10V2H12V1H14V15H13V14H11V13H9V12H8Z'
    : 'M11 3H12V2H13V1H14V15H13V14H12V13H11Z';
  const peek = stage < 3 ? '' : `
    <g transform="translate(${stage === 3 ? 3 : 0} 0)">
      <path d="M6 4H10V5H11V6H12V9H11V10H10V11H6V10H5V9H4V6H5V5H6Z"/>
      <path fill="white" d="M6 5H10V6H11V9H10V10H6V9H5V6H6Z"/>
      <path fill="${ink}" d="M6 5H9V6H10V9H9V10H6Z"/>
      <path d="M7 6H9V9H7Z"/><path fill="white" d="M6 6H8V7H6Z"/>
    </g>`;
  return frame(`
    <path d="M2 0H15V16H13V15H12V14H11V13H10V14H9V15H8V16H0V13H1V12H2Z"/>
    <path fill="#ffdc6a" d="${ajar ? 'M3 1H14V12H7V15H1V13H2V12H3Z' : 'M3 1H14V12H10V13H9V14H8V15H1V13H2V12H3Z'}"/>
    <path fill="#fff4bf" d="M3 2H12V11H3Z"/>
    ${peek}
    <path fill="${ink}" d="${panel}"/>
    <path fill="white" d="M${ajar ? 9 : 12} 7h1v1h-1Z"/>`);
}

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

  // Only the next frame is scheduled. The last frame stays still until release.
  const delays = [2200, 260, 320, 240];
  function beginHold(pointerId) {
    const press = { pointerId, stage: 0 };
    hold = press;
    function advance() {
      if (hold !== press || !active() || reduced.matches) return;
      press.stage++;
      paint(dx, dy);
      if (press.stage < delays.length) press.timer = setTimeout(advance, delays[press.stage]);
    }
    press.timer = setTimeout(advance, delays[0]);
  }

  function release() {
    if (!hold) return;
    clearTimeout(hold.timer);
    hold = undefined;
  }

  function paint(x, y) {
    if (!ink || !active()) return;
    dx = x;
    dy = y;
    const key = hold ? ink + ':' + hold.stage : ink + ':' + x + ',' + y;
    if (painted === key) return;
    painted = key;
    const svg = !hold ? eyeSvg(ink, x, y)
      : hold.stage === 0 ? closedEye(ink) : door(ink, hold.stage);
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
    if (session || !active() || reduced.matches) return;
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
          release();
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
