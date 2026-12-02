// The checks that decide whether the board and DMs are safe to switch on:
// a bot flood, the digest limit, what ends up in storage, and the decay.
// Runs the real route code against an in-memory KV and a fake clock.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { handleMessages, runMessageMaintenance } from "../src/messages/routes.ts";
import { DAY_MS } from "../src/messages/core.js";

const START = Date.UTC(2026, 11, 1, 9);
let now = START;
const realNow = Date.now;
before(() => {
  Date.now = () => now;
});
after(() => {
  Date.now = realNow;
});

class FakeKV {
  constructor() {
    this.map = new Map();
  }
  async get(k) {
    return this.map.has(k) ? this.map.get(k).value : null;
  }
  async put(k, v, opts = {}) {
    this.map.set(k, { value: String(v), metadata: opts.metadata ?? null });
  }
  async delete(k) {
    this.map.delete(k);
  }
  async list({ prefix = "" }) {
    const keys = [...this.map.keys()]
      .filter((k) => k.startsWith(prefix))
      .sort()
      .map((name) => ({ name, metadata: this.map.get(name).metadata }));
    return { keys, list_complete: true };
  }
  dump() {
    return JSON.stringify([...this.map.entries()]);
  }
}

const hex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");
const ADMIN = "a".repeat(64);

function setup() {
  const kv = new FakeKV();
  const env = { HITS_KV: kv, MESSAGES_SECRET: "test-messages-secret", MESSAGES_ADMIN_CREDENTIALS: ADMIN };
  const digests = [];
  const windows = new Map();
  const deps = {
    jsonHeaders: () => ({ "content-type": "application/json" }),
    // Same shape as the RATE_LIMIT_MESSAGES_POST binding: 6 per minute per key.
    checkRateLimit: async (_binding, key) => {
      const w = `${key}:${Math.floor(now / 60000)}`;
      const n = (windows.get(w) || 0) + 1;
      windows.set(w, n);
      return n <= 6;
    },
    clientKey: (req) => req.headers.get("cf-connecting-ip") || "unknown",
    verifyTurnstile: async (_req, token) => (token === "valid" ? { ok: true } : { ok: false, error: "turnstile_failed" }),
    sendDigest: async (subject, message) => {
      digests.push({ subject, message });
      return true;
    },
  };
  return { kv, env, deps, digests };
}

async function call(ctx, path, { method = "POST", body = {}, relay = null, ip = "203.0.113.7" } = {}) {
  const headers = { "content-type": "application/json", "cf-connecting-ip": relay ? `relay:${relay.client}` : ip };
  const req = new Request(`https://worker.example${path}`, {
    method,
    headers,
    body: method === "GET" ? undefined : JSON.stringify(body),
  });
  const res = await handleMessages(req, ctx.env, new URL(req.url), "*", relay, ctx.deps);
  return { status: res.status, body: await res.json() };
}

test("a 1,000-post flood from one address with a new key each time puts nothing on the public board", async () => {
  const ctx = setup();
  const client = hex(32);
  let accepted = 0;
  for (let i = 0; i < 1000; i += 1) {
    now = START + i * 3600; // 1,000 tries over one hour
    const relay = { surface: "ssh", credential: hex(32), client };
    const r = await call(ctx, "/api/board", { body: { text: `buy cheap things now ${i}` }, relay });
    if (r.status === 200) accepted += 1;
  }
  assert.ok(accepted <= 10, `at most 10 a day from one address, got ${accepted}`);
  const board = await call(ctx, "/api/board", { method: "GET" });
  assert.equal(board.body.posts.length, 0, "nothing reaches the public board without approval");
});

test("a 1,000-message DM flood is capped, and web posts without Turnstile are refused", async () => {
  const ctx = setup();
  const client = hex(32);
  let accepted = 0;
  for (let i = 0; i < 1000; i += 1) {
    now = START + i * 3600;
    const r = await call(ctx, "/api/dm", { body: { text: `hello ${i}` }, relay: { surface: "ssh", credential: hex(32), client } });
    if (r.status === 200) accepted += 1;
  }
  assert.ok(accepted <= 10, `DMs from one address capped, got ${accepted}`);

  let webAccepted = 0;
  for (let i = 0; i < 200; i += 1) {
    const r = await call(ctx, "/api/board", { body: { text: `web spam ${i}`, token: hex(32), turnstileToken: "" }, ip: `198.51.100.${i % 250}` });
    if (r.status === 200) webAccepted += 1;
  }
  assert.equal(webAccepted, 0, "no web post without Turnstile");
});

test("the digest goes out at most once a day and carries no message text", async () => {
  const ctx = setup();
  for (let i = 0; i < 5; i += 1) {
    now = START + i * 1000;
    await call(ctx, "/api/dm", { body: { text: `private words number ${i}` }, relay: { surface: "ssh", credential: hex(32), client: hex(32) } });
  }
  for (let run = 0; run < 12; run += 1) {
    now = START + 60_000 + run * 5 * 60_000; // an hour of 5-minute cron runs
    await runMessageMaintenance(ctx.env, now, ctx.deps);
  }
  assert.equal(ctx.digests.length, 1, "one digest in an hour of cron runs");
  assert.match(ctx.digests[0].subject, /5 new messages/);
  assert.ok(!/private words/.test(JSON.stringify(ctx.digests)), "digest has counts only");
  now = START + DAY_MS + 120_000;
  await runMessageMaintenance(ctx.env, now, ctx.deps);
  assert.equal(ctx.digests.length, 2, "next day, another one (still unread)");
});

test("opening the inbox again reveals unread DMs beyond its latest 50", async () => {
  const ctx = setup();
  const admin = { surface: "ssh", credential: ADMIN, client: hex(32) };
  const ids = [];
  for (let i = 0; i < 51; i += 1) {
    now = START + i * 1000;
    const dm = await call(ctx, "/api/dm", {
      body: { text: `a message for seb ${i}` },
      relay: { surface: "ssh", credential: hex(32), client: hex(32) },
    });
    assert.equal(dm.status, 200);
    ids.push(dm.body.id);
  }

  const first = await call(ctx, "/api/inbox", { relay: admin });
  assert.equal(first.body.dms.length, 50);
  assert.equal(first.body.dms.every((dm) => dm.unread), true);
  assert.equal(first.body.dms.some((dm) => dm.id === ids[0]), false);

  const second = await call(ctx, "/api/inbox", { relay: admin });
  assert.equal(second.body.dms.length, 50);
  assert.equal(second.body.dms[0].id, ids[0], "the older unread DM comes before already read messages");
  assert.equal(second.body.dms[0].unread, true);
  assert.equal(second.body.dms.filter((dm) => dm.unread).length, 1);
  assert.equal(JSON.parse(await ctx.kv.get(`msg:dm:${ids[0]}`)).status, "read");

  const third = await call(ctx, "/api/inbox", { relay: admin });
  assert.equal(third.body.dms.some((dm) => dm.unread), false, "all 51 messages have now been exposed for reading");
});

test("storage never holds a raw address, browser token or key hash input", async () => {
  const ctx = setup();
  now = START;
  const token = hex(32);
  const credential = hex(32);
  await call(ctx, "/api/dm", { body: { text: "from the web", token, turnstileToken: "valid" }, ip: "203.0.113.7" });
  await call(ctx, "/api/board", { body: { text: "a line from the web", token, turnstileToken: "valid" }, ip: "203.0.113.7" });
  await call(ctx, "/api/dm", { body: { text: "from a terminal" }, relay: { surface: "ssh", credential, client: hex(32) } });
  const dump = ctx.kv.dump();
  assert.ok(!dump.includes("203.0.113.7"), "no raw IP");
  assert.ok(!dump.includes(token), "no raw browser token");
  assert.ok(!dump.includes(credential), "no raw key credential");
});

test("approved posts, read DMs and seen replies are redacted in storage after ten days", async () => {
  const ctx = setup();
  const admin = { surface: "ssh", credential: ADMIN, client: hex(32) };
  const sender = { surface: "ssh", credential: hex(32), client: hex(32) };
  now = START;
  const post = await call(ctx, "/api/board", { body: { text: "the string was lovely tonight" }, relay: sender });
  const dm = await call(ctx, "/api/dm", { body: { text: "thank you for the piece" }, relay: sender });

  assert.equal((await call(ctx, "/api/inbox", { relay: sender })).status, 403, "only the admin key opens the inbox");
  await call(ctx, "/api/inbox", { relay: admin }); // reading starts the DM's ten days
  await call(ctx, "/api/inbox/approve", { body: { id: post.body.id }, relay: admin });
  await call(ctx, "/api/inbox/reply", { body: { id: dm.body.id, text: "thank you for listening" }, relay: admin });
  const mail = await call(ctx, "/api/mail", { relay: sender });
  assert.equal(mail.body.messages[0].reply.text, "thank you for listening", "the sender's key finds the reply");
  assert.equal((await call(ctx, "/api/mail", { relay: { ...sender, credential: hex(32) } })).body.messages.length, 0, "another key finds nothing");

  now = START + 5 * DAY_MS;
  await runMessageMaintenance(ctx.env, now, ctx.deps);
  const half = JSON.parse(await ctx.kv.get(`msg:board:${post.body.id}`));
  assert.ok(half.redacted > 0 && half.redacted < half.words, "partly redacted at day five");

  now = START + 10 * DAY_MS + 60_000;
  await runMessageMaintenance(ctx.env, now, ctx.deps);
  const stored = JSON.parse(await ctx.kv.get(`msg:board:${post.body.id}`));
  assert.ok(!/[a-z]/i.test(stored.text), "no readable words left in the stored board post");
  const board = await call(ctx, "/api/board", { method: "GET" });
  assert.equal(board.body.posts.length, 1, "the shape stays on the board");
  assert.equal(await ctx.kv.get(`msg:dm:${dm.body.id}`), null, "the DM and its reply are deleted");
});
