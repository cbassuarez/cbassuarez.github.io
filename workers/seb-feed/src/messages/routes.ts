// The board, DMs to seb, replies, and the admin inbox.
//
// Three doors write here: the website (behind Turnstile, identity = a random
// token kept in the browser), and SSH / Gemini through the cli-server relay
// (identity = a hash of the visitor's SSH key or client certificate, signed by
// the relay). Only HMAC sender tags are stored; raw keys, certificates and IPs
// never are. Stored text decays word by word over ten days (see core.js), and
// the cron below is what actually overwrites it.

import {
  DAY_MS,
  LIMITS,
  applyDecay,
  constantTimeEqual,
  newMessageId,
  normalizeText,
  screenBoardText,
  senderTag,
  sha256Hex,
  verifyRelay,
  wordCount,
} from "./core.js";

export type Relay = { surface: string; credential: string; client: string };

export type MessageDeps = {
  jsonHeaders: (allowOrigin: string) => HeadersInit;
  checkRateLimit: (binding: any, key: string) => Promise<boolean>;
  clientKey: (request: Request) => string;
  verifyTurnstile: (request: Request, token: string, action: string) => Promise<{ ok: boolean; error?: string }>;
  sendDigest: (subject: string, message: string) => Promise<boolean>;
};

type Reply = { text: string; at: number; seenAt: number; decayStart: number; redacted: number; words: number };

type MessageRecord = {
  id: string;
  kind: "board" | "dm";
  text: string;
  tag: string;
  source: "web" | "ssh" | "gemini";
  createdAt: number;
  status: "pending" | "approved" | "unread" | "read";
  decayStart: number;
  redacted: number;
  words: number;
  approvedAt?: number;
  reply?: Reply | null;
};

type Meta = { s: string; t: number; d: number; r: number; w: number; g: string; rd?: number; rr?: number; rw?: number; ra?: number };

export const MESSAGE_WEB_TURNSTILE_ACTION = "message_v1";
const PENDING_TTL_MS = 14 * DAY_MS;
const UNSEEN_REPLY_MS = 30 * DAY_MS;
const DIGEST_EVERY_MS = 24 * 60 * 60 * 1000;
const WEB_TOKEN = /^[0-9a-f]{32,64}$/;

// ── relay ────────────────────────────────────────────────────────────────

// Verify a cli-server request and, if it holds, rewrite cf-connecting-ip so
// every existing per-IP limit (guestbook, String sockets, rate limits) counts
// the visitor, not the Fly machine every terminal visitor arrives from.
export async function resolveRelay(
  request: Request,
  env: any
): Promise<{ request: Request; relay: Relay | null; reject?: string }> {
  const signature = request.headers.get("x-relay-signature");
  if (!signature) return { request, relay: null };
  const url = new URL(request.url);
  const body =
    request.method === "GET" || request.method === "HEAD" ? new ArrayBuffer(0) : await request.clone().arrayBuffer();
  const header = (name: string) => request.headers.get(name) || "";
  const fields = {
    ts: header("x-relay-ts"),
    method: request.method,
    path: url.pathname + url.search,
    surface: header("x-relay-surface"),
    credential: header("x-relay-credential"),
    client: header("x-relay-client"),
    bodyHash: await sha256Hex(new Uint8Array(body)),
  };
  const result = await verifyRelay(env.RELAY_SECRET || "", fields, signature, Date.now());
  if (!result.ok) return { request, relay: null, reject: result.reason };
  const headers = new Headers(request.headers);
  headers.set("cf-connecting-ip", `relay:${fields.client}`);
  const rewritten = new Request(request.url, {
    method: request.method,
    headers,
    body: body.byteLength > 0 ? body : undefined,
  });
  return { request: rewritten, relay: { surface: fields.surface, credential: fields.credential, client: fields.client } };
}

// ── storage ──────────────────────────────────────────────────────────────

const key = (kind: string, id: string) => `msg:${kind}:${id}`;

function metaOf(record: MessageRecord): Meta {
  const meta: Meta = {
    s: record.status,
    t: record.createdAt,
    d: record.decayStart,
    r: record.redacted,
    w: record.words,
    g: record.tag,
  };
  if (record.reply) {
    meta.rd = record.reply.decayStart;
    meta.rr = record.reply.redacted;
    meta.rw = record.reply.words;
    meta.ra = record.reply.at;
  }
  return meta;
}

async function put(kv: KVNamespace, record: MessageRecord) {
  await kv.put(key(record.kind, record.id), JSON.stringify(record), { metadata: metaOf(record) });
}

async function get(kv: KVNamespace, kind: string, id: string): Promise<MessageRecord | null> {
  if (!/^[0-9a-z]{6,20}$/.test(id)) return null;
  const raw = await kv.get(key(kind, id));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as MessageRecord;
  } catch {
    return null;
  }
}

async function listMeta(kv: KVNamespace, kind: string): Promise<Array<{ id: string; meta: Meta }>> {
  const out: Array<{ id: string; meta: Meta }> = [];
  let cursor: string | undefined;
  do {
    const page: any = await kv.list({ prefix: `msg:${kind}:`, cursor });
    for (const k of page.keys) {
      if (k.metadata) out.push({ id: k.name.slice(`msg:${kind}:`.length), meta: k.metadata as Meta });
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return out;
}

async function bumpDailyCount(kv: KVNamespace, name: string, now: number): Promise<number> {
  const day = new Date(now).toISOString().slice(0, 10);
  const k = `msg:count:${day}:${name}`;
  const next = (Number(await kv.get(k)) || 0) + 1;
  await kv.put(k, String(next), { expirationTtl: 2 * 24 * 60 * 60 });
  return next;
}

// ── responses ────────────────────────────────────────────────────────────

function respond(deps: MessageDeps, allowOrigin: string, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: deps.jsonHeaders(allowOrigin) });
}

const publicMessage = (r: MessageRecord) => ({
  id: r.id,
  text: r.text,
  at: new Date(r.approvedAt || r.createdAt).toISOString(),
  source: r.source,
  redacted: r.redacted,
  words: r.words,
});

// ── who is writing ───────────────────────────────────────────────────────

type Caller = { source: "web" | "ssh" | "gemini"; credential: string; rateKey: string };

async function callerFor(
  request: Request,
  body: any,
  relay: Relay | null,
  deps: MessageDeps,
  { needsTurnstile }: { needsTurnstile: boolean }
): Promise<{ caller?: Caller; error?: string; status?: number }> {
  if (relay) {
    return {
      caller: { source: relay.surface as Caller["source"], credential: relay.credential, rateKey: deps.clientKey(request) },
    };
  }
  const token = String(body?.token || "").toLowerCase();
  const credential = WEB_TOKEN.test(token) ? token : "";
  if (needsTurnstile) {
    const check = await deps.verifyTurnstile(request, String(body?.turnstileToken || ""), MESSAGE_WEB_TURNSTILE_ACTION);
    if (!check.ok) return { error: check.error || "turnstile_failed", status: 403 };
  }
  return { caller: { source: "web", credential, rateKey: deps.clientKey(request) } };
}

function isAdmin(env: any, relay: Relay | null): boolean {
  if (!relay || relay.surface !== "ssh" || !relay.credential) return false;
  const admins = String(env.MESSAGES_ADMIN_CREDENTIALS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return admins.some((admin) => constantTimeEqual(admin, relay.credential));
}

// ── routes ───────────────────────────────────────────────────────────────

const ROUTES = new Set([
  "/api/status",
  "/api/board",
  "/api/dm",
  "/api/mail",
  "/api/messages/delete",
  "/api/inbox",
  "/api/inbox/approve",
  "/api/inbox/reject",
  "/api/inbox/reply",
]);

export async function handleMessages(
  request: Request,
  env: any,
  url: URL,
  allowOrigin: string,
  relay: Relay | null,
  deps: MessageDeps
): Promise<Response | null> {
  if (!ROUTES.has(url.pathname)) return null;
  const kv: KVNamespace | undefined = env.HITS_KV;
  // The latest owner-written line is independent of the decaying message
  // board: one key, no history, no expiry. resolveRelay has already verified
  // the SSH identity before it reaches this handler.
  if (url.pathname === "/api/status") {
    const reply = (status: number, body: unknown) => {
      const response = respond(deps, allowOrigin, status, body);
      response.headers.set("cache-control", "no-store");
      return response;
    };
    if (!kv) return reply(503, { error: "status_unconfigured" });
    if (request.method === "GET") {
      let status = null;
      try {
        const raw = await kv.get("site:status");
        if (raw) {
          const saved = JSON.parse(raw);
          if (typeof saved?.text === "string" && typeof saved?.at === "string") {
            status = { text: saved.text, at: saved.at };
          }
        }
      } catch {
        return reply(503, { error: "status_unavailable" });
      }
      return reply(200, { status });
    }
    if (request.method !== "POST") return reply(405, { error: "method_not_allowed" });
    if (!isAdmin(env, relay)) return reply(403, { error: "status_not_allowed" });
    if (!(await deps.checkRateLimit(env.RATE_LIMIT_MESSAGES_POST, `status:${relay!.credential}`))) {
      return reply(429, { error: "rate_limited" });
    }
    let body: any;
    try {
      const raw = await request.text();
      if (new TextEncoder().encode(raw).byteLength > 8192) return reply(413, { error: "status_too_long" });
      body = JSON.parse(raw);
    } catch {
      return reply(400, { error: "invalid_json" });
    }
    if (body?.clear === true && body.text === undefined) {
      await kv.delete("site:status");
      return reply(200, { status: null });
    }
    if (typeof body?.text !== "string") return reply(422, { error: "status_required" });
    // Status is a single line, including when pasted or piped from a file.
    const text = body.text.replace(/\s+/gu, " ").replace(/[\u0000-\u001f\u007f]/g, "").trim();
    if (!text) return reply(422, { error: "status_required" });
    if (Array.from(text).length > 500) return reply(422, { error: "status_too_long" });
    const status = { text, at: new Date().toISOString() };
    await kv.put("site:status", JSON.stringify(status));
    return reply(200, { status });
  }
  const secret = String(env.MESSAGES_SECRET || "");
  if (!kv || !secret) return respond(deps, allowOrigin, 503, { error: "messages_unconfigured" });
  const now = Date.now();

  if (url.pathname === "/api/board" && request.method === "GET") {
    const approved = (await listMeta(kv, "board"))
      .filter((m) => m.meta.s === "approved")
      .sort((a, b) => b.meta.t - a.meta.t)
      .slice(0, 60);
    const records = (await Promise.all(approved.map((m) => get(kv, "board", m.id)))).filter(Boolean) as MessageRecord[];
    return respond(deps, allowOrigin, 200, { posts: records.map(publicMessage), at: new Date(now).toISOString() });
  }

  if (request.method !== "POST") return respond(deps, allowOrigin, 405, { error: "method_not_allowed" });

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  // ── admin (SSH, allowlisted key only) ──
  if (url.pathname.startsWith("/api/inbox")) {
    if (!isAdmin(env, relay)) return respond(deps, allowOrigin, 403, { error: "not_allowed" });

    if (url.pathname === "/api/inbox") {
      const [boardMeta, dmMeta] = await Promise.all([listMeta(kv, "board"), listMeta(kv, "dm")]);
      const pending = boardMeta.filter((m) => m.meta.s === "pending").sort((a, b) => a.meta.t - b.meta.t);
      // Keep unread messages reachable even when more than one inbox page
      // has accumulated. Opening this page marks its unread DMs as read, so
      // the next opening brings the remaining unread ones to the front.
      const dms = dmMeta
        .sort((a, b) => Number(b.meta.s === "unread") - Number(a.meta.s === "unread") || b.meta.t - a.meta.t)
        .slice(0, 50);
      const pendingRecords = (await Promise.all(pending.map((m) => get(kv, "board", m.id)))).filter(Boolean) as MessageRecord[];
      const dmRecords = (await Promise.all(dms.map((m) => get(kv, "dm", m.id)))).filter(Boolean) as MessageRecord[];
      // Opening the inbox is reading: unread DMs start their ten days now.
      await Promise.all(
        dmRecords
          .filter((r) => r.status === "unread")
          .map((r) => put(kv, { ...r, status: "read", decayStart: now }))
      );
      return respond(deps, allowOrigin, 200, {
        pending: pendingRecords.map((r) => ({ id: r.id, text: r.text, at: new Date(r.createdAt).toISOString(), source: r.source })),
        dms: dmRecords.map((r) => ({
          id: r.id,
          text: r.text,
          at: new Date(r.createdAt).toISOString(),
          source: r.source,
          unread: r.status === "unread",
          canReply: Boolean(r.tag),
          reply: r.reply ? { text: r.reply.text, seen: Boolean(r.reply.seenAt) } : null,
        })),
      });
    }

    const id = String(body?.id || "");
    if (url.pathname === "/api/inbox/approve" || url.pathname === "/api/inbox/reject") {
      const record = await get(kv, "board", id);
      if (!record || record.status !== "pending") return respond(deps, allowOrigin, 404, { error: "not_pending" });
      if (url.pathname.endsWith("/reject")) {
        await kv.delete(key("board", id));
        return respond(deps, allowOrigin, 200, { ok: true, rejected: id });
      }
      await put(kv, { ...record, status: "approved", approvedAt: now, decayStart: now });
      return respond(deps, allowOrigin, 200, { ok: true, approved: id });
    }

    if (url.pathname === "/api/inbox/reply") {
      const record = await get(kv, "dm", id);
      if (!record) return respond(deps, allowOrigin, 404, { error: "no_such_message" });
      if (!record.tag) return respond(deps, allowOrigin, 409, { error: "sender_cannot_receive_replies" });
      const text = normalizeText(body?.text, LIMITS.replyChars);
      if (!text) return respond(deps, allowOrigin, 400, { error: "reply_required" });
      const reply: Reply = { text, at: now, seenAt: 0, decayStart: 0, redacted: 0, words: wordCount(text) };
      await put(kv, { ...record, status: "read", decayStart: record.decayStart || now, reply });
      return respond(deps, allowOrigin, 200, { ok: true, replied: id });
    }
  }

  // ── public writes ──
  if (url.pathname === "/api/board" || url.pathname === "/api/dm") {
    const isBoard = url.pathname === "/api/board";
    const who = await callerFor(request, body, relay, deps, { needsTurnstile: true });
    if (!who.caller) return respond(deps, allowOrigin, who.status || 400, { error: who.error });
    const { caller } = who;
    if (!(await deps.checkRateLimit(env.RATE_LIMIT_MESSAGES_POST, caller.rateKey))) {
      return respond(deps, allowOrigin, 429, { error: "rate_limited" });
    }

    let text: string;
    if (isBoard) {
      const screened = screenBoardText(body?.text);
      if (!screened.ok) return respond(deps, allowOrigin, 422, { error: "not_allowed_on_board", reason: screened.reason });
      text = screened.text;
      const pending = (await listMeta(kv, "board")).filter((m) => m.meta.s === "pending").length;
      if (pending >= LIMITS.pendingBoardMax) return respond(deps, allowOrigin, 503, { error: "board_queue_full" });
    } else {
      text = normalizeText(body?.text, LIMITS.dmChars);
      if (Array.from(text).length < 2) return respond(deps, allowOrigin, 400, { error: "message_required" });
      if ((await bumpDailyCount(kv, "dm-all", now)) > LIMITS.dmPerDay) {
        return respond(deps, allowOrigin, 503, { error: "inbox_full_today" });
      }
    }

    const scope = isBoard ? "board" : "dm";
    const tag = caller.credential ? await senderTag(secret, scope, caller.credential) : "";
    const senderKey = tag || (await sha256Hex(`${scope}:${caller.rateKey}`)).slice(0, 32);
    if ((await bumpDailyCount(kv, `${scope}-${senderKey}`, now)) > LIMITS.perSenderPerDay) {
      return respond(deps, allowOrigin, 429, { error: "daily_limit" });
    }
    // Per address too: a new SSH key per request resets the per-sender count,
    // so without this one address could fill the queue for everyone.
    const clientCount = await bumpDailyCount(kv, `${scope}-client-${(await sha256Hex(caller.rateKey)).slice(0, 32)}`, now);
    if (clientCount > LIMITS.perClientPerDay) {
      return respond(deps, allowOrigin, 429, { error: "daily_limit" });
    }

    const id = newMessageId(now, crypto.getRandomValues(new Uint8Array(5)));
    const record: MessageRecord = {
      id,
      kind: scope,
      text,
      tag,
      source: caller.source,
      createdAt: now,
      status: isBoard ? "pending" : "unread",
      decayStart: 0,
      redacted: 0,
      words: wordCount(text),
      reply: null,
    };
    await put(kv, record);
    return respond(deps, allowOrigin, 200, {
      ok: true,
      id,
      status: record.status,
      repliesPossible: !isBoard && Boolean(tag),
      deletable: Boolean(tag),
    });
  }

  if (url.pathname === "/api/mail") {
    const who = await callerFor(request, body, relay, deps, { needsTurnstile: false });
    if (!who.caller || !who.caller.credential) return respond(deps, allowOrigin, 400, { error: "identity_required" });
    if (!(await deps.checkRateLimit(env.RATE_LIMIT_MESSAGES_POST, who.caller.rateKey))) {
      return respond(deps, allowOrigin, 429, { error: "rate_limited" });
    }
    const tag = await senderTag(secret, "dm", who.caller.credential);
    const mine = (await listMeta(kv, "dm")).filter((m) => m.meta.g && constantTimeEqual(m.meta.g, tag));
    const records = (await Promise.all(mine.map((m) => get(kv, "dm", m.id)))).filter(Boolean) as MessageRecord[];
    // Seeing a reply starts its ten days.
    await Promise.all(
      records
        .filter((r) => r.reply && !r.reply.seenAt)
        .map((r) => put(kv, { ...r, reply: { ...(r.reply as Reply), seenAt: now, decayStart: now } }))
    );
    return respond(deps, allowOrigin, 200, {
      messages: records
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((r) => ({
          id: r.id,
          sentAt: new Date(r.createdAt).toISOString(),
          text: r.text,
          reply: r.reply ? { text: r.reply.text, at: new Date(r.reply.at).toISOString() } : null,
        })),
    });
  }

  if (url.pathname === "/api/messages/delete") {
    const kind = body?.kind === "board" ? "board" : body?.kind === "dm" ? "dm" : "";
    const who = await callerFor(request, body, relay, deps, { needsTurnstile: false });
    if (!kind || !who.caller || !who.caller.credential) return respond(deps, allowOrigin, 400, { error: "identity_required" });
    const record = await get(kv, kind, String(body?.id || ""));
    if (!record) return respond(deps, allowOrigin, 404, { error: "no_such_message" });
    const tag = await senderTag(secret, kind, who.caller.credential);
    if (!record.tag || !constantTimeEqual(record.tag, tag)) return respond(deps, allowOrigin, 403, { error: "not_yours" });
    await kv.delete(key(kind, record.id));
    return respond(deps, allowOrigin, 200, { ok: true, deleted: record.id });
  }

  return respond(deps, allowOrigin, 404, { error: "not_found" });
}

// ── cron: decay, expiry, digest ──────────────────────────────────────────

export async function runMessageMaintenance(env: any, now: number, deps: MessageDeps): Promise<void> {
  const kv: KVNamespace | undefined = env.HITS_KV;
  if (!kv || !env.MESSAGES_SECRET) return;
  let pending = 0;
  let unread = 0;

  for (const kind of ["board", "dm"] as const) {
    for (const { id, meta } of await listMeta(kv, kind)) {
      if (meta.s === "pending") pending += 1;
      if (meta.s === "unread") unread += 1;

      const expiredPending = meta.s === "pending" && now - meta.t > PENDING_TTL_MS;
      const mainDue = meta.d > 0 && meta.r < meta.w;
      const replyStale = kind === "dm" && meta.ra && !meta.rd && now - meta.ra > UNSEEN_REPLY_MS;
      const replyDue = kind === "dm" && (meta.rd || 0) > 0 && (meta.rr || 0) < (meta.rw || 0);
      const mainDone = meta.d > 0 && meta.r >= meta.w;
      const replyDone = !meta.ra || ((meta.rd || 0) > 0 && (meta.rr || 0) >= (meta.rw || 0));
      if (expiredPending) {
        await kv.delete(key(kind, id));
        pending -= 1;
        continue;
      }
      if (kind === "dm" && mainDone && replyDone) {
        await kv.delete(key(kind, id));
        continue;
      }
      if (!mainDue && !replyDue && !replyStale) continue;

      const record = await get(kv, kind, id);
      if (!record) continue;
      let next = record;
      const main = applyDecay(record, now);
      if (main) next = { ...next, text: main.text, redacted: main.redacted, words: main.words };
      if (next.reply) {
        let reply = next.reply;
        if (!reply.seenAt && !reply.decayStart && now - reply.at > UNSEEN_REPLY_MS) reply = { ...reply, decayStart: now };
        const decayed = applyDecay({ id: `${record.id}:reply`, text: reply.text, redacted: reply.redacted, decayStart: reply.decayStart }, now);
        if (decayed) reply = { ...reply, text: decayed.text, redacted: decayed.redacted, words: decayed.words };
        next = { ...next, reply };
      }
      // Fully redacted DMs (and their replies) are deleted in the same pass.
      const mainComplete = next.decayStart > 0 && next.redacted >= next.words;
      const replyComplete = !next.reply || (next.reply.decayStart > 0 && next.reply.redacted >= next.reply.words);
      if (kind === "dm" && mainComplete && replyComplete) {
        await kv.delete(key(kind, id));
        continue;
      }
      await put(kv, next);
    }
  }

  // One email a day at most, only when something is waiting, counts only.
  // Message text never leaves the site, so nothing escapes the decay.
  if (pending > 0 || unread > 0) {
    const last = Number(await kv.get("msg:digest:last")) || 0;
    if (now - last >= DIGEST_EVERY_MS) {
      const parts = [];
      if (unread > 0) parts.push(`${unread} new message${unread === 1 ? "" : "s"}`);
      if (pending > 0) parts.push(`${pending} board post${pending === 1 ? "" : "s"} waiting`);
      const summary = parts.join(", ");
      const sent = await deps.sendDigest(
        `[cbassuarez.com] ${summary}`,
        `${summary}.\n\nread and answer them with:\n  ssh ssh.cbassuarez.com inbox\n\n(counts only: message text never leaves the site.)`
      );
      if (sent) await kv.put("msg:digest:last", String(now));
    }
  }
}

// One-time cleanup: the old guestbook signer keys were unsalted SHA-256 of an
// IP address, which can be reversed by trying every IPv4 address. New
// signatures use HMAC tags; this removes the old keys, a page per cron run.
export async function migrateGuestbookSigners(env: any): Promise<void> {
  const kv: KVNamespace | undefined = env.HITS_KV;
  if (!kv || !env.MESSAGES_SECRET) return;
  if (await kv.get("guestbook:signer-migration-v2")) return;
  const page: any = await kv.list({ prefix: "guestbook:signer:" });
  await Promise.all(page.keys.map((k: { name: string }) => kv.delete(k.name)));
  if (page.list_complete) await kv.put("guestbook:signer-migration-v2", new Date().toISOString());
}
