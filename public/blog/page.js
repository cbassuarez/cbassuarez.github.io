// One script per document. A fragment jump or a page restored from the
// back/forward cache does not create another page view.
(() => {
  const here = document.querySelector('link[rel="canonical"]');
  const from = document.getElementById('blog-return');
  const count = document.getElementById('blog-views');
  if (!here || !from || !count) return;
  const path = new URL(here.href).pathname;
  const normalize = path => path.replace(/\/index\.html$/, '/').replace(/\/$/, '') || '/';

  // Always leave a plain, working /blog/ link for new or external arrivals.
  // Keep the referrer's URL in the browser. Only the article path goes to the counter.
  if (document.referrer) {
    try {
      const previous = new URL(document.referrer);
      const parent = normalize(previous.pathname);
      if (previous.origin === location.origin && parent !== normalize(path) && parent !== '/blog') {
        if (parent === '/blog/continue' && path === '/blog/continue/zeroth-order.html') {
          previous.hash = 'fn6';
        }
        const last = parent.split('/').pop();
        const label = last ? decodeURIComponent(last).replace(/\.html$/, '').replace(/[-_]/g, ' ') : 'seb suarez';
        from.textContent = label.slice(0, 60);
        from.href = previous.href;
      }
    } catch { /* Retain the static breadcrumb for a malformed referral. */ }
  }

  const endpoint = new URL('https://seb-feed.cbassuarez.workers.dev/api/blog/views');
  endpoint.searchParams.set('page', path);
  async function showViews(method) {
    try {
      const response = await fetch(endpoint, {
        method, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
        keepalive: true
      });
      if (!response.ok) return;
      const { value } = await response.json();
      if (!Number.isSafeInteger(value) || value < 1) return;
      count.textContent = value.toLocaleString('en-US') + (value === 1 ? ' view' : ' views');
      count.hidden = false;
    } catch { /* Reading still works offline. */ }
  }
  if (document.prerendering) {
    document.addEventListener('prerenderingchange', () => showViews('POST'), { once: true });
  } else {
    showViews('POST');
  }
  window.addEventListener('pageshow', event => {
    if (event.persisted) showViews('GET');
  });
})();
