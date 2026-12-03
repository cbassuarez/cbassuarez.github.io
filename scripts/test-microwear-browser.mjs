// Isolated phone-sized Chromium QA. Workload workers are real; local battery
// endpoints are explicit test fixtures, never substitutes for visitor telemetry.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import puppeteer from 'puppeteer-core';

const testUrl = process.env.MICROWEAR_TEST_URL || 'http://127.0.0.1:5178/labs/morts/';
const executablePath = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const screenshotDirectory = process.env.MICROWEAR_SCREENSHOT_DIR;
const origin = new URL(testUrl).origin;
const browser = await puppeteer.launch({ executablePath, headless: true });
const pageErrors = [];
const results = [];
const screenshots = [];
const calls = [];
const battery = { designCapacityAh: 6, fullChargeCapacityAh: 5.7, cycleCount: 400 };
const protocol = 'microwear-battery/1';

function meterFixture(finished = false) {
  return {
    protocol, runId: 'local-browser-test-meter-run', epochOriginMs: 100000,
    state: finished ? 'finished' : 'recording', provisional: !finished,
    phase: finished ? 'finished' : 'baseline', status: 'ok', battery,
    gateFault: null, phases: [{ name: 'baseline', startMs: 0, endMs: finished ? 0 : null }],
    samples: [], sampleCount: 0, coverageRequired: 0.999, minimumPhaseSamples: 2,
    phaseCoverage: { baseline: 0, load: 0, recovery: 0 }, phaseSampleCount: { baseline: 0, load: 0, recovery: 0 },
    loadSeconds: 0, coveredLoadSeconds: 0, coverage: finished ? 1 : 0,
    grossBatteryEnergyJ: 0, backgroundBatteryEnergyJ: 0, incrementalBatteryEnergyJ: 0,
    grossBatteryDischargeAh: 0, backgroundBatteryDischargeAh: 0, incrementalBatteryDischargeAh: 0,
  };
}

async function openPhone(viewport, meterMode = 'unavailable') {
  const page = await browser.newPage();
  page.setDefaultTimeout(7000);
  page.setDefaultNavigationTimeout(10000);
  await page.setViewport({ ...viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1');
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  await page.evaluateOnNewDocument(() => {
    // Exercise a browser with no Battery Status API. This does not create or
    // fake any battery readings; hardware measurement remains unavailable.
    Object.defineProperty(navigator, 'getBattery', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'hardwareConcurrency', { value: 2, configurable: true });
    const NativeWorker = window.Worker;
    window.__microwearTestWorkers = [];
    if (NativeWorker) window.Worker = class extends NativeWorker {
      constructor(...args) {
        super(...args);
        this.testEntry = { url: String(args[0]), terminated: false, starts: [] };
        window.__microwearTestWorkers.push(this.testEntry);
      }
      postMessage(message, ...args) {
        if (message?.type === 'start') this.testEntry.starts.push({ ...message });
        return super.postMessage(message, ...args);
      }
      terminate() { this.testEntry.terminated = true; return super.terminate(); }
    };
    const anchorClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function (...args) {
      if (this.download) {
        window.__microwearTestDownload = { filename: this.download, href: this.href };
        return;
      }
      return anchorClick.apply(this, args);
    };
  });
  await page.setRequestInterception(true);
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith('/api/microwear/')) {
      calls.push({ mode: meterMode, method: request.method(), path: url.pathname });
      let body = { error: 'No local battery meter in this browser test.' };
      let status = 404;
      if (meterMode === 'metered') {
        status = 200;
        if (url.pathname.endsWith('/status')) body = { protocol, ready: true, canStart: true, sessionToken: 'local-test-token', battery };
        else if (url.pathname.endsWith('/start') || url.pathname.endsWith('/run')) body = meterFixture();
        else if (url.pathname.endsWith('/finish')) body = meterFixture(true);
        else status = 404;
      }
      void request.respond({ status, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
    } else if (url.origin !== origin || !['GET', 'HEAD'].includes(request.method())) {
      void request.abort().catch(() => {});
    } else void request.continue().catch(() => {});
  });
  await page.goto(testUrl, { waitUntil: 'domcontentloaded' });
  // Vite may serve the static page directly or the App's full-bleed iframe.
  let frame;
  for (let attempt = 0; attempt < 50 && !frame; attempt++) {
    for (const candidate of page.frames()) {
      if (await candidate.$('#action-run')) { frame = candidate; break; }
    }
    if (!frame) await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 40)));
  }
  assert.ok(frame, 'Microwear participant page loaded');
  await frame.waitForFunction(() => !document.querySelector('#action-run').disabled);
  assert.equal(await frame.evaluate(() => typeof navigator.getBattery), 'undefined', 'Battery Status API remains absent');
  assert.equal(await frame.$('dialog[open]'), null, 'About dialog does not block startup');
  return { page, frame };
}

async function tap(page, frame, selector) {
  const control = await frame.$(selector);
  assert.ok(control, `${selector} exists`);
  await control.evaluate((node) => node.scrollIntoView({ block: 'center', inline: 'nearest' }));
  const bounds = await control.boundingBox();
  assert.ok(bounds && bounds.width > 0 && bounds.height > 0, `${selector} is visible`);
  const viewport = page.viewport();
  assert.ok(bounds.x >= -1 && bounds.x + bounds.width <= viewport.width + 1, `${selector} fits horizontally`);
  assert.ok(bounds.y >= -1 && bounds.y + bounds.height <= viewport.height + 1, `${selector} is reachable vertically`);
  assert.equal(await control.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return hit === node || node.contains(hit);
  }), true, `${selector} is not covered by fixed chrome or another control`);
  await control.tap();
}

async function noHorizontalOverflow(frame, label) {
  const dimensions = await frame.evaluate(() => ({
    width: innerWidth,
    html: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    dialogs: [...document.querySelectorAll('dialog[open]')].map((dialog) => ({ width: dialog.clientWidth, scrollWidth: dialog.scrollWidth })),
  }));
  assert.ok(dimensions.html <= dimensions.width + 1 && dimensions.body <= dimensions.width + 1, `${label}: no horizontal page overflow`);
  for (const dialog of dimensions.dialogs) assert.ok(dialog.scrollWidth <= dialog.width + 1, `${label}: dialog content fits horizontally`);
}

async function beginBrowserRun(page, frame) {
  await tap(page, frame, '#action-run');
  await frame.waitForFunction(() => document.body.dataset.phase === 'load');
  await frame.waitForFunction(() => {
    const text = document.querySelector('#microwear-value').textContent.replace(/[^0-9.]/g, '');
    return Number(text) > 0;
  });
  assert.match(await frame.$eval('#microwear-label', (node) => node.textContent), /steps/i, 'Browser mode displays completed work units');
  assert.match(await frame.$eval('#measurement-status', (node) => node.textContent), /unavailable|not available|not measured|cannot.{0,24}measur/i, 'Browser mode clearly reports unavailable wear measurement');
  assert.ok(await frame.evaluate(() => window.__microwearTestWorkers.length > 0), 'Real workers were created');
}

async function readReport(frame) {
  await frame.waitForFunction(() => document.body.dataset.phase === 'report' && JSON.parse(document.querySelector('#run-record').textContent)?.mode);
  return frame.$eval('#run-record', (node) => JSON.parse(node.textContent));
}

function assertBrowserRecord(record, label) {
  assert.equal(record.mode, 'browser', `${label}: browser mode recorded`);
  assert.equal(record.meter, null, `${label}: no invented battery readings`);
  assert.equal(record.meterMetadata, null, `${label}: no invented meter metadata`);
  assert.equal(record.wear, null, `${label}: no invented wear result`);
  assert.ok(record.workers.length > 0, `${label}: real worker ledger retained`);
  assert.ok(record.workload.rounds > 0 && record.workload.occupiedMs > 0, `${label}: completed computation recorded`);
  assert.equal(record.workload.rounds, record.workers.reduce((total, worker) => total + worker.snapshot.rounds, 0), `${label}: workload sum agrees with worker ledger`);
  for (const worker of record.workers) {
    const snapshot = worker.snapshot;
    assert.equal(snapshot.inputBytes, snapshot.rounds * 64, `${label}: fixed input-byte contract`);
    assert.ok(snapshot.elapsedMs + 0.1 >= snapshot.occupiedMs, `${label}: occupied time is bounded by elapsed time`);
    if (snapshot.rounds > 0) {
      const input = Buffer.from(snapshot.previousDigest + record.seedDigest, 'hex');
      assert.equal(createHash('sha256').update(input).digest('hex'), snapshot.digest, `${label}: final real SHA operation reproduces independently`);
    }
  }
}

async function allWorkersStopped(frame, label) {
  const workers = await frame.evaluate(() => window.__microwearTestWorkers);
  assert.ok(workers.length > 0 && workers.every((worker) => worker.terminated), `${label}: every created worker terminated`);
  for (const worker of workers) {
    assert.ok(worker.starts.length === 1 && worker.starts[0].durationMs > 0 && worker.starts[0].durationMs <= 30000, `${label}: worker has one bounded start`);
  }
  const before = await frame.$eval('#run-record', (node) => JSON.parse(node.textContent).workload.rounds);
  await frame.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
  assert.equal(await frame.$eval('#run-record', (node) => JSON.parse(node.textContent).workload.rounds), before, `${label}: stopped counts remain frozen`);
}

async function newRun(page, frame) {
  await tap(page, frame, '#action-again');
  await frame.waitForFunction(() => !document.querySelector('#threshold').hidden && !document.querySelector('#action-run').disabled);
}

async function screenshot(page, name) {
  if (!screenshotDirectory) return;
  await mkdir(screenshotDirectory, { recursive: true });
  const path = resolve(screenshotDirectory, `${name}.png`);
  await page.screenshot({ path, fullPage: false });
  screenshots.push(path);
}

try {
  const { page, frame } = await openPhone({ width: 390, height: 844 });
  await noHorizontalOverflow(frame, '390px startup');
  await beginBrowserRun(page, frame);
  await tap(page, frame, '#action-stop');
  assertBrowserRecord(await readReport(frame), 'Touch stop');
  await allWorkersStopped(frame, 'Touch stop');
  await noHorizontalOverflow(frame, '390px report');
  await screenshot(page, 'phone-390-report');
  await tap(page, frame, '#action-record');
  await frame.waitForFunction(() => document.querySelector('#record-dialog').open);
  await noHorizontalOverflow(frame, 'Run record');
  await tap(page, frame, '#action-download');
  assert.equal(await frame.evaluate(() => window.__microwearTestDownload?.filename), 'microwear-browser-run.json', 'Browser-mode download has an honest filename');
  await tap(page, frame, '#record-dismiss');
  assert.equal(await frame.$('dialog[open]'), null, 'Record dismiss closes modal');
  await newRun(page, frame);

  await beginBrowserRun(page, frame);
  await frame.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  assertBrowserRecord(await readReport(frame), 'Hidden page');
  await allWorkersStopped(frame, 'Hidden page');
  await frame.evaluate(() => { delete document.hidden; });
  await newRun(page, frame);
  await beginBrowserRun(page, frame);
  await frame.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  assertBrowserRecord(await readReport(frame), 'Page hide');
  await allWorkersStopped(frame, 'Page hide');
  await newRun(page, frame);

  await beginBrowserRun(page, frame);
  await frame.waitForFunction(() => document.body.dataset.phase === 'report', { timeout: 35000 });
  const completed = await readReport(frame);
  assertBrowserRecord(completed, 'Natural completion');
  assert.ok(completed.workers.every((worker) => worker.snapshot.elapsedMs >= 29000 && worker.snapshot.elapsedMs < 35000), 'Natural run completes its real bounded thirty-second workload');
  await allWorkersStopped(frame, 'Natural completion');
  await tap(page, frame, '#help-open');
  await frame.waitForFunction(() => document.querySelector('#help-dialog').open);
  await tap(page, frame, '#help-dismiss');
  results.push({ viewport: '390x844', startup404: 'enabled', touchStop: 'passed', visibilityStop: 'passed', pagehideStop: 'passed', realThirtySecondCompletion: 'passed', rounds: completed.workload.rounds });
  await page.close();

  for (const viewport of [{ width: 320, height: 568 }, { width: 844, height: 390 }]) {
    const { page: phone, frame: participant } = await openPhone(viewport);
    await noHorizontalOverflow(participant, `${viewport.width}px startup`);
    await beginBrowserRun(phone, participant);
    await tap(phone, participant, '#action-stop');
    assertBrowserRecord(await readReport(participant), `${viewport.width}px touch run`);
    await allWorkersStopped(participant, `${viewport.width}px touch run`);
    await tap(phone, participant, '#action-record');
    await participant.waitForFunction(() => document.querySelector('#record-dialog').open);
    await noHorizontalOverflow(participant, `${viewport.width}px record`);
    await tap(phone, participant, '#record-dismiss');
    await screenshot(phone, `phone-${viewport.width}x${viewport.height}-report`);
    results.push({ viewport: `${viewport.width}x${viewport.height}`, overflow: 'none', touchRunAndModal: 'passed' });
    await phone.close();
  }

  const { page: meteredPage, frame: meteredFrame } = await openPhone({ width: 390, height: 844 }, 'metered');
  await tap(meteredPage, meteredFrame, '#action-run');
  await meteredFrame.waitForFunction(() => document.body.dataset.phase === 'baseline');
  assert.equal(await meteredFrame.evaluate(() => window.__microwearTestWorkers.length), 0, 'Metered baseline retains its idle phase');
  await tap(meteredPage, meteredFrame, '#action-stop');
  const meteredRecord = await readReport(meteredFrame);
  assert.notEqual(meteredRecord.mode, 'browser', 'Available battery meter keeps the measured branch');
  assert.equal(meteredRecord.meter.protocol, protocol, 'Metered record retains its explicit mocked meter account');
  assert.equal(meteredRecord.wear.microwear, 0, 'Stopping before load assigns zero benchmark load in metered mode');
  assert.ok(!JSON.stringify(meteredRecord).includes('local-test-token'), 'Meter session token stays out of the record');
  results.push({ meteredFixture: 'baseline and zero-load stop passed; synthetic battery data only' });
  await meteredPage.close();

  assert.deepEqual(pageErrors, [], 'No browser JavaScript errors');
  assert.ok(calls.some((call) => call.mode === 'unavailable' && call.path.endsWith('/status')), 'Unavailable local meter path exercised');
  console.log(JSON.stringify({ ok: true, results, screenshots, mockedMeterCalls: calls.length, browser: 'Isolated Chromium phone emulation, not physical iOS Safari' }, null, 2));
} finally {
  await browser.close();
}
