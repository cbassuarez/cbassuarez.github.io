// Generate crawlable HTML from the same application people use. This build
// never contacts production APIs, joins live rooms, or transmits form data.
import assert from 'node:assert/strict';
import { access, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { SEO_PAGES, getSeoPage, SITE_ORIGIN } from '../src/seo-pages.js';
import { replaceSeoHead } from '../src/seo.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = path.resolve(root, process.env.SEO_DIST_DIR || 'dist');
const reportPath = path.resolve(root, process.env.SEO_BUILD_REPORT || 'scripts/.cache/seo-build-report.json');
const template = await readFile(path.join(dist, 'index.html'), 'utf8');
const rootMarker = '<div id="root"></div>';
assert.ok(template.includes(rootMarker), 'Build SEO from a fresh Vite output, before any earlier prerender');

async function chromiumPath() {
  const candidates = [process.env.CHROME_PATH, process.env.PUPPETEER_EXECUTABLE_PATH,
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium',
    '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
  for (const candidate of candidates) {
    try { await access(candidate, constants.X_OK); return candidate; } catch { /* next explicit executable */ }
  }
  throw new Error('SEO prerender requires Chrome. Set CHROME_PATH to an installed executable; no head-only fallback is generated.');
}

function outputPath(route) {
  const filename = /\.[a-z0-9]+$/i.test(route) ? route : `${route.replace(/\/$/, '')}/index.html`;
  return path.join(dist, filename.replace(/^\//, ''));
}
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8', '.pdf': 'application/pdf', '.woff2': 'font/woff2' };
const spaRoutes = new Set(SEO_PAGES.filter(page => ['spa', 'alias', 'utility'].includes(page.format))
  .filter(page => page.path !== '/works-console/').map(page => page.path));
const server = createServer(async (request, response) => {
  if (!['GET', 'HEAD'].includes(request.method)) { response.writeHead(405); response.end(); return; }
  try {
    const route = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const candidate = outputPath(route);
    if (candidate !== dist && !candidate.startsWith(`${dist}${path.sep}`)) throw new Error('invalid path');
    let body, extension = path.extname(candidate);
    try {
      if (!(await stat(candidate)).isFile()) throw new Error('not a file');
      body = await readFile(candidate);
    } catch {
      if (spaRoutes.has(route) || route === '/__seo_not_found__/') { body = template; extension = '.html'; }
      else { response.writeHead(404); response.end('Not found'); return; }
    }
    response.setHeader('Content-Type', mime[extension] || 'application/octet-stream');
    response.setHeader('Cache-Control', 'no-store');
    response.writeHead(200); response.end(request.method === 'HEAD' ? undefined : body);
  } catch { response.writeHead(400); response.end('Invalid request'); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const sourceHashes = Object.fromEntries(await Promise.all([
  'src/seo-pages.js', 'src/seo.js', 'src/App.jsx', 'public/works-console/app.js'
].map(async filename => [filename, createHash('sha256').update(await readFile(path.join(root, filename))).digest('hex')])));
const report = { startedAt: new Date().toISOString(), origin, chromium: null, routes: [],
  sourceHashes, allowedOrigins: [origin], externalRequestsAllowed: 0, blockedRequests: [], pageErrors: [], pass: false };
const generated = new Map();
let browser;

function installBuildGuards(allowedOrigin) {
  const record = (kind, raw) => {
    let url; try { const parsed = new URL(String(raw), location.href); url = parsed.origin + parsed.pathname; } catch { url = 'invalid'; }
    window.__SEO_BUILD__.blocked.push({ kind, url });
  };
  window.__SEO_BUILD__ = { blocked: [] };
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input, options = {}) => {
    const raw = typeof input === 'string' || input instanceof URL ? String(input) : input.url;
    const url = new URL(raw, location.href), method = String(options.method || input?.method || 'GET').toUpperCase();
    if (['data:', 'blob:'].includes(url.protocol) || (url.origin === allowedOrigin && ['GET', 'HEAD'].includes(method))) return nativeFetch(input, options);
    record('fetch', raw);
    // Initial loading is truthful. Inventing an offline/error response during
    // a build would turn an isolation fixture into published site content.
    return new Promise(() => {});
  };
  const NativeXHR = window.XMLHttpRequest;
  window.XMLHttpRequest = class extends NativeXHR {
    open(method, raw, ...rest) {
      const url = new URL(String(raw), location.href);
      this.seoBlocked = url.origin !== allowedOrigin || !['GET', 'HEAD'].includes(String(method).toUpperCase());
      if (this.seoBlocked) { record('xhr', raw); return; }
      return super.open(method, raw, ...rest);
    }
    send(...args) { if (!this.seoBlocked) return super.send(...args); }
    setRequestHeader(...args) { if (!this.seoBlocked) return super.setRequestHeader(...args); }
    abort() { if (!this.seoBlocked) return super.abort(); }
  };
  const NativeSocket = window.WebSocket;
  // Keep an inert pending socket, preserving the initial connection state
  // without constructing a live one or manufacturing a room/error response.
  window.WebSocket = class extends EventTarget {
    static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
    readyState = 0; bufferedAmount = 0; extensions = ''; protocol = ''; binaryType = 'blob';
    constructor(raw, ...args) {
      super();
      const url = new URL(String(raw), location.href), allowed = new URL(allowedOrigin);
      if (url.hostname === allowed.hostname && url.port === allowed.port && url.protocol === 'ws:') return new NativeSocket(raw, ...args);
      this.url = url.href; record('websocket', raw);
    }
    send() { throw new DOMException('Socket is closed during the SEO build', 'InvalidStateError'); }
    close() { this.readyState = 3; }
  };
  const NativeEventSource = window.EventSource;
  if (NativeEventSource) window.EventSource = class extends EventTarget {
    static CONNECTING = 0; static OPEN = 1; static CLOSED = 2;
    readyState = 0; withCredentials = false;
    constructor(raw, options) {
      super(); const url = new URL(String(raw), location.href);
      if (url.origin === allowedOrigin) return new NativeEventSource(raw, options);
      this.url = url.href; record('eventsource', raw);
    }
    close() { this.readyState = 2; }
  };
  if (navigator.sendBeacon) navigator.sendBeacon = raw => { record('beacon', raw); return false; };
}

async function pageFor(route, callback) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.setDefaultTimeout(12000); page.setDefaultNavigationTimeout(20000);
  await page.setViewport({ width: 1365, height: 900 });
  await page.evaluateOnNewDocument(installBuildGuards, origin);
  await page.setRequestInterception(true);
  page.on('request', request => {
    const url = new URL(request.url());
    if (['data:', 'blob:', 'about:'].includes(url.protocol)
      || (url.origin === origin && ['GET', 'HEAD'].includes(request.method()))) void request.continue().catch(() => {});
    else {
      report.blockedRequests.push({ route, kind: 'http', method: request.method(), url: url.origin + url.pathname });
      void request.abort('blockedbyclient').catch(() => {});
    }
  });
  page.on('pageerror', error => report.pageErrors.push({ route, error: String(error) }));
  try {
    await page.goto(origin + route, { waitUntil: 'networkidle0' });
    const result = await callback(page);
    for (const frame of page.frames()) {
      try {
        const blocked = await frame.evaluate(() => window.__SEO_BUILD__?.blocked || []);
        report.blockedRequests.push(...blocked.map(event => ({ route, ...event })));
      } catch { /* detached frame after a normal route redirect */ }
    }
    return result;
  } finally { await context.close(); }
}

function snapshotRoot(page, selector = '#root') {
  return page.$eval(selector, (element, buildOrigin) => {
    const clone = element.cloneNode(true);
    clone.querySelectorAll('script').forEach(script => script.remove());
    for (const node of clone.querySelectorAll('*')) {
      for (const attribute of [...node.attributes]) {
        if (/^on/i.test(attribute.name)) node.removeAttribute(attribute.name);
        else if (attribute.value.includes(buildOrigin)) node.setAttribute(attribute.name, attribute.value.split(buildOrigin).join(''));
      }
    }
    const text = clone.cloneNode(true);
    text.querySelectorAll('script, style').forEach(node => node.remove());
    return { html: clone.outerHTML, words: (text.textContent || '').trim().split(/\s+/).filter(Boolean).length };
  }, origin);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

async function addWorksFallback(snapshot) {
  const data = JSON.parse(await readFile(path.join(root, '.prae/works.json'), 'utf8'));
  const items = data.works.map(work => `<li><a href="/works/#work-${Number(work.id)}">${escapeHtml(work.title)}</a>${work.oneliner ? ` — ${escapeHtml(work.oneliner)}` : ''}</li>`).join('\n');
  const fallback = `<noscript><section aria-label="Works catalogue"><h2>Works</h2><ul>${items}</ul></section></noscript>`;
  snapshot.html = snapshot.html.replace(/<\/div>$/, `${fallback}</div>`);
  snapshot.words += data.works.reduce((count, work) => count + `${work.title} ${work.oneliner || ''}`.trim().split(/\s+/).length, 1);
  return snapshot;
}

try {
  browser = await puppeteer.launch({ executablePath: await chromiumPath(), headless: true,
    args: ['--mute-audio', ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage'] : [])] });
  report.chromium = await browser.version();
  for (const entry of SEO_PAGES) {
    if (entry.format === 'spa' && entry.prerender) {
      let snapshot = await pageFor(entry.path, async page => {
        await page.waitForFunction(() => (document.querySelector('#root')?.textContent || '').trim().length > 30);
        return snapshotRoot(page);
      });
      if (entry.path === '/works/') snapshot = await addWorksFallback(snapshot);
      const html = replaceSeoHead(template.replace(rootMarker, snapshot.html), entry);
      generated.set(entry.path, html);
      report.routes.push({ path: entry.path, format: entry.format, prerender: true, words: snapshot.words });
    } else if (entry.path === '/works-console/' && entry.prerender) {
      const source = await readFile(outputPath(entry.path), 'utf8');
      const works = JSON.parse(await readFile(path.join(root, '.prae/works.json'), 'utf8')).works;
      const snapshot = await pageFor('/works-console/index.html?nostyle=1&headless=1&embedded=1', async page => {
        await page.waitForFunction(count => document.querySelectorAll('#works-console .wc-output > .row[data-work-index]').length === count, {}, works.length);
        return snapshotRoot(page, '#works-console .wc-output');
      });
      const marker = /<div\b[^>]*class="wc-output"[^>]*><\/div>/;
      assert.ok(marker.test(source), 'Works console template must start with an empty output container');
      let html = source.replace(marker, snapshot.html.replace(/^<div\b/, '<div data-seo-prerender="catalog"'));
      // The new markup must never boot an older cached module that would append
      // another catalogue. Data and interactive code are versioned together.
      for (const script of ['script.js', 'app.js']) {
        const bytes = await readFile(path.join(dist, 'works-console', script));
        const version = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
        html = html.replace(new RegExp(`(src=["']\\./${script.replace('.', '\\.')}\\b)(?:\\?[^"']*)?(["'])`, 'g'), (_match, prefix, quote) => `${prefix}?v=${version}${quote}`);
      }
      generated.set(entry.path, replaceSeoHead(html, entry));
      report.routes.push({ path: entry.path, format: entry.format, prerender: true, words: snapshot.words, catalogCount: works.length });
    } else {
      let html;
      try { html = await readFile(outputPath(entry.path), 'utf8'); }
      catch {
        assert.ok(['alias', 'utility'].includes(entry.format), `Missing static document for ${entry.path}`);
        html = template;
      }
      generated.set(entry.path, replaceSeoHead(html, entry));
      report.routes.push({ path: entry.path, format: entry.format, prerender: false });
    }
  }
  const missing = getSeoPage('/404.html');
  const snapshot = await pageFor('/__seo_not_found__/', async page => {
    await page.waitForFunction(() => (document.querySelector('#root')?.textContent || '').trim().length > 10);
    return snapshotRoot(page);
  });
  const notFound = { ...missing, path: '/404.html', canonical: null, indexable: false, robots: 'noindex,follow' };
  generated.set('/404.html', replaceSeoHead(template.replace(rootMarker, snapshot.html), notFound));

  assert.equal(report.pageErrors.length, 0, `Prerender page errors: ${JSON.stringify(report.pageErrors)}`);
  for (const [route, html] of generated) {
    const target = outputPath(route); await mkdir(path.dirname(target), { recursive: true }); await writeFile(target, html);
  }
  const canonicalUrls = [...new Set(SEO_PAGES.filter(page => page.indexable && !/(?:^|,)noindex(?:,|$)/i.test(page.robots))
    .map(page => page.canonical).filter(Boolean))];
  assert.ok(canonicalUrls.every(url => new URL(url).origin === SITE_ORIGIN), 'Sitemap contains only this site’s canonical origin');
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${canonicalUrls.map(url => `  <url><loc>${escapeHtml(url)}</loc></url>`).join('\n')}\n</urlset>\n`;
  await writeFile(path.join(dist, 'sitemap.xml'), sitemap);
  await writeFile(path.join(dist, 'robots.txt'), `# Crawl is allowed so robots can read each page's index/noindex policy.\nUser-agent: *\nAllow: /\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`);
  report.pass = true;
  console.log(`SEO: prerendered ${report.routes.filter(route => route.prerender).length} app pages; wrote ${canonicalUrls.length} canonical sitemap URLs and route-specific metadata.`);
} catch (error) { report.failure = String(error.stack || error); throw error; }
finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
  report.finishedAt = new Date().toISOString();
  await mkdir(path.dirname(reportPath), { recursive: true });
  await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
}
