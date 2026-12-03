// Focused browser regression for the persistent native-HTML site shell.
// Run against a local Vite server. Remote reads are mocked and writes blocked.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const baseUrl = process.env.SITE_TEST_URL || 'http://127.0.0.1:5178';
const executablePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const origin = new URL(baseUrl).origin;
const browser = await puppeteer.launch({ executablePath, headless: true });
const pageErrors = [];
const mockedRequests = [];
const report = [];

async function preparePage(page, viewport) {
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(10000);
  await page.setViewport(viewport);
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const url = new URL(request.url());
    const method = request.method();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      mockedRequests.push(`${method} ${url.pathname} (blocked)`);
      void request.abort();
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      mockedRequests.push(`${method} ${url.pathname}`);
      let body = {};
      if (url.pathname === '/api/hit') body = { value: 1234 };
      else if (url.pathname === '/api/status') body = { status: null };
      else if (url.pathname === '/api/feed') body = { items: [], sources: {}, currentActivity: null };
      else if (url.pathname === '/api/guestbook') body = { entries: [] };
      else if (url.pathname === '/api/board') body = { posts: [] };
      else if (url.pathname === '/api/contact-config') body = { turnstileSiteKey: '' };
      else if (url.pathname.startsWith('/api/tmayd/')) body = { intakeOpen: false, printingOpen: false, archiveOpen: true, status: 'inactive' };
      void request.respond({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' },
        body: JSON.stringify(body),
      });
      return;
    }
    if (url.origin !== origin && !['data:', 'blob:'].includes(url.protocol)) {
      void request.abort();
      return;
    }
    void request.continue();
  });
}

async function waitForRoute(page, route) {
  const destination = new URL(route, baseUrl);
  await page.waitForFunction((path, search, hash) => (
    window.location.pathname === path && window.location.search === search && window.location.hash === hash
  ), {}, destination.pathname, destination.search, destination.hash);
  // Let React commit and the route's scroll/focus effect complete.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function clickRoute(page, route) {
  const found = await page.evaluate((href) => {
    const candidates = [...document.querySelectorAll('a[href]')];
    const link = candidates.find((item) => item.getAttribute('href') === href && item.closest('.shell-header'))
      || candidates.find((item) => item.getAttribute('href') === href && item.closest('.shell-left-pane'))
      || candidates.find((item) => item.getAttribute('href') === href);
    if (!link) return false;
    // A DOM click avoids Puppeteer's automatic scroll-into-view changing the
    // left-pane scroll position before the navigation under test starts.
    link.click();
    return true;
  }, route);
  assert.ok(found, `A rendered link exists for ${route}`);
  await waitForRoute(page, route);
}

async function clickTemporaryLink(page, route) {
  await page.evaluate((href) => {
    const link = document.createElement('a');
    link.href = href;
    link.textContent = 'navigation regression';
    document.body.append(link);
    link.click();
    link.remove();
  }, route);
  await waitForRoute(page, route);
}

async function snapshot(page) {
  return page.evaluate(() => {
    const marker = window.__siteNavigationRegression;
    const left = document.querySelector('.shell-left-pane');
    const header = document.querySelector('.shell-header');
    const right = document.querySelector('.shell-right-pane');
    const box = (node) => {
      if (!node) return null;
      const { x, y, width, height } = node.getBoundingClientRect();
      return { x, y, width, height };
    };
    return {
      sameDocument: marker?.document === document,
      sameLeft: marker?.left === left,
      sameHeader: marker?.header === header,
      leftScroll: left?.scrollTop,
      rightScroll: right?.scrollTop,
      left: box(left),
      header: box(header),
      title: document.title,
      color: header?.querySelector('a') ? getComputedStyle(header.querySelector('a')).color : null,
    };
  });
}

function assertBox(actual, expected, label) {
  assert.ok(actual && expected, `${label} exists`);
  for (const key of ['x', 'y', 'width', 'height']) {
    assert.ok(Math.abs(actual[key] - expected[key]) <= 1, `${label}.${key} remains stable (${actual[key]} vs ${expected[key]})`);
  }
}

function assertPersistent(actual, baseline, route) {
  assert.equal(actual.sameDocument, true, `${route}: same Document`);
  assert.equal(actual.sameLeft, true, `${route}: same left pane node`);
  assert.equal(actual.sameHeader, true, `${route}: same header node`);
  assert.ok(Math.abs(actual.leftScroll - baseline.leftScroll) <= 1, `${route}: left scroll survives`);
  assertBox(actual.left, baseline.left, `${route}: left pane`);
  assertBox(actual.header, baseline.header, `${route}: header`);
}

try {
  const page = await browser.newPage();
  await preparePage(page, { width: 1365, height: 1000 });
  await page.goto(new URL('/', baseUrl).href, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.shell-header');
  await page.waitForSelector('.shell-left-pane img');
  await page.evaluate(async () => {
    await Promise.all([...document.images].map((image) => image.decode().catch(() => {})));
    const left = document.querySelector('.shell-left-pane');
    left.scrollTop = Math.min(100, left.scrollHeight - left.clientHeight);
    window.__siteNavigationRegression = {
      document,
      left,
      header: document.querySelector('.shell-header'),
    };
  });
  const baseline = await snapshot(page);
  assert.ok(baseline.leftScroll > 0, 'Desktop left pane has a meaningful saved scroll position');
  let previousTitle = baseline.title;
  for (const route of ['/about', '/press', '/portfolio', '/portfolio/nus', '/board', '/contact', '/labs', '/']) {
    await page.evaluate(() => {
      const right = document.querySelector('.shell-right-pane');
      right.scrollTop = Math.min(160, right.scrollHeight - right.clientHeight);
    });
    await clickRoute(page, route);
    const current = await snapshot(page);
    assertPersistent(current, baseline, route);
    assert.ok(current.rightScroll <= 1, `${route}: right pane resets`);
    assert.ok(current.title.trim(), `${route}: document has a title`);
    assert.notEqual(current.title, previousTitle, `${route}: title reflects the new route`);
    previousTitle = current.title;
    report.push({ route, title: current.title, linkColor: current.color });
  }

  await page.evaluate(() => { document.querySelector('.shell-right-pane').scrollTop = 160; });
  await clickRoute(page, '/');
  const reselectedHome = await snapshot(page);
  assertPersistent(reselectedHome, baseline, 'Reselect current home page');
  assert.ok(reselectedHome.rightScroll <= 1, 'Reselecting home resets only the right pane');

  await page.goBack();
  await waitForRoute(page, '/labs');
  assertPersistent(await snapshot(page), baseline, 'Back to /labs');
  await page.goForward();
  await waitForRoute(page, '/');
  assertPersistent(await snapshot(page), baseline, 'Forward to /');

  await clickTemporaryLink(page, '#software');
  assertPersistent(await snapshot(page), baseline, 'Same-document #software');
  const sameDocumentTargetVisible = await page.evaluate(() => {
    const target = document.getElementById('software').getBoundingClientRect();
    const pane = document.querySelector('.shell-right-pane').getBoundingClientRect();
    return target.top >= pane.top - 2 && target.top < pane.bottom;
  });
  assert.ok(sameDocumentTargetVisible, 'Same-document hash scrolls only the right pane to software');
  await page.goBack();
  await waitForRoute(page, '/');
  const backFromFragment = await snapshot(page);
  assertPersistent(backFromFragment, baseline, 'Back from same-document hash');
  assert.ok(backFromFragment.rightScroll <= 1, 'Back from software fragment resets the right pane');

  await clickRoute(page, '/about');
  await clickTemporaryLink(page, '/#software');
  assertPersistent(await snapshot(page), baseline, '/#software');
  const hashTarget = await page.evaluate(() => {
    const target = document.getElementById('software');
    const pane = document.querySelector('.shell-right-pane');
    if (!target || !pane) return null;
    const targetBox = target.getBoundingClientRect();
    const paneBox = pane.getBoundingClientRect();
    return { top: targetBox.top, bottom: targetBox.bottom, paneTop: paneBox.top, paneBottom: paneBox.bottom };
  });
  assert.ok(hashTarget, 'Cross-route software hash resolves');
  assert.ok(hashTarget.top >= hashTarget.paneTop - 2 && hashTarget.top < hashTarget.paneBottom, 'Cross-route hash scrolls the right pane to its target');

  // Inspect router cancellation before this final test listener cancels native
  // behavior. This checks exclusions without opening tabs or downloading files.
  const nativeCases = await page.evaluate(() => {
    const cases = [
      { label: 'modified click', href: '/about', event: { metaKey: true } },
      { label: 'middle button', href: '/about', event: { button: 1 } },
      { label: 'download', href: '/about', attributes: { download: '' } },
      { label: 'new tab', href: '/about', attributes: { target: '_blank' } },
      { label: 'static file', href: '/humans.txt' },
      { label: 'static lab', href: '/labs/string/index.html' },
      { label: 'external link', href: 'https://example.com/' },
      { label: 'email link', href: 'mailto:contact@cbassuarez.com' },
      { label: 'unresolved same-document hash', href: '#missing-anchor' },
    ];
    return cases.map(({ label, href, attributes = {}, event = {} }) => {
      const link = document.createElement('a');
      link.href = href;
      for (const [name, value] of Object.entries(attributes)) link.setAttribute(name, value);
      document.body.append(link);
      let prevented = null;
      const observe = (click) => {
        prevented = click.defaultPrevented;
        click.preventDefault();
      };
      document.addEventListener('click', observe, { once: true });
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...event }));
      link.remove();
      document.removeEventListener('click', observe);
      return { label, prevented };
    });
  });
  for (const result of nativeCases) assert.equal(result.prevented, false, `${result.label}: native handling preserved`);

  await clickRoute(page, '/works');
  await page.waitForSelector('iframe[title="Works"]');
  assert.equal(await page.$('.shell-left-pane'), null, '/works keeps its existing standalone layout');
  assert.equal(await page.evaluate(() => window.__siteNavigationRegression?.document === document), true, '/works transition stays in the same Document');
  await page.evaluate(() => {
    // Bound the standalone scroll fixture independently of catalogue loading
    // and its resize messages; no application source or live state changes.
    document.querySelector('iframe[title="Works"]').style.height = `${window.innerHeight * 2}px`;
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  assert.ok(await page.evaluate(() => window.scrollY > 100), 'Standalone route can scroll the outer document');
  await clickRoute(page, '/about');
  await page.waitForSelector('.shell-left-pane');
  assert.equal(await page.evaluate(() => window.__siteNavigationRegression?.document === document), true, 'Standalone-to-shell transition stays in the same Document');
  assert.ok(await page.evaluate(() => window.scrollY <= 1), 'Standalone-to-shell transition restores the header to the top');
  assert.ok((await snapshot(page)).rightScroll <= 1, 'Standalone-to-shell transition starts right content at the top');

  const mobile = await browser.newPage();
  await preparePage(mobile, { width: 390, height: 844 });
  await mobile.goto(new URL('/', baseUrl).href, { waitUntil: 'domcontentloaded' });
  await mobile.waitForSelector('a[href="/about"]');
  assert.equal(await mobile.$('.shell-left-pane'), null, 'Mobile has no desktop left pane');
  await mobile.evaluate(() => { window.__mobileNavigationDocument = document; });
  await mobile.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  assert.ok(await mobile.evaluate(() => window.scrollY > 100), 'Mobile navigation starts from a scrolled page');
  await mobile.evaluate(() => [...document.querySelectorAll('a[href="/about"]')].at(-1).click());
  await waitForRoute(mobile, '/about');
  assert.equal(await mobile.evaluate(() => window.__mobileNavigationDocument === document), true, 'Mobile navigation stays in the same Document');
  assert.equal(await mobile.$('.shell-left-pane'), null, 'Mobile navigation does not introduce the desktop shell');
  assert.ok(await mobile.evaluate(() => window.scrollY <= 1), 'Mobile footer navigation opens the new page at the top');
  await mobile.goBack();
  await waitForRoute(mobile, '/');
  assert.equal(await mobile.evaluate(() => window.__mobileNavigationDocument === document), true, 'Mobile Back stays in the same Document');

  assert.deepEqual(pageErrors, [], 'No browser JavaScript errors');
  assert.ok(mockedRequests.some((request) => request.includes('/api/hit')), 'Live hit counter reads were intercepted');
  console.log(JSON.stringify({ ok: true, routes: report, nativeCases, mockedRequestCount: mockedRequests.length, mobile: 'passed' }, null, 2));
} finally {
  await browser.close();
}
