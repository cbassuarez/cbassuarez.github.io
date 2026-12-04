// Two independent browser profiles + real local String Worker. No live lobby.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const testUrl = process.env.STRING_BOW_TEST_URL || 'http://127.0.0.1:5178/labs/string/index.html?api=http%3A%2F%2F127.0.0.1%3A8787&help=1';
const address = new URL(testUrl);
const api = new URL(address.searchParams.get('api'));
assert.ok([address, api].every(url => url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname)), 'Use local preview and local Worker only');
assert.equal(address.pathname, '/labs/string/index.html', 'Load the direct lab document so an SPA iframe cannot discard the local API query');
const output = resolve(process.env.STRING_BOW_EVIDENCE_DIR || '../string-bow-integration');
const checkLimit = process.env.STRING_BOW_CHECK_LIMIT === undefined ? Infinity : Number(process.env.STRING_BOW_CHECK_LIMIT);
assert.ok(checkLimit === Infinity || Number.isInteger(checkLimit) && checkLimit > 0, 'STRING_BOW_CHECK_LIMIT must be a positive integer');
await mkdir(output, { recursive: true });
const sourceNames = ['script.js', 'bow-controller.js', 'bow-engine.js', 'audio-focus.js', 'index.html'];
const hashes = async () => Object.fromEntries(await Promise.all(sourceNames.map(async name => [name, createHash('sha256').update(await readFile(new URL('../public/labs/string/' + name, import.meta.url))).digest('hex')])));
const evidence = { startedUtc: new Date().toISOString(), testUrl, workerUrl: api.origin, scope: 'Two isolated desktop Chrome processes/profiles, native WebSocket connections to real local Worker, real AudioContext/AudioWorklet. Direct lab document; native socket origin assertion and HTTP interception block public requests. Observer wrappers record native objects/messages; explicit pen/deferred-candidate/heartbeat-loss fixtures are labelled. No production requests, physical pen/iPhone or acoustic listening claim.', selectedCheckLimit: Number.isFinite(checkLimit) ? checkLimit : null, skippedChecks: [], networkViolations: [], sourceBefore: await hashes(), checks: [], errors: [], consoleErrors: [], pass: false };
const clients = [];
const whoA = '0008004070a0', whoB = '0009009070a0';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label, timeout = 10000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    assert.deepEqual(evidence.networkViolations, [], 'Public/non-fixture network request blocked');
    if (await check()) return;
    await pause(40);
  }
  throw new Error('Timed out: ' + label);
}
function installObservers(initialWho, apiOrigin) {
  try {
    if (!localStorage.getItem('string-bow-qa-seeded')) {
      localStorage.setItem('prae:string:who', initialWho);
      localStorage.setItem('string-bow-qa-seeded', '1');
    }
  } catch {}
  const probe = window.__bowQA = { controllers: [], sockets: [], socketEndpoints: [], nodes: [], contexts: [], sent: [], received: [], events: [], pointerDowns: [], dropUpdates: false };
  let Controller;
  Object.defineProperty(window, 'StringBowController', { configurable: true, get: () => Controller, set: Original => {
    Controller = class extends Original { constructor(...args) { super(...args); probe.controllers.push(this); } };
  } });
  const NativeSocket = window.WebSocket;
  window.WebSocket = class extends NativeSocket {
    constructor(...args) {
      const endpoint = new URL(args[0], location.href), allowed = new URL(apiOrigin);
      if (endpoint.hostname !== allowed.hostname || endpoint.port !== allowed.port || endpoint.protocol !== 'ws:' || endpoint.pathname !== '/api/string/socket') {
        window.__bowRejectNetwork('websocket', endpoint.origin + endpoint.pathname);
        throw new Error('Blocked non-fixture WebSocket origin before connection');
      }
      super(...args);
      if (!String(args[0]).includes('/api/string/socket')) return;
      probe.sockets.push(this);
      probe.socketEndpoints.push(endpoint.origin + endpoint.pathname);
      this.addEventListener('message', event => {
        try { probe.received.push({ ...JSON.parse(event.data), observedAt: performance.now() }); } catch {}
      });
    }
    send(raw) {
      if (String(this.url).includes('/api/string/socket')) {
        let event; try { event = JSON.parse(raw); } catch {}
        if (event) {
          const dropped = probe.dropUpdates && event.type === 'bow' && event.state === 'update';
          probe.sent.push({ ...event, dropped, observedAt: performance.now() });
          if (dropped) return;
        }
      }
      return super.send(raw);
    }
  };
  const NativeContext = window.AudioContext || window.webkitAudioContext;
  if (NativeContext) window.AudioContext = class extends NativeContext {
    constructor(...args) { super(...args); probe.contexts.push(this); }
  };
  const NativeNode = window.AudioWorkletNode;
  if (NativeNode) window.AudioWorkletNode = class extends NativeNode {
    constructor(...args) {
      super(...args);
      const entry = { node: this, native: this instanceof NativeNode, frequency: args[2]?.processorOptions?.frequency,
        messages: [], posted: [], disconnected: false };
      probe.nodes.push(entry);
      this.port.addEventListener('message', event => {
        entry.messages.push(event.data); if (entry.messages.length > 150) entry.messages.shift();
      });
      this.port.start();
      const post = this.port.postMessage.bind(this.port);
      this.port.postMessage = (event, ...rest) => { entry.posted.push({ ...event }); return post(event, ...rest); };
      const disconnect = this.disconnect.bind(this);
      this.disconnect = (...args) => { entry.disconnected = true; return disconnect(...args); };
    }
  };
  window.addEventListener('blur', () => probe.events.push({ type: 'blur', hidden: document.hidden }));
  document.addEventListener('visibilitychange', () => probe.events.push({ type: 'visibilitychange', hidden: document.hidden }));
  // Bubble-phase observation runs after the canvas handler in the same native
  // event dispatch, so a release-time or hold-delayed pluck cannot satisfy it.
  window.addEventListener('pointerdown', event => {
    if (event.target?.id !== 'stage') return;
    probe.pointerDowns.push({ pointerId: event.pointerId, at: performance.now(),
      plucks: probe.sent.filter(message => message.type === 'pluck').length,
      starts: probe.sent.filter(message => message.type === 'bow' && message.state === 'start').length });
  });
}
async function snapshot(client) {
  return client.frame.evaluate(() => {
    const p = window.__bowQA, c = p.controllers[0];
    const entries = c ? [...c.voices.values()].map(entry => {
      const index = p.nodes.findIndex(node => node.node === entry.voice?.node), node = p.nodes[index];
      return { key: entry.key, who: entry.who, frequency: entry.frequency, active: entry.active, audioHeld: entry.audioHeld,
        pending: !!entry.pending, source: entry.source, pressure: entry.pressure, x: entry.x,
        nodeIndex: index, trace: node?.messages.at(-1), disconnected: node?.disconnected };
    }) : [];
    return { who: localStorage.getItem('prae:string:who'), connected: c?.connected, ownBowId: c?.ownBowId,
      gesture: c?.gesture && { id: c.gesture.id, pointerId: c.gesture.pointerId, bowing: c.gesture.bowing, pressure: c.gesture.pressure, x: c.gesture.x },
      voices: entries, contexts: p.contexts.map(context => ({ state: context.state, sampleRate: context.sampleRate })),
      nodeCount: p.nodes.length, nodes: p.nodes.map(node => ({ native: node.native, frequency: node.frequency, disconnected: node.disconnected, posted: node.posted, trace: node.messages.at(-1) })),
      socketCount: p.sockets.length, socketEndpoints: p.socketEndpoints, sent: p.sent.slice(-100), received: p.received.slice(-100), pointerDowns: p.pointerDowns, events: p.events.slice(-12), hidden: document.hidden };
  });
}
async function locate(client) {
  client.frame = null;
  for (let attempt = 0; attempt < 100 && !client.frame; attempt++) {
    for (const frame of client.page.frames()) if (await frame.$('#stage')) { client.frame = frame; break; }
    if (!client.frame) await pause(30);
  }
  assert.ok(client.frame, 'String participant frame exists');
  await until(async () => { const s = await snapshot(client); return s.connected && s.ownBowId; }, client.name + ' receives own authoritative bow ID');
}
async function enable(client) {
  if (!await client.frame.$eval('#string-help-dialog', node => node.open)) await client.frame.click('#string-help-open');
  await client.frame.click('#string-help-dialog .enter');
  await until(async () => (await snapshot(client)).contexts.some(context => context.state === 'running'), client.name + ' enables actual audio');
}
async function openClient(name, who) {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--mute-audio'] });
  const context = await browser.createBrowserContext();
  const page = await context.newPage(); page.setDefaultTimeout(10000);
  await page.exposeFunction('__bowRejectNetwork', (kind, url) => evidence.networkViolations.push({ client: name, kind, url }));
  await page.setRequestInterception(true);
  page.on('request', request => {
    const url = new URL(request.url());
    if (['blob:', 'data:', 'about:'].includes(url.protocol) || [address.origin, api.origin].includes(url.origin)) {
      void request.continue().catch(() => {});
    } else {
      evidence.networkViolations.push({ client: name, kind: 'http', url: url.origin + url.pathname });
      void request.abort('blockedbyclient').catch(() => {});
    }
  });
  await page.setViewport({ width: 980, height: 740 });
  await page.evaluateOnNewDocument(installObservers, who, api.origin);
  const client = { name, browser, context, page }; clients.push(client);
  page.on('pageerror', error => evidence.errors.push({ client: name, error: String(error) }));
  page.on('console', message => { if (message.type() === 'error') evidence.consoleErrors.push({ client: name, text: message.text() }); });
  await page.goto(testUrl, { waitUntil: 'domcontentloaded' });
  await locate(client); await enable(client); return client;
}
async function counters(client) {
  return client.frame.evaluate(() => ({ sent: window.__bowQA.sent.length, received: window.__bowQA.received.length,
    plucks: window.__bowQA.sent.filter(event => event.type === 'pluck').length,
    starts: window.__bowQA.sent.filter(event => event.type === 'bow' && event.state === 'start').length }));
}
async function beginPointer(client, x = .53) {
  client.point = { x: x * 980, y: .62 * 740 };
  await client.page.mouse.move(client.point.x, client.point.y); await client.page.mouse.down();
}
async function hold(client, x = .53) {
  const before = await counters(client);
  await beginPointer(client, x);
  const down = (await snapshot(client)).pointerDowns.at(-1);
  assert.equal(down.plucks, before.plucks + 1, 'original pluck fires in pointer-down dispatch');
  assert.equal(down.starts, before.starts, 'bow does not start during pointer-down dispatch');
  await until(async () => { const s = await snapshot(client); return s.gesture?.bowing && s.voices.some(entry => entry.key === 'local' && entry.active && entry.trace?.held && entry.trace.energy > .01); }, client.name + ' real local worklet bows');
}
async function releasePointer(client) {
  await client.page.mouse.up();
  await until(async () => !(await snapshot(client)).gesture, client.name + ' releases local gesture');
}
async function remote(client, id, active = true) {
  await until(async () => {
    const entry = (await snapshot(client)).voices.find(entry => entry.key === 'remote:' + id);
    return active ? entry?.active && entry.trace?.held && entry.trace.energy > .01 : !entry?.active;
  }, client.name + ' remote ' + id + ' active=' + active);
}
async function check(name, run) {
  if (evidence.checks.length >= checkLimit) { evidence.skippedChecks.push(name); return; }
  const row = { name, startedUtc: new Date().toISOString(), pass: false }; evidence.checks.push(row);
  row.detail = await run(); row.pass = true; console.log('PASS ' + name);
}
function expectedHz(who, x) {
  const a = parseInt(who.slice(0, 4), 16), c = parseInt(who.slice(8, 12), 16);
  return 41.2 * Math.pow(1046.5 / 41.2, x) * Math.pow(2, [-2,-1,-1,0,0,1,1,2][(c >> 10) & 7] + ((((a >> 8) & 255) / 255 - .5) * 40) / 1200);
}
let A, B;
try {
  A = await openClient('A', whoA); B = await openClient('B', whoB);
  evidence.browserVersions = [await A.browser.version(), await B.browser.version()];
  await check('press immediately produces the original pluck; release adds none and a short tap never bows', async () => {
    const before = await counters(A);
    await beginPointer(A);
    const down = (await snapshot(A)).pointerDowns.at(-1);
    assert.equal(down.plucks, before.plucks + 1, 'pluck already emitted during native pointer-down dispatch');
    assert.equal(down.starts, before.starts);
    await pause(45); await releasePointer(A); await pause(320);
    const after = await counters(A);
    assert.equal(after.plucks - before.plucks, 1); assert.equal(after.starts - before.starts, 0);
    const received = (await snapshot(B)).received.filter(event => event.type === 'pluck' && event.who === whoA);
    assert.ok(received.length); return { pointerDownPlucks: 1, additionalReleasePlucks: 0, sentBows: 0, remoteSource: received.at(-1).source };
  });
  await check('held left/right gliss reaches local and remote worklets without retriggering; vertical drag still controls pressure', async () => {
    const before = await counters(A); const id = (await snapshot(A)).ownBowId;
    await hold(A); await remote(B, id);
    let stateA = await snapshot(A), stateB = await snapshot(B);
    const localNode = stateA.voices.find(entry => entry.key === 'local').nodeIndex;
    const remoteNode = stateB.voices.find(entry => entry.key === 'remote:' + id).nodeIndex;
    assert.ok(localNode >= 0 && remoteNode >= 0);
    const noteEvents = (state, index, type) => state.nodes[index].posted.filter(event => event.type === type).length;
    const startsA = noteEvents(stateA, localNode, 'start'), startsB = noteEvents(stateB, remoteNode, 'start');
    assert.equal(startsA, 1); assert.equal(startsB, 1);
    const anchorPitchX = stateA.voices.find(entry => entry.key === 'local').x;
    const fullRangeSemitones = 12 * Math.log2(1046.5 / 41.2);
    const expectedPitchX = physicalX => Math.max(0, Math.min(1,
      anchorPitchX + (physicalX - .53) * 12 / fullRangeSemitones));
    const samples = [];
    async function settled(label, physicalX) {
      await until(async () => {
        stateA = await snapshot(A); stateB = await snapshot(B);
        const local = stateA.voices.find(entry => entry.key === 'local');
        const peer = stateB.voices.find(entry => entry.key === 'remote:' + id);
        if (!local?.trace?.held || !peer?.trace?.held || !(local.trace.frequency > 0) || !(peer.trace.frequency > 0)) return false;
        const target = expectedHz(whoA, local.x);
        return Math.abs(local.frequency - target) < 1e-8 && Math.abs(peer.frequency - target) < 1e-8
          && Math.abs(1200 * Math.log2(local.trace.frequency / target)) < .5
          && Math.abs(1200 * Math.log2(peer.trace.frequency / target)) < .5;
      }, label + ' settles in both actual worklets');
      const local = stateA.voices.find(entry => entry.key === 'local');
      const peer = stateB.voices.find(entry => entry.key === 'remote:' + id);
      assert.ok(Math.abs(local.x - expectedPitchX(physicalX)) < 2e-7,
        'wire pitch uses the anchored 12-semitone viewport map');
      assert.ok(Math.abs(peer.x - local.x) < 1e-12, 'peer retains the effective pitch coordinate');
      assert.equal(local.nodeIndex, localNode, 'horizontal movement keeps the local native node');
      assert.equal(peer.nodeIndex, remoteNode, 'horizontal movement keeps the remote native node');
      assert.equal(noteEvents(stateA, localNode, 'start'), startsA);
      assert.equal(noteEvents(stateB, remoteNode, 'start'), startsB);
      assert.equal(noteEvents(stateA, localNode, 'release'), 0);
      assert.equal(noteEvents(stateB, remoteNode, 'release'), 0);
      assert.equal(peer.who, whoA); assert.equal(peer.source, 'web');
      assert.equal((await counters(A)).plucks, before.plucks + 1, 'drag adds no pluck');
      const sample = { label, physicalX, expectedPitchX: expectedPitchX(physicalX), x: local.x, targetHz: expectedHz(whoA, local.x), localHz: local.trace.frequency,
        remoteHz: peer.trace.frequency, localNode, remoteNode, localPressure: local.pressure, remotePressure: peer.pressure };
      samples.push(sample); return sample;
    }
    const initial = await settled('initial held pitch', .53);
    await A.page.mouse.move(.32 * 980, A.point.y, { steps: 10 });
    const left = await settled('leftward gliss', .32);
    await A.page.mouse.move(.72 * 980, A.point.y, { steps: 14 });
    const right = await settled('rightward gliss', .72);
    assert.ok(Math.abs(12 * Math.log2(left.targetHz / initial.targetHz) - (.32 - .53) * 12) < 1e-4,
      'left drag follows the reduced continuous pitch sensitivity');
    assert.ok(Math.abs(12 * Math.log2(right.targetHz / initial.targetHz) - (.72 - .53) * 12) < 1e-4,
      'right drag follows the reduced continuous pitch sensitivity');
    await A.page.mouse.move(.72 * 980, A.point.y - 48, { steps: 8 });
    await until(async () => (await snapshot(B)).voices.some(entry => entry.key === 'remote:' + id && entry.trace?.pressure > .7), 'vertical pressure update reaches remote');
    await settled('vertical pressure keeps slid pitch', .72);
    await releasePointer(A); await remote(B, id, false);
    assert.equal((await counters(A)).plucks, before.plucks + 1, 'bow release adds no second pluck');
    return { id, pointerDownPlucks: 1, additionalDragOrReleasePlucks: 0, allowedSettledErrorCents: .5,
      semitonesPerViewport: 12, samples, sameLocalNode: true, sameRemoteNode: true, localStartEvents: startsA, remoteStartEvents: startsB };
  });
  await check('late join receives current bow and only starts sound after local enable', async () => {
    await hold(A, .58); const id = (await snapshot(A)).ownBowId;
    await B.page.reload({ waitUntil: 'domcontentloaded' }); await locate(B);
    const hello = (await snapshot(B)).received.find(event => event.type === 'hello');
    assert.ok(hello.bows.some(bow => bow.id === id && bow.state === 'start'));
    assert.equal((await snapshot(B)).contexts.length, 0, 'remote state alone does not enable audio');
    await enable(B); await remote(B, id); await releasePointer(A); await remote(B, id, false);
    return { currentBowInHello: true, noAutoplayBeforeEnable: true };
  });
  await check('duplicate who connections retain independent authoritative bow ownership', async () => {
    await B.frame.evaluate(who => localStorage.setItem('prae:string:who', who), whoA);
    await B.page.reload({ waitUntil: 'domcontentloaded' }); await locate(B); await enable(B);
    const idA = (await snapshot(A)).ownBowId, idB = (await snapshot(B)).ownBowId;
    assert.notEqual(idA, idB); assert.equal((await snapshot(B)).who, whoA);
    await hold(A, .42); await remote(B, idA); await hold(B, .63); await remote(A, idB);
    await releasePointer(A); await remote(B, idA, false);
    assert.ok((await snapshot(B)).gesture?.bowing, 'ending A does not release B');
    assert.ok((await snapshot(A)).voices.some(entry => entry.key === 'remote:' + idB && entry.active));
    await releasePointer(B); await remote(A, idB, false);
    return { sharedWho: whoA, distinctIds: [idA, idB], independentRelease: true };
  });
  await check('pen pressure/cancel path uses provided pressure, not mouse drag fallback (synthetic pen fixture)', async () => {
    const before = await counters(A), id = (await snapshot(A)).ownBowId;
    await A.frame.evaluate(() => document.querySelector('#stage').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, pointerId: 51, pointerType: 'pen', button: 0, buttons: 1, pressure: .73, clientX: innerWidth * .45, clientY: innerHeight * .6 })));
    await until(async () => (await snapshot(A)).voices.some(entry => entry.key === 'local' && entry.trace?.held && Math.abs(entry.trace.pressure - .73) < .001), 'pen pressure .73');
    await A.frame.evaluate(() => document.querySelector('#stage').dispatchEvent(new PointerEvent('pointermove', { bubbles: true, isPrimary: true, pointerId: 51, pointerType: 'pen', buttons: 1, pressure: .28, clientX: innerWidth * .45, clientY: innerHeight * .6 })));
    await until(async () => (await snapshot(B)).voices.some(entry => entry.key === 'remote:' + id && Math.abs(entry.trace?.pressure - .28) < .001), 'pen pressure .28 reaches peer');
    await A.frame.evaluate(() => document.querySelector('#stage').dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, isPrimary: true, pointerId: 51, pointerType: 'pen' })));
    await remote(B, id, false); assert.equal((await counters(A)).plucks, before.plucks + 1);
    return { synthetic: true, pressures: [.73, .28], originalPointerDownPlucks: 1, additionalCancelPlucks: 0 };
  });
  await check('lost pointer capture releases without an additional pluck', async () => {
    const before = await counters(A), id = (await snapshot(A)).ownBowId;
    await hold(A, .49);
    await A.frame.evaluate(() => { const c=window.__bowQA.controllers[0]; c.options.canvas.releasePointerCapture(c.gesture.pointerId); });
    await until(async () => !(await snapshot(A)).gesture, 'capture loss cancels gesture');
    await A.page.mouse.up(); await remote(B, id, false); assert.equal((await counters(A)).plucks, before.plucks + 1);
    return { nativeCaptureRelease: true, originalPointerDownPlucks: 1, additionalCancelPlucks: 0 };
  });
  await check('real blur/visibility cancels local hold without silencing enabled remote/background audio', async () => {
    const idA = (await snapshot(A)).ownBowId, idB = (await snapshot(B)).ownBowId;
    await hold(A, .51);
    let auxiliary = await A.context.newPage(); await auxiliary.goto('about:blank'); await auxiliary.bringToFront();
    await until(async () => !(await snapshot(A)).gesture, 'real page blur cancels A');
    await A.page.mouse.up(); await remote(B, idA, false); await auxiliary.close(); await A.page.bringToFront();
    await hold(B, .56); await remote(A, idB);
    const before = (await snapshot(A)).voices.find(entry => entry.key === 'remote:' + idB).trace.time;
    auxiliary = await A.context.newPage(); await auxiliary.goto('about:blank'); await auxiliary.bringToFront();
    await pause(1100);
    const hidden = await snapshot(A), peer = hidden.voices.find(entry => entry.key === 'remote:' + idB);
    assert.ok(hidden.hidden); assert.ok(peer?.active && peer.trace.held && peer.trace.time > before && peer.trace.energy > .01);
    assert.ok(hidden.contexts.some(context => context.state === 'running'));
    await releasePointer(B); await remote(A, idB, false); await auxiliary.close(); await A.page.bringToFront();
    return { realHiddenObserved: true, backgroundWorkletAdvanced: true, contextRemainedRunning: true };
  });
  await check('real socket close releases peer and reconnect does not replay bow controls', async () => {
    await hold(A, .52); const before = await snapshot(A), oldId = before.ownBowId;
    await remote(B, oldId);
    const starts = (await counters(A)).starts;
    await A.frame.evaluate(() => window.__bowQA.sockets.at(-1).close(1000, 'isolated QA reconnect'));
    await until(async () => !(await snapshot(A)).gesture, 'disconnect cancels local gesture');
    await A.page.mouse.up(); await remote(B, oldId, false);
    await until(async () => { const s=await snapshot(A);return s.connected && s.ownBowId && s.ownBowId !== oldId; }, 'fresh connection hello');
    await pause(650); assert.equal((await counters(A)).starts, starts, 'no queued start replay');
    return { oldId, newId: (await snapshot(A)).ownBowId, replayedStarts: 0 };
  });
  await check('server lease loss ends owner and peer (dropped-heartbeat transport fixture)', async () => {
    await hold(A, .54); const id = (await snapshot(A)).ownBowId; await remote(B, id);
    await A.frame.evaluate(() => { window.__bowQA.dropUpdates = true; });
    await until(async () => !(await snapshot(A)).gesture, 'server stale end cancels owner', 6500); await remote(B, id, false);
    await A.page.mouse.up(); await A.frame.evaluate(() => { window.__bowQA.dropUpdates = false; });
    const state = await snapshot(A); assert.ok(state.received.some(event => event.type === 'bow' && event.id === id && event.state === 'end' && event.reason === 'stale'));
    return { fault: 'only outgoing bow updates dropped; native connection/server intact', ownerReceivesStaleEnd: true };
  });
  await check('late actual worklet candidate after release cannot start an orphan bow (deferred resolution fixture)', async () => {
    await A.frame.evaluate(() => {
      const p=window.__bowQA, api=window.GlassThreadV3; p.originalCreateLive=api.createLive;p.jobs=[];
      api.createLive=function(...args) {
        const nativePromise=p.originalCreateLive.apply(this,args);
        return new Promise((resolve,reject)=>p.jobs.push({ settle:()=>nativePromise.then(voice=>{p.delayedNode=voice.node;resolve(voice);},reject) }));
      };
    });
    await beginPointer(A, .79);
    await until(() => A.frame.evaluate(() => window.__bowQA.jobs.length > 0), 'deferred candidate requested');
    const before = await counters(A); await releasePointer(A);
    await A.frame.evaluate(() => { const p=window.__bowQA;p.jobs[0].settle();window.GlassThreadV3.createLive=p.originalCreateLive; });
    await until(() => A.frame.evaluate(() => { const p=window.__bowQA;return p.nodes.find(node=>node.node===p.delayedNode)?.disconnected; }), 'late native candidate disposed');
    const observed = await A.frame.evaluate(() => { const p=window.__bowQA,n=p.nodes.find(node=>node.node===p.delayedNode);return {native:n.native,posted:n.posted,disconnected:n.disconnected}; });
    assert.equal(observed.posted.some(event => event.type === 'start'), false);assert.ok(observed.posted.some(event => event.type === 'dispose'));
    assert.equal((await counters(A)).plucks, before.plucks);return { ...observed, fixture: 'native createLive result held until after real pointer release' };
  });
  evidence.final = { A: await snapshot(A), B: await snapshot(B) };
  assert.deepEqual(evidence.errors, []);
  assert.deepEqual(evidence.networkViolations, []);
  evidence.pass = evidence.checks.every(check => check.pass);
} catch (error) {
  evidence.failure = String(error.stack || error);
  evidence.failureState = {};
  for (const client of clients) try { evidence.failureState[client.name] = await snapshot(client); } catch {}
} finally {
  for (const client of clients) await client.browser.close().catch(() => {});
}
evidence.sourceAfter = await hashes();
evidence.sourceUnchanged = JSON.stringify(evidence.sourceBefore) === JSON.stringify(evidence.sourceAfter);
evidence.pass &&= evidence.sourceUnchanged;
evidence.finishedUtc = new Date().toISOString();
await writeFile(resolve(output, 'evidence.json'), JSON.stringify(evidence, null, 2) + '\n');
await writeFile(resolve(output, 'evidence.md'), ['# Shared String bow integration', '', `Result: **${evidence.pass ? 'PASS' : 'FAIL'}**.`, '', evidence.scope, '',
  `Executed checks: ${evidence.checks.length}. Skipped checks: ${evidence.skippedChecks.length}. Selected limit: ${evidence.selectedCheckLimit ?? 'full suite'}.`, '',
  ...evidence.checks.map(check => `- ${check.pass ? 'PASS' : 'FAIL'} — ${check.name}`), '',
  `Source unchanged during this run: ${evidence.sourceUnchanged}. JavaScript errors: ${evidence.errors.length}. Console errors: ${evidence.consoleErrors.length}.`, '',
  'Native graph/control evidence does not establish physical iPhone/pen behavior or acoustic/music acceptance. SSH marker/pluck regression is covered by the separate existing source and native-SSH suites.',
  ...(evidence.failure ? ['', 'Failure:', '```', evidence.failure, '```'] : [])].join('\n') + '\n');
console.log(JSON.stringify({ pass: evidence.pass, selectedCheckLimit: evidence.selectedCheckLimit, skippedChecks: evidence.skippedChecks.length, checks: evidence.checks.map(({name,pass}) => ({name,pass})), errors: evidence.errors, consoleErrors: evidence.consoleErrors, sourceUnchanged: evidence.sourceUnchanged, failure: evidence.failure, evidence: resolve(output, 'evidence.json') }, null, 2));
if (!evidence.pass) process.exitCode = 1;
