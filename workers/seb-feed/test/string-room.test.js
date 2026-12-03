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

async function setup({ persisted = [], sockets = [] } = {}) {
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
    getWebSockets() { return this.sockets; },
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
    get room() { return room; },
    async hibernate() { room = new StringRoom(state, env); await state.ready; },
  };
}

async function upgrade(ctx, who, { signed = false, source = "ssh", tamper = false } = {}) {
  const url = new URL(`https://worker.example/api/string/socket?who=${who}&source=ssh`);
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
