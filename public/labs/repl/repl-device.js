// Keep the instrument in the visible viewport, including Safari's keyboard,
// and preserve the distinction between touching transport and editing a score.
(function (root) {
  'use strict';
  document.documentElement.classList.add('repl-responsive');
  let input = root.matchMedia('(any-pointer: coarse)').matches ? 'touch' : 'keyboard';
  document.addEventListener('pointerdown', function (event) {
    input = event.pointerType === 'touch' || event.pointerType === 'pen' ? 'touch' : 'mouse';
  }, true);
  document.addEventListener('keydown', function () { input = 'keyboard'; }, true);
  root.ReplDevice = { shouldFocusEditor: function () { return input !== 'touch'; } };

  function updateViewport() {
    const viewport = root.visualViewport;
    const style = document.documentElement.style;
    style.setProperty('--repl-viewport-height', (viewport ? viewport.height : root.innerHeight) + 'px');
    style.setProperty('--repl-viewport-top', (viewport ? viewport.offsetTop : 0) + 'px');
    // A panel must move above a keyboard that is already open, rather than
    // sit halfway down the layout viewport underneath it.
  }
  updateViewport();
  root.addEventListener('resize', updateViewport, { passive: true });
  if (root.visualViewport) {
    root.visualViewport.addEventListener('resize', updateViewport, { passive: true });
    root.visualViewport.addEventListener('scroll', updateViewport, { passive: true });
  }
})(window);
