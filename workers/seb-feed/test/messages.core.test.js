import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DECAY_MS,
  DAY_MS,
  REDACTED,
  applyDecay,
  newMessageId,
  normalizeText,
  screenBoardText,
  senderTag,
  sha256Hex,
  signRelay,
  targetRedactions,
  tokenize,
  verifyRelay,
  wordCount,
  wordOrder,
} from "../src/messages/core.js";

const START = Date.UTC(2026, 11, 1);

function decayTo(record, now) {
  const next = applyDecay(record, now);
  return next ? { ...record, text: next.text, redacted: next.redacted, complete: next.complete } : record;
}

test("decay is linear over ten days", () => {
  assert.equal(targetRedactions(20, START, START), 0);
  assert.equal(targetRedactions(20, START, START + DECAY_MS / 2), 10);
  assert.equal(targetRedactions(20, START, START + DECAY_MS - 1), 19);
  assert.equal(targetRedactions(20, START, START + DECAY_MS), 20);
  assert.equal(targetRedactions(20, 0, START + DECAY_MS), 0, "no decay before it starts");
});

test("redaction overwrites words and keeps the shape", () => {
  const text = "the room was warm and someone said hello\nthen left";
  let record = { id: "abc123", text, redacted: 0, decayStart: START };
  record = decayTo(record, START + 3 * DAY_MS);
  const gone = record.text.split(/\s+/).filter((w) => w.startsWith(REDACTED)).length;
  assert.equal(gone, 3, "3 of 10 words by day 3");
  assert.equal(record.text.length, text.length, "same length");
  assert.deepEqual(
    tokenize(record.text).filter((t) => !/\S/.test(t)),
    tokenize(text).filter((t) => !/\S/.test(t)),
    "whitespace and line breaks unchanged"
  );
  record = decayTo(record, START + DECAY_MS);
  assert.ok(record.complete);
  assert.match(record.text, new RegExp(`^[${REDACTED}\\s]+$`), "nothing readable is left");
  assert.ok(!/[a-z]/i.test(record.text), "no letters survive in storage");
});

test("decay resumes from the stored count and never un-redacts", () => {
  const base = { id: "z9", text: "one two three four five six seven eight nine ten", redacted: 0, decayStart: START };
  const stepwise = [2, 5, 9].reduce((rec, day) => decayTo(rec, START + day * DAY_MS), base);
  const direct = decayTo(base, START + 9 * DAY_MS);
  assert.equal(stepwise.text, direct.text, "same result whether the cron ran often or rarely");
  assert.equal(applyDecay(stepwise, START + 9 * DAY_MS), null, "no change when already current");
});

test("word order is fixed per id and differs between ids", () => {
  assert.deepEqual(wordOrder("same", 12), wordOrder("same", 12));
  assert.notDeepEqual(wordOrder("one-id", 12), wordOrder("other-id", 12));
  assert.deepEqual([...wordOrder("x", 8)].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7]);
});

test("normalizeText strips control characters and caps length", () => {
  assert.equal(normalizeText("  hi\u0007 there\r\n\n\n\nok  ", 100), "hi there\n\nok");
  assert.equal(Array.from(normalizeText("é".repeat(300), 280)).length, 280);
  assert.equal(wordCount("a  b\nc"), 3);
});

test("the board filter blocks links and personal details", () => {
  assert.equal(screenBoardText("see https://example.com").ok, false);
  assert.equal(screenBoardText("visit example.com today").ok, false);
  assert.equal(screenBoardText("write me at a@b.co").ok, false);
  assert.equal(screenBoardText("call 555-123-4567").ok, false);
  assert.equal(screenBoardText("I live at 12 Oak Street").ok, false);
  assert.equal(screenBoardText("x").ok, false);
  assert.deepEqual(screenBoardText("  the string was lovely tonight  "), { ok: true, text: "the string was lovely tonight" });
});

test("sender tags are stable, scoped and never contain the credential", async () => {
  const a = await senderTag("secret", "dm", "cred-1");
  assert.equal(a, await senderTag("secret", "dm", "cred-1"));
  assert.notEqual(a, await senderTag("secret", "board", "cred-1"), "scopes don't link");
  assert.notEqual(a, await senderTag("other-secret", "dm", "cred-1"), "depends on the secret");
  assert.match(a, /^[0-9a-f]{32}$/);
});

// Shared with cli-server/relay_test.go: both sides must produce this signature.
const VECTOR = {
  secret: "test-relay-secret",
  fields: {
    ts: "1796000000000",
    method: "POST",
    path: "/api/dm",
    surface: "ssh",
    credential: "a".repeat(64),
    client: "b".repeat(64),
    bodyHash: "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
  },
  signature: "6674d86542b5bb930037738a8dcc30aa23ffca8d505153a16cf036b6bb9fb854",
};

test("relay signature matches the shared Go test vector", async () => {
  assert.equal(await sha256Hex("hello"), VECTOR.fields.bodyHash);
  assert.equal(await signRelay(VECTOR.secret, VECTOR.fields), VECTOR.signature);
});

test("relay verification rejects forgery, tampering and replays outside the window", async () => {
  const now = Number(VECTOR.fields.ts);
  assert.deepEqual(await verifyRelay(VECTOR.secret, VECTOR.fields, VECTOR.signature, now), { ok: true });
  assert.equal((await verifyRelay("wrong", VECTOR.fields, VECTOR.signature, now)).reason, "relay_signature");
  assert.equal(
    (await verifyRelay(VECTOR.secret, { ...VECTOR.fields, path: "/api/inbox" }, VECTOR.signature, now)).reason,
    "relay_signature"
  );
  assert.equal(
    (await verifyRelay(VECTOR.secret, { ...VECTOR.fields, credential: "c".repeat(64) }, VECTOR.signature, now)).reason,
    "relay_signature"
  );
  assert.equal((await verifyRelay(VECTOR.secret, VECTOR.fields, VECTOR.signature, now + 61_000)).reason, "relay_stale");
  assert.equal((await verifyRelay("", VECTOR.fields, VECTOR.signature, now)).reason, "relay_unconfigured");
  assert.equal(
    (await verifyRelay(VECTOR.secret, { ...VECTOR.fields, surface: "web" }, VECTOR.signature, now)).reason,
    "relay_surface"
  );
});

test("message ids sort by time", () => {
  const bytes = new Uint8Array([1, 2, 3, 4, 5]);
  assert.ok(newMessageId(1000, bytes) < newMessageId(2000, bytes));
});
