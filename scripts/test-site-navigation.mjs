// Focused browser regression for the persistent native-HTML site shell.
// Run against a local Vite server. Remote reads are mocked and writes blocked.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const baseUrl = process.env.SITE_TEST_URL || 'http://127.0.0.1:5178';
const executablePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const origin = new URL(baseUrl).origin;
const browser = await puppeteer.launch({ executablePath, headless: true });
const pageErrors = [];
const mockedRequests = [];
const report = [];
const viewportReport = [];
const screenshots = [];
const screenshotDirectory = process.env.SITE_TEST_SCREENSHOT_DIR;
const statusText = 'Building a shared place for listening, writing, and returning.\nThe newest browser pieces connect live public state with the work itself; the sidebar keeps its place while you move through the site.\nA longer update remains readable at smaller window sizes, with the content and navigation scrolling inside their own panes and the footer staying in view.';
const feedFixture = Array.from({ length: 45 }, (_, index) => ({
  source: 'github',
  text: `Feed regression entry ${index + 1}: a harmless local fixture long enough to prove that the lower entries remain reachable inside the content panel.`,
  at: new Date(Date.parse('2026-12-03T04:30:00.000Z') - index * 60000).toISOString(),
}));
const guestbookFixture = Array.from({ length: 45 }, (_, index) => ({
  name: `Local reader ${index + 1}`,
  message: `Guestbook regression entry ${index + 1}: this mocked message exercises an ordinary long page without sending a public post.`,
  at: '2026-12-03T04:30:00.000Z',
}));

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
      void request.abort().catch(() => {});
      return;
    }
    if (url.pathname.startsWith('/api/')) {
      mockedRequests.push(`${method} ${url.pathname}`);
      let body = {};
      if (url.pathname === '/api/hit') body = { value: 1234, since: '2025-12-11' };
      else if (url.pathname === '/api/status') body = { status: { text: statusText, at: '2026-12-03T04:30:00.000Z' } };
      else if (url.pathname === '/api/feed') body = { items: feedFixture, sources: { github: { status: 'ok' } }, currentActivity: null };
      else if (url.pathname === '/api/guestbook') body = { entries: guestbookFixture };
      else if (url.pathname === '/api/board') body = { posts: [] };
      else if (url.pathname === '/api/contact-config') body = { turnstileSiteKey: '' };
      else if (url.pathname.startsWith('/api/tmayd/')) body = { intakeOpen: false, printingOpen: false, archiveOpen: true, status: 'inactive' };
      void request.respond({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' },
        body: JSON.stringify(body),
      }).catch(() => {});
      return;
    }
    if (url.origin !== origin && !['data:', 'blob:'].includes(url.protocol)) {
      void request.abort().catch(() => {});
      return;
    }
    void request.continue().catch(() => {});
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
      sameFooter: marker?.footer === document.querySelector('.site-footer'),
      leftScroll: left?.scrollTop,
      rightScroll: right?.scrollTop,
      left: box(left),
      header: box(header),
      title: document.title,
      color: header?.querySelector('a') ? getComputedStyle(header.querySelector('a')).color : null,
    };
  });
}

async function waitForPaint(page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function viewportMetrics(page) {
  return page.evaluate(() => {
    const box = (selector) => {
      const node = document.querySelector(selector);
      if (!node) return null;
      const { x, y, width, height, bottom, right } = node.getBoundingClientRect();
      return { x, y, width, height, bottom, right };
    };
    return {
      width: innerWidth,
      height: innerHeight,
      scrollX,
      scrollY,
      documentHeight: document.documentElement.scrollHeight,
      bodyHeight: document.body.scrollHeight,
      documentWidth: document.documentElement.scrollWidth,
      body: box('.site-body'),
      header: box('.shell-header'),
      siteHeader: box('.site-header'),
      paneGrid: box('.shell-panes'),
      footer: box('.site-footer'),
      left: box('.shell-left-pane'),
      right: box('.shell-right-pane'),
    };
  });
}

// The all-time page-view counter must be on screen when the homepage opens,
// without scrolling any panel.
async function assertHitCounterVisible(page, label) {
  await page.waitForFunction(() => [...document.querySelectorAll('p')]
    .some((node) => node.textContent.includes('page views (all time): 1234')));
  const placement = await page.evaluate(() => {
    const node = [...document.querySelectorAll('p')]
      .find((candidate) => candidate.textContent.includes('page views (all time): 1234'));
    const box = node.getBoundingClientRect();
    let owner = node.parentElement;
    while (owner && !['auto', 'scroll'].includes(getComputedStyle(owner).overflowY)) owner = owner.parentElement;
    const bounds = owner ? owner.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
    return {
      text: node.textContent.replace(/\s+/g, ' ').trim(),
      visible: box.height > 0 && box.top >= Math.max(0, bounds.top) - 1 && box.bottom <= Math.min(window.innerHeight, bounds.bottom) + 1,
    };
  });
  assert.ok(placement.visible, `${label}: page-view counter is visible on load`);
  assert.match(placement.text, /counted since Dec 11, 2025/, `${label}: counter says when counting began`);
}

// The sidebar picks a denser form until it fits its pane without scrolling.
async function sidebarFit(page) {
  return page.evaluate(() => {
    const pane = document.querySelector('.shell-left-pane');
    const portrait = pane.querySelector('img');
    return {
      fits: pane.scrollHeight <= pane.clientHeight,
      paneHeight: pane.clientHeight,
      contentHeight: pane.scrollHeight,
      portrait: portrait ? portrait.width : 0,
      lists: pane.querySelectorAll('ul').length,
    };
  });
}

async function assertSidebarStill(page, label) {
  await page.evaluate(() => {
    document.querySelector('.shell-right-pane').scrollTop = 0;
  });
  const before = await viewportMetrics(page);
  const bounds = await (await page.$('.shell-left-pane')).boundingBox();
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + Math.min(bounds.height / 2, 60));
  await page.mouse.wheel({ deltaY: 650 });
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 120)));
  const after = await viewportMetrics(page);
  assert.ok(await page.evaluate(() => document.querySelector('.shell-left-pane').scrollTop === 0), `${label}: fitted sidebar does not scroll`);
  assert.ok(await page.evaluate(() => document.querySelector('.shell-right-pane').scrollTop <= 1), `${label}: wheel over the sidebar does not move the content pane`);
  assert.ok(Math.abs(after.scrollY) <= 1, `${label}: wheel over the sidebar does not scroll the document`);
  assertBox(after.footer, before.footer, `${label}: footer while sidebar receives wheel`);
}

async function assertBoundedViewport(page, label, desktop) {
  const geometry = await viewportMetrics(page);
  assert.ok(geometry.documentHeight <= geometry.height + 1, `${label}: document height fits viewport (${geometry.documentHeight}/${geometry.height})`);
  assert.ok(geometry.bodyHeight <= geometry.height + 1, `${label}: body height fits viewport (${geometry.bodyHeight}/${geometry.height})`);
  assert.ok(geometry.documentWidth <= geometry.width + 1, `${label}: document width fits viewport`);
  assert.ok(Math.abs(geometry.scrollX) <= 1 && Math.abs(geometry.scrollY) <= 1, `${label}: document stays at its origin`);
  assert.ok(geometry.footer && geometry.footer.height > 0, `${label}: footer exists`);
  assert.ok(geometry.footer.y >= -1 && geometry.footer.bottom <= geometry.height + 1, `${label}: footer remains fully visible`);
  assert.ok(geometry.body && geometry.body.height > 40, `${label}: body has usable viewport space`);
  assert.ok(geometry.body.y >= -1 && geometry.body.bottom <= geometry.footer.y + 1, `${label}: body ends before footer`);
  if (desktop) {
    assert.ok(geometry.siteHeader && geometry.siteHeader.y >= geometry.body.y - 1 && geometry.siteHeader.bottom <= geometry.body.bottom + 1, `${label}: header stays visible inside body`);
    assert.ok(geometry.paneGrid && geometry.paneGrid.y >= geometry.siteHeader.bottom - 1, `${label}: panes begin after header`);
    assert.ok(geometry.left && geometry.right, `${label}: both desktop panes exist`);
    assert.ok(Math.abs(geometry.left.y - geometry.right.y) <= 1 && Math.abs(geometry.left.height - geometry.right.height) <= 1, `${label}: panes share a row and height`);
    for (const pane of [geometry.left, geometry.right]) {
      assert.ok(pane.y >= geometry.paneGrid.y - 1 && pane.bottom <= geometry.paneGrid.bottom + 1, `${label}: pane stays inside body`);
      assert.ok(pane.height >= geometry.paneGrid.height - 26, `${label}: pane fills available body height`);
    }
  } else {
    assert.equal(geometry.left, null, `${label}: mobile has no desktop sidebar`);
  }
  await page.evaluate(() => window.scrollTo(100000, 100000));
  assert.ok(await page.evaluate(() => Math.abs(scrollX) <= 1 && Math.abs(scrollY) <= 1), `${label}: document cannot be scrolled programmatically`);
  return geometry;
}

async function wheelPanel(page, selector, otherSelector, label) {
  await page.evaluate((selected, other) => {
    document.querySelector(selected).scrollTop = 0;
    const neighbor = other && document.querySelector(other);
    if (neighbor) neighbor.scrollTop = 0;
  }, selector, otherSelector);
  const before = await viewportMetrics(page);
  const panel = await page.$(selector);
  assert.ok(panel, `${label}: scroll panel exists`);
  const bounds = await panel.boundingBox();
  assert.ok(bounds && bounds.height > 20, `${label}: panel is visible`);
  await page.mouse.move(bounds.x + Math.max(8, bounds.width - 20), bounds.y + Math.min(bounds.height / 2, 60));
  await page.mouse.wheel({ deltaY: 240 });
  await page.waitForFunction((selected) => document.querySelector(selected).scrollTop > 1, {}, selector);
  if (otherSelector) assert.ok(await page.evaluate((other) => document.querySelector(other).scrollTop <= 1, otherSelector), `${label}: neighboring pane stays still`);
  const moved = await viewportMetrics(page);
  assertBox(moved.footer, before.footer, `${label}: footer during wheel`);
  if (before.siteHeader) assertBox(moved.siteHeader, before.siteHeader, `${label}: header during wheel`);
  assert.ok(Math.abs(moved.scrollY) <= 1, `${label}: wheel does not scroll document`);

  for (const [edge, deltaY] of [['bottom', 650], ['top', -650]]) {
    await page.evaluate((selected, atBottom) => {
      const node = document.querySelector(selected);
      node.scrollTop = atBottom ? node.scrollHeight : 0;
    }, selector, edge === 'bottom');
    await page.mouse.wheel({ deltaY });
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 120)));
    const boundary = await viewportMetrics(page);
    assert.ok(Math.abs(boundary.scrollY) <= 1 && boundary.documentHeight <= boundary.height + 1, `${label}: ${edge} wheel stays inside viewport`);
    assertBox(boundary.footer, before.footer, `${label}: footer at ${edge} edge`);
    if (before.siteHeader) assertBox(boundary.siteHeader, before.siteHeader, `${label}: header at ${edge} edge`);
    if (otherSelector) assert.ok(await page.evaluate((other) => document.querySelector(other).scrollTop <= 1, otherSelector), `${label}: ${edge} wheel does not chain into neighboring pane`);
  }
}

async function wheelFooter(page, label) {
  const before = await viewportMetrics(page);
  const footer = before.footer;
  await page.mouse.move(footer.x + footer.width / 2, footer.y + footer.height / 2);
  await page.mouse.wheel({ deltaY: 900 });
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 120)));
  const after = await viewportMetrics(page);
  assertBox(after.footer, before.footer, `${label}: footer wheel geometry`);
  if (before.siteHeader) assertBox(after.siteHeader, before.siteHeader, `${label}: header while footer receives wheel`);
  assert.ok(Math.abs(after.scrollY) <= 1 && after.documentHeight <= after.height + 1, `${label}: footer wheel never scrolls document`);
}

async function primaryPanelSelector(page) {
  return page.evaluate(() => {
    for (const selector of ['.site-content', '.site-body']) {
      const node = document.querySelector(selector);
      if (node && /auto|scroll/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight + 5) return selector;
    }
    return null;
  });
}

async function captureViewport(page, name) {
  if (!screenshotDirectory) return;
  await mkdir(screenshotDirectory, { recursive: true });
  const path = resolve(screenshotDirectory, `${name}.png`);
  await page.screenshot({ path, fullPage: false });
  screenshots.push(path);
}

async function targetInPanel(page, selector, panelSelector) {
  return page.evaluate((targetSelector, ownerSelector) => {
    const target = document.querySelector(targetSelector);
    const owner = document.querySelector(ownerSelector);
    if (!target || !owner || !owner.contains(target)) return false;
    const targetBox = target.getBoundingClientRect();
    const ownerBox = owner.getBoundingClientRect();
    return targetBox.top >= ownerBox.top - 1 && targetBox.bottom <= ownerBox.bottom + 1;
  }, selector, panelSelector);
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
  assert.equal(actual.sameFooter, true, `${route}: same footer node`);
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
  for (const region of ['.shell-header', '.shell-left-pane', '.site-footer']) {
    assert.ok(await page.$(region + ' a[href="/blog/"]'), `Blog is reachable from ${region}`);
  }
  await page.waitForFunction((text) => document.body.textContent.includes(text), {}, statusText);
  await page.evaluate(async () => {
    await Promise.all([...document.images].map((image) => image.decode().catch(() => {})));
    const left = document.querySelector('.shell-left-pane');
    window.__siteNavigationRegression = {
      document,
      left,
      header: document.querySelector('.shell-header'),
      footer: document.querySelector('.site-footer'),
    };
  });
  const baseline = await snapshot(page);
  await assertBoundedViewport(page, 'Initial desktop with multiline status', true);
  const initialFit = await sidebarFit(page);
  assert.ok(initialFit.fits, `Initial desktop sidebar fits without scrolling (${initialFit.contentHeight}/${initialFit.paneHeight})`);
  assert.ok(initialFit.portrait > 0, 'Initial desktop sidebar keeps the operator portrait');
  await assertHitCounterVisible(page, 'Initial desktop');
  let previousTitle = baseline.title;
  for (const route of ['/about', '/press', '/portfolio', '/portfolio/nus', '/board', '/contact', '/labs', '/']) {
    await page.evaluate(() => {
      const right = document.querySelector('.shell-right-pane');
      right.scrollTop = Math.min(160, right.scrollHeight - right.clientHeight);
    });
    await clickRoute(page, route);
    const current = await snapshot(page);
    assertPersistent(current, baseline, route);
    await assertBoundedViewport(page, route, true);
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
      { label: 'static blog', href: '/blog/' },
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

  await clickRoute(page, '/');
  for (const viewport of [
    { width: 1365, height: 1000 },
    { width: 1280, height: 720 },
    { width: 1024, height: 600 },
    { width: 1000, height: 480 },
  ]) {
    await page.setViewport(viewport);
    await waitForPaint(page);
    const label = `desktop ${viewport.width}x${viewport.height}`;
    const fit = await sidebarFit(page);
    // Windows at least 1280x600 must hold the whole sidebar; smaller ones may scroll it.
    if (viewport.width >= 1280 && viewport.height >= 600) {
      assert.ok(fit.fits, `${label}: sidebar fits without scrolling (${fit.contentHeight}/${fit.paneHeight})`);
      await assertHitCounterVisible(page, label);
    }
    const geometry = await assertBoundedViewport(page, label, true);
    if (fit.fits) await assertSidebarStill(page, `${label} left`);
    else await wheelPanel(page, '.shell-left-pane', '.shell-right-pane', `${label} left`);
    await wheelPanel(page, '.shell-right-pane', '.shell-left-pane', `${label} right`);
    await wheelFooter(page, label);
    viewportReport.push({ label, bodyHeight: geometry.body.height, paneHeight: geometry.right.height, footerHeight: geometry.footer.height, sidebar: fit });
    await captureViewport(page, `desktop-${viewport.width}x${viewport.height}`);
  }

  // Growing the window again restores the fuller sidebar it started with.
  await page.setViewport({ width: 1365, height: 1000 });
  await waitForPaint(page);
  const restoredFit = await sidebarFit(page);
  assert.ok(restoredFit.fits, 'Sidebar fits after the window grows again');
  assert.equal(restoredFit.portrait, initialFit.portrait, 'Sidebar portrait returns to its size after the window grows again');
  assert.equal(restoredFit.lists, initialFit.lists, 'Sidebar lists return after the window grows again');

  await clickRoute(page, '/works');
  await page.waitForSelector('iframe[title="Works"]');
  assert.equal(await page.$('.shell-left-pane'), null, '/works keeps its existing standalone layout');
  assert.equal(await page.evaluate(() => window.__siteNavigationRegression?.document === document), true, '/works transition stays in the same Document');
  await page.evaluate(() => {
    // Bound the standalone scroll fixture independently of catalogue loading
    // and its resize messages; no application source or live state changes.
    document.querySelector('iframe[title="Works"]').style.height = `${window.innerHeight * 2}px`;
  });
  const standalonePanel = await primaryPanelSelector(page);
  assert.ok(standalonePanel, 'Standalone route has an internal scroll panel');
  await wheelPanel(page, standalonePanel, null, 'Standalone Works panel');
  await assertBoundedViewport(page, 'Standalone Works', false);
  await clickRoute(page, '/about');
  await page.waitForSelector('.shell-left-pane');
  assert.equal(await page.evaluate(() => window.__siteNavigationRegression?.document === document), true, 'Standalone-to-shell transition stays in the same Document');
  assert.ok(await page.evaluate(() => window.scrollY <= 1), 'Standalone-to-shell transition restores the header to the top');
  assert.ok((await snapshot(page)).rightScroll <= 1, 'Standalone-to-shell transition starts right content at the top');
  await assertBoundedViewport(page, 'Return from Works', true);
  // The remounted sidebar shows the count from the one visit this load already counted.
  await page.waitForFunction(() => document.querySelector('.shell-left-pane')?.textContent.includes('page views (all time): 1234'));
  assert.equal(
    mockedRequests.filter((request) => request === 'GET /api/hit').length,
    1,
    'One page load counts one visit across routes, resizes and remounts'
  );

  for (const viewport of [{ width: 390, height: 844 }, { width: 390, height: 568 }]) {
    const mobile = await browser.newPage();
    await preparePage(mobile, viewport);
    await mobile.goto(new URL('/', baseUrl).href, { waitUntil: 'domcontentloaded' });
    await mobile.waitForSelector('.site-footer a[href="/about"]');
    assert.ok(await mobile.$('.site-body a[href="/blog/"]'), 'Mobile home links to the blog');
    assert.ok(await mobile.$('.site-footer a[href="/blog/"]'), 'Mobile footer links to the blog');
    await mobile.evaluate(() => { window.__mobileNavigationDocument = document; });
    const label = `mobile ${viewport.width}x${viewport.height}`;
    await mobile.waitForFunction(() => document.body.textContent.includes('page views (all time): 1234'));
    const geometry = await assertBoundedViewport(mobile, label, false);
    const mobilePanel = await primaryPanelSelector(mobile);
    assert.ok(mobilePanel, `${label}: primary content scrolls internally`);
    await wheelPanel(mobile, mobilePanel, null, label);
    await wheelFooter(mobile, label);
    await mobile.evaluate((selector) => { document.querySelector(selector).scrollTop = 150; }, mobilePanel);
    await mobile.evaluate(() => document.querySelector('.site-footer a[href="/about"]').click());
    await waitForRoute(mobile, '/about');
    assert.equal(await mobile.evaluate(() => window.__mobileNavigationDocument === document), true, `${label}: navigation stays in the same Document`);
    await assertBoundedViewport(mobile, `${label} about`, false);
    assert.ok(await mobile.evaluate((selector) => document.querySelector(selector).scrollTop <= 1, mobilePanel), `${label}: new route starts its internal panel at top`);
    assert.ok(await mobile.evaluate((selector) => document.activeElement === document.querySelector(selector), mobilePanel), `${label}: footer navigation focuses the new scroll owner`);
    await mobile.keyboard.press('PageDown');
    await mobile.waitForFunction((selector) => document.querySelector(selector).scrollTop > 1, {}, mobilePanel);
    await assertBoundedViewport(mobile, `${label} keyboard PageDown`, false);
    await mobile.goBack();
    await waitForRoute(mobile, '/');
    assert.equal(await mobile.evaluate(() => window.__mobileNavigationDocument === document), true, `${label}: Back stays in the same Document`);
    await assertBoundedViewport(mobile, `${label} Back`, false);
    await captureViewport(mobile, `mobile-${viewport.width}x${viewport.height}`);
    viewportReport.push({ label, bodyHeight: geometry.body.height, footerHeight: geometry.footer.height });
    await mobile.close();
  }

  for (const viewport of [{ width: 1280, height: 720 }, { width: 390, height: 568 }]) {
    const reader = await browser.newPage();
    await preparePage(reader, viewport);
    const label = `${viewport.width}x${viewport.height}`;
    for (const fixture of [
      { route: '/labs/feed', selector: 'li', text: 'Feed regression entry 45:' },
      { route: '/labs/guestbook', selector: 'tr', text: 'Guestbook regression entry 45:' },
    ]) {
      await reader.goto(new URL(fixture.route, baseUrl).href, { waitUntil: 'domcontentloaded' });
      await reader.waitForFunction((text) => document.body.textContent.includes(text), {}, fixture.text);
      await assertBoundedViewport(reader, `${label} ${fixture.route}`, false);
      const panelSelector = await primaryPanelSelector(reader);
      assert.equal(panelSelector, '.site-body', `${fixture.route}: ordinary long page uses site body scrolling`);
      await wheelPanel(reader, panelSelector, null, `${label} ${fixture.route}`);
      await reader.evaluate((selector, text, ownerSelector) => {
        const target = [...document.querySelectorAll(selector)].find((node) => node.textContent.includes(text));
        target.id = 'regression-lower-entry';
        const owner = document.querySelector(ownerSelector);
        owner.scrollTop = owner.scrollHeight;
      }, fixture.selector, fixture.text, panelSelector);
      assert.ok(await targetInPanel(reader, '#regression-lower-entry', panelSelector), `${label} ${fixture.route}: lower entries remain visible and reachable`);
      await assertBoundedViewport(reader, `${label} ${fixture.route} lower entry`, false);
      report.push({ route: fixture.route, viewport: label, lowerEntry: 'reachable' });
    }

    await reader.goto(new URL('/access#status', baseUrl).href, { waitUntil: 'domcontentloaded' });
    await reader.waitForSelector('#status > summary');
    const panelSelector = viewport.width > 768 ? '.shell-right-pane' : '.site-body';
    await reader.waitForFunction((ownerSelector) => {
      const target = document.querySelector('#status > summary');
      const owner = document.querySelector(ownerSelector);
      if (!target || !owner || !owner.contains(target)) return false;
      const targetBox = target.getBoundingClientRect();
      const ownerBox = owner.getBoundingClientRect();
      return targetBox.top >= ownerBox.top - 1 && targetBox.bottom <= ownerBox.bottom + 1;
    }, {}, panelSelector);
    assert.equal(await reader.$eval('#status', (details) => details.open), false, `${label}: direct status anchor preserves closed details`);
    assert.ok(await targetInPanel(reader, '#status > summary', panelSelector), `${label}: initial hash target is visible in its scroll owner`);
    await assertBoundedViewport(reader, `${label} direct /access#status`, viewport.width > 768);
    report.push({ route: '/access#status', viewport: label, directHash: 'visible' });
    await reader.close();
  }

  assert.deepEqual(pageErrors, [], 'No browser JavaScript errors');
  assert.ok(mockedRequests.some((request) => request.includes('/api/hit')), 'Live hit counter reads were intercepted');
  console.log(JSON.stringify({ ok: true, routes: report, nativeCases, viewports: viewportReport, screenshots, mockedRequestCount: mockedRequests.length, mobile: 'passed' }, null, 2));
} finally {
  await browser.close();
}
