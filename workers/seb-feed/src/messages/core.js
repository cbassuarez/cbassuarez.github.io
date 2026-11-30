// Pure logic for the board, DMs and replies: decay, sender tags, relay
// signatures and the public-board content filter. No I/O, so it runs under
// `node --test` as well as inside the worker.

export const DAY_MS = 24 * 60 * 60 * 1000;

// Messages are redacted word by word, linearly, over ten days. Storage is the
// truth: a redacted word is overwritten in KV, not hidden at render time.
export const DECAY_MS = 10 * DAY_MS;

export const LIMITS = {
  boardChars: 280,
  dmChars: 2000,
  replyChars: 2000,
  pendingBoardMax: 100,
  dmPerDay: 60,
  perSenderPerDay: 5,
  perClientPerDay: 10,
};

export const RELAY_WINDOW_MS = 60_000;
export const RELAY_SURFACES = new Set(["ssh", "gemini"]);
export const REDACTED = "█"; // █

// ── deterministic word order ──────────────────────────────────────────────

export function fnv1a(input) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The order in which a message's words disappear. Fixed per message id, so the
// cron can resume from a count instead of storing the order.
export function wordOrder(id, count) {
  const order = Array.from({ length: count }, (_, i) => i);
  const rand = mulberry32(fnv1a(String(id)));
  for (let i = count - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

// ── decay ────────────────────────────────────────────────────────────────

// Alternating runs of non-space ("words") and whitespace.
export function tokenize(text) {
  return String(text).split(/(\s+)/).filter((token) => token.length > 0);
}

export function wordCount(text) {
  return tokenize(text).filter((token) => /\S/.test(token)).length;
}

export function redactToken(token) {
  return Array.from(token, () => REDACTED).join("");
}

// How many words should be gone by `now`. Linear over `durationMs`; nothing
// before decay starts, everything at or after the end.
export function targetRedactions(words, decayStart, now, durationMs = DECAY_MS) {
  if (!decayStart || words <= 0) return 0;
  const elapsed = now - decayStart;
  if (elapsed <= 0) return 0;
  if (elapsed >= durationMs) return words;
  return Math.min(words, Math.floor((elapsed / durationMs) * words));
}

// Returns the next stored state, or null if nothing has changed yet.
// record: { id, text, redacted, decayStart }
export function applyDecay(record, now, durationMs = DECAY_MS) {
  const tokens = tokenize(record.text);
  const wordIndexes = [];
  tokens.forEach((token, index) => {
    if (/\S/.test(token)) wordIndexes.push(index);
  });
  const words = wordIndexes.length;
  const done = Math.max(0, Number(record.redacted) || 0);
  const target = targetRedactions(words, record.decayStart, now, durationMs);
  if (words === 0) {
    return record.decayStart && now >= record.decayStart ? { text: record.text, redacted: 0, words: 0, complete: true } : null;
  }
  if (target <= done) return null;
  const order = wordOrder(record.id, words);
  for (let k = done; k < target; k += 1) {
    const tokenIndex = wordIndexes[order[k]];
    tokens[tokenIndex] = redactToken(tokens[tokenIndex]);
  }
  return { text: tokens.join(""), redacted: target, words, complete: target >= words };
}

// ── text ─────────────────────────────────────────────────────────────────

// Keep newlines, drop other control characters, trim, cap by code points.
export function normalizeText(input, maxChars) {
  const stripped = String(input ?? "")
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const chars = Array.from(stripped);
  return chars.length > maxChars ? chars.slice(0, maxChars).join("").trim() : stripped;
}

// Public-board filter: the same personal-details rules as Tell me about your
// day (workers/tmayd-api/src/lib/moderation.ts), so a post can't carry a link,
// an address or someone's contact details onto the public wall. DMs skip this:
// people may need to leave an email for a reply. Posts still wait for approval.
const URL_RE = /\b(?:https?:\/\/|www\.)\S+/i;
const BARE_DOMAIN_RE =
  /\b[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.(?:com|net|org|io|app|co|us|uk|de|fr|gov|edu|info|biz|me|dev|xyz|tv|live|art)\b/i;
const EMAIL_RE = /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/i;
const PHONE_RE =
  /(?:\+?\d[\s\-.()]?){7,}\d|\b\d{3}[\s\-.]\d{3}[\s\-.]\d{4}\b|\b\(\d{3}\)\s*\d{3}[\s\-.]\d{4}\b/;
const SSN_RE = /\b\d{3}-\d{2}-\d{4}\b/;
const STREET_RE =
  /\b\d{1,6}\s+(?:[a-z]+\s+){0,3}(?:st|street|ave|avenue|rd|road|blvd|boulevard|ln|lane|dr|drive|ct|court|way|pl|place|ter|terrace|pkwy|parkway|hwy|highway)\b/i;

export function screenBoardText(input) {
  const text = normalizeText(input, LIMITS.boardChars);
  if (Array.from(text).length < 2) return { ok: false, reason: "too_short" };
  if (URL_RE.test(text) || BARE_DOMAIN_RE.test(text)) return { ok: false, reason: "link" };
  if (EMAIL_RE.test(text)) return { ok: false, reason: "email" };
  if (PHONE_RE.test(text)) return { ok: false, reason: "phone" };
  if (SSN_RE.test(text)) return { ok: false, reason: "id_number" };
  if (STREET_RE.test(text)) return { ok: false, reason: "address" };
  return { ok: true, text };
}

// ── identity ─────────────────────────────────────────────────────────────

const encoder = new TextEncoder();

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(data) {
  const bytes = typeof data === "string" ? encoder.encode(data) : data;
  return toHex(await crypto.subtle.digest("SHA-256", bytes));
}

export async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

// A sender tag is scoped per piece (board, dm, guestbook) so the same key or
// browser can't be linked across them. Only the tag is ever stored.
export async function senderTag(secret, scope, credential) {
  return (await hmacHex(secret, `${scope}:${credential}`)).slice(0, 32);
}

export function constantTimeEqual(a, b) {
  const left = String(a);
  const right = String(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

// ── relay (SSH/Gemini server → worker) ───────────────────────────────────
// The Go server signs every request it makes on a visitor's behalf. The
// worker only trusts the visitor fields when the signature and timestamp hold.
// Field order is shared with cli-server/relay.go; change both together.

export function relayPayload({ ts, method, path, surface, credential, client, bodyHash }) {
  return [ts, String(method).toUpperCase(), path, surface, credential, client, bodyHash].join("\n");
}

export async function signRelay(secret, fields) {
  return hmacHex(secret, relayPayload(fields));
}

const HEX64 = /^[0-9a-f]{64}$/;

export async function verifyRelay(secret, fields, signature, now) {
  if (!secret) return { ok: false, reason: "relay_unconfigured" };
  const ts = Number(fields.ts);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > RELAY_WINDOW_MS) return { ok: false, reason: "relay_stale" };
  if (!RELAY_SURFACES.has(fields.surface)) return { ok: false, reason: "relay_surface" };
  if (fields.credential !== "" && !HEX64.test(fields.credential)) return { ok: false, reason: "relay_credential" };
  if (!HEX64.test(fields.client)) return { ok: false, reason: "relay_client" };
  if (!HEX64.test(fields.bodyHash)) return { ok: false, reason: "relay_body" };
  const expected = await signRelay(secret, fields);
  return constantTimeEqual(expected, signature) ? { ok: true } : { ok: false, reason: "relay_signature" };
}

// ── ids ──────────────────────────────────────────────────────────────────

// Short, sortable-by-time ids: base36 time + random suffix.
export function newMessageId(now, randomBytes) {
  const suffix = Array.from(randomBytes.slice(0, 5), (b) => (b % 36).toString(36)).join("");
  return `${now.toString(36).padStart(9, "0")}${suffix}`;
}
