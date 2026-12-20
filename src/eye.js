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

  function paint(x, y) {
    if (!ink || !active()) return;
    if (dx === x && dy === y && painted === ink) return;
    dx = x;
    dy = y;
    painted = ink;
    icon.href = 'data:image/svg+xml,' + encodeURIComponent(eyeSvg(ink, x, y));
    if (!icon.isConnected) fallback.replaceWith(icon);
  }

  function look(x, y) {
    const col = Math.min(4, Math.max(0, Math.floor(5 * x / window.innerWidth)));
    const row = Math.min(2, Math.max(0, Math.floor(3 * y / window.innerHeight)));
    paint(col - 2, row - 1);
  }

  function stop() {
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
      if (!event.isTrusted || !active()) return;
      if (event.type === 'pointermove' && !event.movementX && !event.movementY) return;
      keyboard = false;
      look(event.clientX, event.clientY);
    }
    document.addEventListener('pointermove', pointer, options);
    document.addEventListener('pointerdown', pointer, options);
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
