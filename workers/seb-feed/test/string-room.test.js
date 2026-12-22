import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { signRelay, sha256Hex } from "../src/messages/core.js";

// Exercise the actual gateway and Durable Object together. Node does not expose
// Cloudflare's WebSocketPair/101 Response, so only those runtime boundaries are
// replaced; event routing, attachments, relay verification and storage are real.
const compiled = await build({
  entryPoints: [new URL("../src/index.ts", import.meta.url).pathname],
  bundle: true, write: false, format: "esm", platform: "node", target: "node22", logLevel: "silent",
  loader: { ".wasm": "binary" }, // the picture renderer, which nothing here draws with
});
const { default: worker, StringRoom } = await import(
  "data:text/javascript;base64," + Buffer.from(compiled.outputFiles[0].text).toString("base64")
);
const NativeResponse = globalThis.Response;
class RuntimeResponse extends NativeResponse {
  constructor(body, options = {}) {
    super(body, { ...options, status: options.status === 101 ? 200 : options.status });
    if (options.status === 101) Object.defineProperty(this, "status", { value: 101 });
    this.webSocket = options.webSocket;
  }
}
class Socket {
  messages = [];
  send(raw) { this.messages.push(JSON.parse(raw)); }
  serializeAttachment(value) { this.attachment = structuredClone(value); }
  deserializeAttachment() { return structuredClone(this.attachment); }
}
const oldPair = globalThis.WebSocketPair;
globalThis.Response = RuntimeResponse;
globalThis.WebSocketPair = class {
  constructor() { return { 0: new Socket(), 1: new Socket() }; }
};
test.after(() => {
  globalThis.Response = NativeResponse;
  if (oldPair === undefined) delete globalThis.WebSocketPair;
  else globalThis.WebSocketPair = oldPair;
});

async function setup({ persisted = [], sockets = [], freshSocketWrappers = false } = {}) {
  const values = new Map([["plucks-v1", persisted]]);
  let alarm = null;
  const state = {
    sockets,
    storage: {
      async get(key) { return structuredClone(values.get(key)); },
      async put(key, value) { values.set(key, structuredClone(value)); },
      async delete(key) { values.delete(key); },
      async getAlarm() { return alarm; },
      async setAlarm(value) { alarm = value; },
    },
    getWebSockets() {
      return freshSocketWrappers ? this.sockets.map(socket => new Proxy(socket, {
        get(target, key) { const value = Reflect.get(target, key, target); return typeof value === "function" ? value.bind(target) : value; },
      })) : this.sockets;
    },
    acceptWebSocket(socket) { this.sockets.push(socket); },
    blockConcurrencyWhile(callback) { this.ready = callback(); return this.ready; },
  };
  const env = {
    RELAY_SECRET: "string-room-test-secret",
    STRING_ROOM: {
      idFromName(name) { assert.equal(name, "string:room-v1"); return name; },
      get() { return { fetch: (request) => room.fetch(request) }; },
    },
  };
  let room = new StringRoom(state, env);
  await state.ready;
  return {
    env, state, values,
    get alarmAt() { return alarm; },
    get room() { return room; },
    async hibernate() { room = new StringRoom(state, env); await state.ready; },
  };
}

async function upgrade(ctx, who, { signed = false, source = "ssh", tamper = false, listen } = {}) {
  const url = new URL(`https://worker.example/api/string/socket?who=${who}&source=ssh`);
  if (listen !== undefined) url.searchParams.set("listen", listen);
  const headers = new Headers({ upgrade: "websocket", "cf-connecting-ip": "203.0.113.7", "x-string-source": "ssh", "x-relay-surface": "ssh" });
  if (signed) {
    const fields = {
      ts: String(Date.now()), method: "GET", path: url.pathname + url.search,
      surface: source, credential: "a".repeat(64), client: "b".repeat(64), bodyHash: await sha256Hex(new Uint8Array()),
    };
    for (const name of ["ts", "surface", "credential", "client"]) headers.set(`x-relay-${name}`, fields[name]);
    headers.set("x-relay-signature", await signRelay(ctx.env.RELAY_SECRET, fields));
    if (tamper) url.searchParams.set("who", "ffffffffffff");
  }
  const response = await worker.fetch(new Request(url, { headers }), ctx.env, {});
  return { response, socket: response.status === 101 ? ctx.state.sockets.at(-1) : null };
}
const message = (socket, type) => socket.messages.findLast((event) => event.type === type);

test("only verified SSH upgrades select ssh; query, private-header and body claims cannot spoof it", async () => {
  const ctx = await setup();
  const browser = await upgrade(ctx, "111111111111");
  assert.equal(browser.response.status, 101);
  assert.equal(message(browser.socket, "hello").source, "web");
  const terminal = await upgrade(ctx, "222222222222", { signed: true });
  assert.equal(terminal.response.status, 101);
  assert.equal(message(terminal.socket, "hello").source, "ssh");
  assert.equal(message(browser.socket, "join").source, "ssh");
  await ctx.room.webSocketMessage(browser.socket, JSON.stringify({ type: "pluck", source: "ssh", who: "forged", x: .3 }));
  assert.equal(message(terminal.socket, "pluck").source, "web");
  assert.equal(message(terminal.socket, "pluck").who, "111111111111");
  const gemini = await upgrade(ctx, "333333333333", { signed: true, source: "gemini" });
  assert.equal(message(gemini.socket, "hello").source, "web");
  const tampered = await upgrade(ctx, "444444444444", { signed: true, tamper: true });
  assert.equal(tampered.response.status, 401);
  assert.equal(ctx.state.sockets.length, 3);
});

test("SSH plucks and cursors reach the same browser room with immutable connection metadata and no self echo", async () => {
  const ctx = await setup();
  const { socket: browser } = await upgrade(ctx, "111111111111");
  const { socket: terminal } = await upgrade(ctx, "222222222222", { signed: true });
  const pluck = { type: "pluck", source: "web", who: "forged", t: -10, x: .7, y: .5, force: .7, pull: .5, speed: .5, width: .5, sign: -1 };
  await ctx.room.webSocketMessage(terminal, JSON.stringify(pluck));
  assert.deepEqual(message(browser, "pluck"), { ...pluck, who: "222222222222", source: "ssh", t: message(browser, "pluck").t });
  assert.ok(message(browser, "pluck").t > 0);
  assert.equal(message(terminal, "pluck"), undefined);
  await ctx.room.webSocketMessage(terminal, JSON.stringify({ type: "cursor", x: .4, source: "web" }));
  assert.deepEqual(message(browser, "cursor"), { type: "cursor", who: "222222222222", source: "ssh", x: .4, t: message(browser, "cursor").t });
  assert.equal(message(terminal, "cursor"), undefined);
});

test("late join, persisted history, presence and hibernated sockets retain the SSH source", async () => {
  const ctx = await setup();
  const { socket: terminal } = await upgrade(ctx, "222222222222", { signed: true });
  await ctx.room.webSocketMessage(terminal, JSON.stringify({ type: "pluck", x: .6 }));
  await ctx.room.webSocketMessage(terminal, JSON.stringify({ type: "cursor", x: .6 }));
  const { socket: browser } = await upgrade(ctx, "111111111111");
  const hello = message(browser, "hello");
  assert.deepEqual(hello.members, [{ who: "222222222222", source: "ssh" }, { who: "111111111111", source: "web" }]);
  assert.equal(hello.plucks[0].source, "ssh");
  assert.equal(hello.cursors[0].source, "ssh");
  const presence = await (await ctx.room.fetch(new Request("https://room/presence"))).json();
  assert.deepEqual(presence, { count: 2, members: hello.members });
  await ctx.room.alarm();
  assert.equal(ctx.values.get("plucks-v1")[0].source, "ssh");
  await ctx.hibernate();
  await ctx.room.webSocketMessage(terminal, JSON.stringify({ type: "pluck", source: "web", x: .8 }));
  assert.equal(message(browser, "pluck").source, "ssh");
  const { socket: joiner } = await upgrade(ctx, "333333333333");
  assert.equal(message(joiner, "hello").plucks[0].source, "ssh");
  ctx.room.webSocketClose(terminal, 1000, "left", true);
  assert.deepEqual(message(browser, "leave"), { type: "leave", who: "222222222222", source: "ssh", t: message(browser, "leave").t });
});

test("legacy history and attachments default to web; existing rate limits, clamping and duplicate-who departure remain", async () => {
  const old = new Socket();
  old.serializeAttachment({ who: "111111111111", joinedAt: Date.now(), lastSeenAt: Date.now() });
  const ctx = await setup({ sockets: [old], persisted: [{ who: "old", t: Date.now(), x: .2 }] });
  const { socket: browser } = await upgrade(ctx, "111111111111");
  assert.equal(message(browser, "hello").plucks[0].source, "web");
  assert.equal(message(browser, "hello").members[0].source, "web");
  await ctx.room.webSocketMessage(old, JSON.stringify({ type: "pluck", source: "ssh", x: 4, y: -1 }));
  assert.equal(message(browser, "pluck").source, "web");
  assert.equal(message(browser, "pluck").x, 1);
  assert.equal(message(browser, "pluck").y, 0);
  for (let i = 0; i < 10; i++) await ctx.room.webSocketMessage(old, '{"type":"pluck","x":0.5}');
  assert.equal(browser.messages.filter((event) => event.type === "pluck").length, 6);
  ctx.room.webSocketClose(old, 1000, "left", true);
  assert.equal(message(browser, "leave"), undefined);
});

const bow = (state, extra = {}) => JSON.stringify({ type: "bow", state, x: .4, y: .6, pressure: .45, ...extra });
async function withClock(run) {
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try { await run((ms) => { now += ms; return now; }); }
  finally { Date.now = realNow; }
}

test("shared bows use connection identity, clamp controls, skip self and snapshot only currently active voices", async () => {
  const ctx = await setup();
  const { socket: browser } = await upgrade(ctx, "111111111111");
  const { socket: terminal } = await upgrade(ctx, "222222222222", { signed: true });
  const id = message(terminal, "hello").bowId;
  assert.equal(typeof id, "string");
  assert.notEqual(id, message(browser, "hello").bowId);
  assert.deepEqual(message(browser, "hello").bows, []);
  await ctx.room.webSocketMessage(terminal, bow("start", { id: "forged", who: "forged", source: "web", t: -1, x: 4, y: -2, pressure: 8 }));
  const start = message(browser, "bow");
  assert.deepEqual(start, { type: "bow", state: "start", id, who: "222222222222", source: "ssh", t: start.t, x: 1, y: 0, pressure: 1 });
  assert.ok(start.t > 0);
  assert.equal(message(terminal, "bow"), undefined);
  await ctx.room.webSocketMessage(terminal, bow("update", { pressure: .8 }));
  assert.equal(message(browser, "bow").state, "update");
  assert.equal(message(browser, "bow").id, id);
  const { socket: joiner } = await upgrade(ctx, "333333333333");
  const { type: _type, ...active } = message(browser, "bow");
  assert.deepEqual(message(joiner, "hello").bows, [{ ...active, state: "start" }]);
  await ctx.room.webSocketMessage(terminal, bow("end", { id: message(browser, "hello").bowId }));
  assert.equal(message(browser, "bow").state, "end");
  assert.equal(message(browser, "bow").id, id);
  assert.equal(message(browser, "bow").pressure, 0);
  assert.equal(message(browser, "bow").reason, "release");
  const { socket: late } = await upgrade(ctx, "444444444444");
  assert.deepEqual(message(late, "hello").bows, []);
  const count = browser.messages.length;
  await ctx.room.webSocketMessage(terminal, bow("update"));
  await ctx.room.webSocketMessage(terminal, bow("end"));
  assert.equal(browser.messages.length, count);
  assert.equal(ctx.values.get("bows"), undefined, "bow state is never written into room storage");
});

test("lease alarm advances earlier than ordinary maintenance and stationary heartbeat extends the voice only to its new expiry", async () => {
  await withClock(async (advance) => {
    const ctx = await setup();
    const { socket: owner } = await upgrade(ctx, "111111111111");
    const { socket: listener } = await upgrade(ctx, "222222222222");
    await ctx.room.webSocketMessage(owner, '{"type":"pluck","x":0.2}');
    const ordinary = ctx.alarmAt;
    await ctx.room.webSocketMessage(owner, bow("start"));
    assert.equal(ctx.alarmAt, Date.now() + 3000);
    assert.ok(ctx.alarmAt < ordinary);
    advance(2500);
    await ctx.room.webSocketMessage(owner, bow("update"));
    advance(500);
    await ctx.room.alarm();
    assert.equal(message(listener, "bow").state, "update");
    assert.equal(ctx.alarmAt, Date.now() + 2500);
    advance(2500);
    await ctx.room.alarm();
    assert.equal(message(listener, "bow").state, "end");
    assert.equal(message(listener, "bow").reason, "stale");
    assert.equal(message(owner, "bow").reason, "stale", "stale owners are informed they must reacquire");
    assert.equal(ctx.values.get("plucks-v1").length, 1, "earlier maintenance preserves pluck persistence");
    const { socket: late } = await upgrade(ctx, "333333333333");
    assert.deepEqual(message(late, "hello").bows, []);
  });
});

test("hibernation retains active bow and server metadata, while expired attachment voices end before a late snapshot", async () => {
  await withClock(async (advance) => {
    const ctx = await setup();
    const { socket: owner } = await upgrade(ctx, "111111111111", { signed: true });
    await ctx.room.webSocketMessage(owner, bow("start"));
    const id = message(owner, "hello").bowId;
    advance(500);
    await ctx.hibernate();
    const { socket: listener } = await upgrade(ctx, "222222222222");
    assert.equal(message(listener, "hello").bows[0].id, id);
    assert.equal(message(listener, "hello").bows[0].source, "ssh");
    await ctx.room.webSocketMessage(owner, bow("update", { source: "web", id: "forged" }));
    assert.equal(message(listener, "bow").id, id);
    assert.equal(message(listener, "bow").source, "ssh");
    advance(3000);
    await ctx.hibernate();
    assert.equal(message(listener, "bow").reason, "stale");
    const { socket: late } = await upgrade(ctx, "333333333333");
    assert.deepEqual(message(late, "hello").bows, []);
  });
});

test("duplicate visitor labels have independent voice IDs and disconnect/error cleanup releases exactly that socket", async () => {
  const ctx = await setup();
  const { socket: owner } = await upgrade(ctx, "111111111111");
  const { socket: sibling } = await upgrade(ctx, "111111111111");
  const { socket: listener } = await upgrade(ctx, "222222222222");
  await ctx.room.webSocketMessage(owner, bow("start"));
  const firstId = message(listener, "bow").id;
  await ctx.room.webSocketMessage(sibling, bow("start"));
  const secondId = message(listener, "bow").id;
  assert.notEqual(firstId, secondId);
  ctx.room.webSocketClose(owner, 1000, "left", true);
  assert.equal(message(listener, "bow").reason, "disconnect");
  assert.equal(message(listener, "bow").id, firstId);
  assert.equal(message(listener, "leave"), undefined);
  const { socket: late } = await upgrade(ctx, "333333333333");
  assert.deepEqual(message(late, "hello").bows.map((value) => value.id), [secondId]);
  const endCount = listener.messages.filter((event) => event.type === "bow" && event.state === "end").length;
  ctx.room.webSocketError(owner, new Error("already left"));
  assert.equal(listener.messages.filter((event) => event.type === "bow" && event.state === "end").length, endCount);
  ctx.room.webSocketError(sibling, new Error("network lost"));
  assert.equal(message(listener, "bow").id, secondId);
  assert.equal(message(listener, "bow").state, "end");
});

test("bow updates are bounded to64 events per second and release bypasses an exhausted bucket", async () => {
  await withClock(async (advance) => {
    const ctx = await setup();
    const { socket: owner } = await upgrade(ctx, "111111111111");
    const { socket: listener } = await upgrade(ctx, "222222222222");
    await ctx.room.webSocketMessage(owner, bow("start"));
    for (let i = 0; i < 100; i++) await ctx.room.webSocketMessage(owner, bow("update"));
    assert.equal(listener.messages.filter((event) => event.type === "bow").length, 64);
    await ctx.room.webSocketMessage(owner, bow("end"));
    assert.equal(message(listener, "bow").state, "end");
    advance(1000);
    await ctx.room.webSocketMessage(owner, bow("start"));
    assert.equal(message(listener, "bow").state, "start");
  });
});

test("malformed bow controls create no voice and room caps active voices at64", async () => {
  const ctx = await setup();
  const { socket: owner } = await upgrade(ctx, "111111111111");
  for (const raw of [bow("unknown"), bow("start", { pressure: "0.4" }), bow("start", { x: null }), '{"type":"bow","state":"start"}', 'x'.repeat(1025), new ArrayBuffer(8)]) {
    await ctx.room.webSocketMessage(owner, raw);
  }
  assert.equal(owner.deserializeAttachment().bow, undefined);
  const owners = [owner];
  for (let i = 1; i < 65; i++) owners.push((await upgrade(ctx, (i + 1).toString(16).padStart(12, "0"))).socket);
  for (const socket of owners) await ctx.room.webSocketMessage(socket, bow("start"));
  assert.equal(owners.filter((socket) => socket.deserializeAttachment().bow).length, 64);
  assert.equal(owners.at(-1).deserializeAttachment().bow, undefined);
  await ctx.room.webSocketMessage(owners[0], bow("end"));
  await ctx.room.webSocketMessage(owners.at(-1), bow("start"));
  assert.equal(owners.at(-1).deserializeAttachment().bow.pressure, .45);
});

test("full browser snapshot includes bows while verified SSH greeting keeps legacy fields under64KiB", async (t) => {
  await withClock(async () => {
    const ctx = await setup();
    const owners = [];
    // Use longest permitted visitor labels and long JSON fraction strings;
    // max history/cursor/voice counts must fit the unchanged Go read limit.
    const fraction = .0000010000000000000002;
    for (let i = 0; i < 64; i++) {
      const { socket } = await upgrade(ctx, (i + 1).toString(16).padStart(16, "0"), { signed: true });
      owners.push(socket);
      await ctx.room.webSocketMessage(socket, JSON.stringify({ type: "cursor", x: fraction }));
      await ctx.room.webSocketMessage(socket, bow("start", { x: fraction, y: fraction, pressure: fraction }));
    }
    for (let i = 0; i < 200; i++) {
      await ctx.room.webSocketMessage(owners[i % owners.length], JSON.stringify({ type: "pluck", x: fraction, y: fraction, force: fraction, pull: fraction, speed: fraction, width: fraction, sign: -1 }));
    }
    const { socket: browser } = await upgrade(ctx, "bbbbbbbbbbbbbbbb");
    const { socket: terminal } = await upgrade(ctx, "cccccccccccccccc", { signed: true });
    const webHello = message(browser, "hello");
    const sshHello = message(terminal, "hello");
    assert.equal(webHello.bows.length, 64);
    assert.equal(webHello.plucks.length, 200);
    assert.equal(webHello.cursors.length, 64);
    assert.equal(Object.hasOwn(sshHello, "bows"), false);
    assert.equal(sshHello.source, "ssh");
    assert.equal(typeof sshHello.bowId, "string");
    assert.deepEqual(sshHello.plucks, webHello.plucks);
    assert.deepEqual(sshHello.cursors, webHello.cursors);
    assert.equal(sshHello.members.length, 66);
    const bytes = Buffer.byteLength(JSON.stringify(sshHello));
    assert.ok(bytes < 64 * 1024, `SSH greeting ${bytes} bytes exceeds Go read limit`);
    assert.ok(Buffer.byteLength(JSON.stringify(webHello)) > bytes, "browser retains the full bow snapshot");
    t.diagnostic(`Full SSH greeting: ${bytes} bytes; browser with64 bows: ${Buffer.byteLength(JSON.stringify(webHello))} bytes`);
  });
});

const listenA = "0123456789abcdef".repeat(2), listenB = "fedcba9876543210".repeat(2);
const focus = (state, extra = {}) => JSON.stringify({ type: "audio-focus", state, ...extra });
const focusMessages = (socket) => socket.messages.filter((event) => event.type === "audio-focus");

test("paired audio focus preempts only its explicit group; silence/blur does not release background SSH listening", async () => {
  await withClock(async (advance) => {
    const ctx = await setup();
    const { socket: first } = await upgrade(ctx, "111111111111", { listen: listenA });
    const { socket: second } = await upgrade(ctx, "222222222222", { listen: listenA.toUpperCase() });
    const { socket: unrelated } = await upgrade(ctx, "333333333333", { listen: listenB });
    const { socket: terminal } = await upgrade(ctx, "444444444444", { signed: true });
    assert.equal(message(first, "hello").audioActive, false);
    assert.equal(message(second, "hello").audioActive, false);
    assert.equal(Object.hasOwn(message(terminal, "hello"), "audioActive"), false);
    await ctx.room.webSocketMessage(first, focus("claim"));
    assert.deepEqual(message(first, "audio-focus"), { type: "audio-focus", active: true });
    assert.deepEqual(message(second, "audio-focus"), { type: "audio-focus", active: false });
    await ctx.room.webSocketMessage(second, focus("claim"));
    assert.equal(message(first, "audio-focus").active, false);
    assert.equal(message(second, "audio-focus").active, true);
    assert.equal(focusMessages(unrelated).length, 0);
    assert.equal(focusMessages(terminal).length, 0);
    const count = focusMessages(second).length;
    // Background has no protocol event. Invalid blur states, inactivity,
    // maintenance, presence and SSH plucks cannot silently surrender its claim.
    await ctx.room.webSocketMessage(second, focus("blur"));
    advance(90_000); await ctx.room.alarm();
    await ctx.room.webSocketMessage(second, '{"type":"ping"}');
    await ctx.room.webSocketMessage(terminal, '{"type":"pluck","x":0.5}');
    assert.equal(message(second, "pluck").source, "ssh");
    assert.equal(focusMessages(second).length, count);
    assert.equal(message(second, "audio-focus").active, true);
    await ctx.room.webSocketMessage(unrelated, focus("claim"));
    assert.equal(message(unrelated, "audio-focus").active, true);
    assert.equal(focusMessages(second).length, count);
  });
});

test("release and disconnect fallback use only connected previously claimed listeners and survive hibernation", async () => {
  const ctx = await setup();
  const { socket: first } = await upgrade(ctx, "111111111111", { listen: listenA });
  const { socket: second } = await upgrade(ctx, "222222222222", { listen: listenA });
  const { socket: idle } = await upgrade(ctx, "333333333333", { listen: listenA });
  await ctx.room.webSocketMessage(first, focus("claim"));
  await ctx.room.webSocketMessage(second, focus("claim"));
  await ctx.hibernate();
  ctx.room.webSocketClose(second, 1000, "left", true);
  assert.equal(message(first, "audio-focus").active, true);
  assert.equal(message(idle, "audio-focus").active, false);
  await ctx.room.webSocketMessage(first, focus("release"));
  assert.equal(message(first, "audio-focus").active, false);
  assert.equal(message(idle, "audio-focus").active, false, "joining alone creates no fallback eligibility");
  const count = focusMessages(first).length;
  ctx.room.webSocketError(second, new Error("duplicate callback"));
  assert.equal(focusMessages(first).length, count);
  await ctx.room.webSocketMessage(first, focus("claim"));
  await ctx.room.webSocketMessage(idle, focus("claim"));
  ctx.room.webSocketError(idle, new Error("lost"));
  assert.equal(message(first, "audio-focus").active, true);
});

test("background resume restores eligibility without preempting an owner, including a fallback-rank owner", async () => {
  const ctx = await setup();
  const { socket: first } = await upgrade(ctx, "111111111111", { listen: listenA });
  const { socket: second } = await upgrade(ctx, "222222222222", { listen: listenA });
  const { socket: third } = await upgrade(ctx, "333333333333", { listen: listenA });
  await ctx.room.webSocketMessage(first, focus("resume"));
  assert.equal(message(first, "audio-focus").active, true, "resume may own when nobody claimed");
  await ctx.room.webSocketMessage(second, focus("claim"));
  await ctx.room.webSocketMessage(first, focus("resume"));
  assert.equal(message(first, "audio-focus").active, false, "duplicate resume cannot take back focus");
  await ctx.room.webSocketMessage(third, focus("resume"));
  assert.equal(message(second, "audio-focus").active, true);
  assert.equal(message(third, "audio-focus").active, false);
  await ctx.room.webSocketMessage(second, focus("release"));
  assert.equal(message(first, "audio-focus").active, true);
  await ctx.room.webSocketMessage(first, focus("release"));
  assert.equal(message(third, "audio-focus").active, true, "resumed fallback inherits ownership");
  const { socket: fourth } = await upgrade(ctx, "444444444444", { listen: listenA });
  // Force the newcomer to win the UUID lexical tie if both stayed at rank.5.
  const attachment = fourth.deserializeAttachment(); attachment.bowId = "00000000-0000-0000-0000-000000000000";
  fourth.serializeAttachment(attachment);
  await ctx.room.webSocketMessage(fourth, focus("resume"));
  assert.equal(message(third, "audio-focus").active, true, "resume never displaces a rank.5 owner");
  assert.equal(message(fourth, "audio-focus").active, false);
  await ctx.hibernate();
  ctx.room.webSocketClose(third, 1000, "left", true);
  assert.equal(message(fourth, "audio-focus").active, true);
});

test("invalid pairing/control claims cannot cross groups; tokens and group hashes stay out of public messages/storage", async () => {
  const ctx = await setup();
  for (const listen of ["", "short", "g".repeat(32), "0".repeat(33)]) {
    assert.equal((await upgrade(ctx, "111111111111", { listen })).response.status, 400);
  }
  assert.equal(ctx.state.sockets.length, 0);
  const { socket: first } = await upgrade(ctx, "111111111111", { listen: listenA });
  const { socket: second } = await upgrade(ctx, "222222222222", { listen: listenB });
  const { socket: legacy } = await upgrade(ctx, "333333333333");
  const group = first.deserializeAttachment().listenGroup;
  assert.match(group, /^[0-9a-f]{64}$/);
  assert.equal(JSON.stringify(first.deserializeAttachment()).includes(listenA), false);
  await ctx.room.webSocketMessage(first, focus("claim"));
  for (const state of ["invalid", "blur", null, { state: "claim" }]) await ctx.room.webSocketMessage(second, focus(state, { listen: listenA, group, who: "111111111111" }));
  await ctx.room.webSocketMessage(legacy, focus("claim", { listen: listenA, group }));
  assert.equal(focusMessages(first).length, 1);
  assert.equal(focusMessages(second).length, 0);
  assert.equal(focusMessages(legacy).length, 0);
  await ctx.room.webSocketMessage(second, focus("claim", { listen: listenA, group, who: "111111111111" }));
  assert.equal(message(first, "audio-focus").active, true);
  assert.equal(message(second, "audio-focus").active, true, "body cannot move the attached member into a different group");
  const presence = await (await ctx.room.fetch(new Request("https://room/presence"))).json();
  await ctx.room.alarm();
  const publicData = JSON.stringify([first.messages, second.messages, legacy.messages, presence, [...ctx.values]]);
  for (const secret of [listenA, listenB, group, second.deserializeAttachment().listenGroup]) assert.equal(publicData.includes(secret), false);
  for (const event of [...focusMessages(first), ...focusMessages(second)]) assert.deepEqual(Object.keys(event).sort(), ["active", "type"]);
});

test("focus claims are rate-bounded across hibernation and release bypasses an exhausted claim bucket", async () => {
  await withClock(async (advance) => {
    const ctx = await setup();
    const { socket: first } = await upgrade(ctx, "111111111111", { listen: listenA });
    const { socket: second } = await upgrade(ctx, "222222222222", { listen: listenA });
    for (let i = 0; i < 20; i++) await ctx.room.webSocketMessage(first, focus("claim"));
    assert.equal(focusMessages(first).length, 20, "each rejected optimistic claim still receives its authoritative grant");
    assert.equal(focusMessages(second).length, 6, "rejected claims do not amplify into the group");
    const rank = first.deserializeAttachment().focusClaim;
    await ctx.hibernate();
    await ctx.room.webSocketMessage(first, focus("resume"));
    assert.equal(focusMessages(first).length, 21);
    assert.equal(first.deserializeAttachment().focusClaim, rank, "hibernation does not reset the focus budget");
    await ctx.room.webSocketMessage(second, focus("claim"));
    const peerCount = focusMessages(second).length;
    await ctx.room.webSocketMessage(first, focus("claim"));
    assert.equal(message(first, "audio-focus").active, false, "rate-limited optimistic claimant must mute against the current owner");
    assert.equal(message(second, "audio-focus").active, true);
    assert.equal(focusMessages(second).length, peerCount);
    await ctx.room.webSocketMessage(first, focus("release"));
    await ctx.room.webSocketMessage(second, focus("release"));
    assert.equal(message(first, "audio-focus").active, false);
    advance(500);
    await ctx.room.webSocketMessage(first, focus("claim"));
    assert.equal(message(first, "audio-focus").active, true);
  });
});

test("focus grants, resume promotion, rate rejection and departure use stable IDs across fresh runtime socket wrappers", async () => {
  await withClock(async () => {
    const ctx = await setup({ freshSocketWrappers: true });
    const { socket: first } = await upgrade(ctx, "111111111111", { listen: listenA });
    const { socket: second } = await upgrade(ctx, "222222222222", { listen: listenA });
    const { socket: third } = await upgrade(ctx, "333333333333", { listen: listenA });
    assert.notEqual(ctx.state.getWebSockets()[0], ctx.state.getWebSockets()[0]);
    await ctx.room.webSocketMessage(first, focus("claim"));
    assert.equal(message(first, "audio-focus").active, true);
    assert.equal(message(second, "audio-focus").active, false);
    await ctx.room.webSocketMessage(second, focus("resume"));
    await ctx.room.webSocketMessage(first, focus("release"));
    assert.equal(message(second, "audio-focus").active, true);
    await ctx.room.webSocketMessage(third, focus("resume"));
    assert.equal(message(second, "audio-focus").active, true, "promotion writes through the enumerated owner wrapper");
    assert.equal(second.deserializeAttachment().focusClaim, 1);
    for (let i = 0; i < 20; i++) await ctx.room.webSocketMessage(first, focus("claim"));
    assert.equal(message(first, "audio-focus").active, true, "quota replies recognize handler/enumeration wrappers as one owner");
    await ctx.room.webSocketMessage(third, focus("claim"));
    await ctx.room.webSocketMessage(first, focus("claim"));
    assert.equal(message(first, "audio-focus").active, false);
    assert.equal(message(third, "audio-focus").active, true);
    ctx.room.webSocketClose(third, 1000, "left", true);
    assert.equal(message(first, "audio-focus").active, true, "departing handler wrapper is excluded by stable ID");
    await ctx.hibernate();
    await ctx.room.webSocketMessage(first, focus("release"));
    assert.equal(message(second, "audio-focus").active, true);
  });
});
