import { test } from "node:test";
import assert from "node:assert/strict";
import { handleMessages, resolveRelay } from "../src/messages/routes.ts";
import { sha256Hex, signRelay } from "../src/messages/core.js";

const ADMIN = "a".repeat(64);
const CLIENT = "c".repeat(64);

function setup() {
  const values = new Map();
  const env = {
    HITS_KV: {
      get: async (key) => values.get(key) ?? null,
      put: async (key, value) => values.set(key, value),
      delete: async (key) => values.delete(key),
    },
    RELAY_SECRET: "status-test-secret",
    MESSAGES_ADMIN_CREDENTIALS: ADMIN,
  };
  const deps = {
    jsonHeaders: () => ({ "content-type": "application/json" }),
    checkRateLimit: async () => true,
    clientKey: () => CLIENT,
  };
  return { values, env, deps };
}

async function request(ctx, { method = "POST", body = { text: "hello" }, credential, surface = "ssh", signed = true, stale = false, tamper = false } = {}) {
  const raw = method === "GET" ? "" : JSON.stringify(body);
  const headers = { "content-type": "application/json" };
  if (credential !== undefined) {
    const fields = {
      ts: String(Date.now() - (stale ? 120_000 : 0)), method, path: "/api/status",
      surface, credential, client: CLIENT, bodyHash: await sha256Hex(raw),
    };
    Object.assign(headers, {
      "x-relay-ts": fields.ts, "x-relay-surface": surface, "x-relay-credential": credential,
      "x-relay-client": CLIENT,
    });
    if (signed) headers["x-relay-signature"] = await signRelay(ctx.env.RELAY_SECRET, fields);
  }
  const req = new Request("https://worker.example/api/status", {
    method, headers, body: method === "GET" ? undefined : tamper ? '{"text":"changed"}' : raw,
  });
  const resolved = await resolveRelay(req, ctx.env);
  if (resolved.reject) return { code: 401, data: { error: resolved.reject } };
  const response = await handleMessages(resolved.request, ctx.env, new URL(req.url), "*", resolved.relay, ctx.deps);
  return { code: response.status, data: await response.json(), headers: response.headers };
}

test("public reads work with no status, message secret or owner configuration", async () => {
  const ctx = setup();
  delete ctx.env.MESSAGES_ADMIN_CREDENTIALS;
  const result = await request(ctx, { method: "GET" });
  assert.equal(result.code, 200);
  assert.deepEqual(result.data, { status: null });
  assert.equal(result.headers.get("cache-control"), "no-store");
});

test("only a verified SSH relay carrying an allowlisted key may replace or clear the status", async () => {
  const ctx = setup();
  for (const identity of [
    {}, { credential: "" }, { credential: "b".repeat(64) },
    { credential: ADMIN, surface: "gemini" }, { credential: ADMIN, signed: false },
  ]) {
    for (const body of [{ text: "not mine" }, { clear: true }]) {
      const result = await request(ctx, { ...identity, body });
      assert.equal(result.code, 403, JSON.stringify(identity));
    }
  }
  assert.equal(ctx.values.size, 0);
});

test("a stale relay and a modified signed body are rejected before storage", async () => {
  const ctx = setup();
  assert.equal((await request(ctx, { credential: ADMIN, stale: true })).code, 401);
  assert.equal((await request(ctx, { credential: ADMIN, tamper: true })).code, 401);
  assert.equal(ctx.values.size, 0);
});

test("each owner post replaces the stored line and a fresh read sees only the latest", async () => {
  const ctx = setup();
  const first = await request(ctx, { credential: ADMIN, body: { text: "first line" } });
  assert.equal(first.code, 200);
  assert.equal(first.data.status.text, "first line");
  const second = await request(ctx, { credential: ADMIN, body: { text: "  second\nline\t—\u001b still here  " } });
  assert.equal(second.code, 200);
  assert.equal(second.data.status.text, "second line — still here");
  assert.ok(Number.isFinite(Date.parse(second.data.status.at)));
  assert.equal(ctx.values.size, 1, "there is no history key or message-board record");
  assert.doesNotMatch([...ctx.values.values()].join(""), /first line/);
  assert.deepEqual((await request(ctx, { method: "GET" })).data, second.data);
  const cleared = await request(ctx, { credential: ADMIN, body: { clear: true } });
  assert.deepEqual(cleared.data, { status: null });
  assert.equal(ctx.values.size, 0);
});

test("empty and overlong writes leave the previous line intact without silent truncation", async () => {
  const ctx = setup();
  await request(ctx, { credential: ADMIN, body: { text: "keep me" } });
  for (const body of [{ text: " \n " }, { text: 3 }, { text: "😀".repeat(501) }, {}]) {
    assert.equal((await request(ctx, { credential: ADMIN, body })).code, 422);
  }
  assert.equal((await request(ctx, { method: "GET" })).data.status.text, "keep me");
  assert.equal((await request(ctx, { credential: ADMIN, body: { text: "x".repeat(9000) } })).code, 413);
});

test("writes fail closed when owner credentials are unconfigured, and honor the existing rate limit", async () => {
  const ctx = setup();
  delete ctx.env.MESSAGES_ADMIN_CREDENTIALS;
  assert.equal((await request(ctx, { credential: ADMIN })).code, 403);
  ctx.env.MESSAGES_ADMIN_CREDENTIALS = ADMIN;
  ctx.deps.checkRateLimit = async () => false;
  assert.equal((await request(ctx, { credential: ADMIN })).code, 429);
  assert.equal(ctx.values.size, 0);
});
