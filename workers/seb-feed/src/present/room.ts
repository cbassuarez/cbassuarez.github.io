// present — one Durable Object per network. It holds the open sockets of the
// browsers on that network that have /labs/present open, and tells each of
// them how many there are. See ./core.js for what is and is not counted.
//
// Storage holds only `pid` hashes and times for browsers that went quiet, and
// is cleared when the room empties.

import {
  PRESENT,
  departureEntry,
  deriveMembers,
  isSid,
  isStale,
  isToken,
  pidFor,
} from "./core.js";

interface PresentAttachment {
  pid: string;
  sid: string;
  look: boolean;
  firstSeen: number;
  lastMsg: number;
  bye: boolean;
  // Set once the departure has been counted, so a later close event for the
  // same socket (possibly after hibernation) does not count it again.
  gone?: boolean;
  msgTokens: number;
}

interface Detached {
  pid: string;
  look: boolean;
  firstSeen: number;
  lastContact: number;
  until: number;
}

const DETACHED_KEY = "detached-v1";
const ALARM_INTERVAL_MS = 20_000;
const MESSAGE_MAX_BYTES = 256;
const MESSAGE_BUCKET = 8;
const MESSAGE_REFILL_PER_MS = 2 / 1000;

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

function readAttachment(ws: WebSocket): PresentAttachment | null {
  try {
    const att = ws.deserializeAttachment() as PresentAttachment | null;
    if (!att || typeof att.pid !== "string") return null;
    return att;
  } catch {
    return null;
  }
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const text = await request.text();
    if (text.length > MESSAGE_MAX_BYTES) return null;
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export class PresentRoom {
  private readonly state: DurableObjectState;
  private detached: Map<string, Detached> = new Map();
  // Sockets already accounted for in this lifetime. Backs up `gone` on the
  // attachment, which cannot be written once a socket has closed.
  private departed: WeakSet<WebSocket> = new WeakSet();

  constructor(state: DurableObjectState, _env: unknown) {
    this.state = state;
    this.state.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    void this.state.blockConcurrencyWhile(async () => {
      try {
        const stored = await this.state.storage.get<Detached[]>(DETACHED_KEY);
        if (Array.isArray(stored)) {
          for (const d of stored) if (d && typeof d.pid === "string") this.detached.set(d.pid, d);
        }
      } catch {
        this.detached = new Map();
      }
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.endsWith("/socket")) return this.handleSocket(request, url);
    if (request.method === "POST" && url.pathname.endsWith("/bye")) return this.handleBye(request);
    if (request.method === "POST" && url.pathname.endsWith("/forget")) return this.handleForget(request);
    return jsonResponse({ error: "not_found" }, 404);
  }

  private async handleSocket(request: Request, url: URL): Promise<Response> {
    if ((request.headers.get("upgrade") || "").toLowerCase() !== "websocket") {
      return new Response("expected websocket upgrade", { status: 426 });
    }
    const token = String(url.searchParams.get("token") || "").toLowerCase();
    const sid = String(url.searchParams.get("sid") || "").toLowerCase();
    if (!isToken(token) || !isSid(sid)) return jsonResponse({ error: "bad_token" }, 400);
    const look = url.searchParams.get("look") !== "0";
    const pid = await pidFor(token);
    const now = Date.now();

    const live = this.liveSockets();
    let firstSeen = this.detached.get(pid)?.firstSeen ?? now;
    const known = new Set(this.detached.keys());
    for (const ws of live) {
      const att = readAttachment(ws);
      if (!att) continue;
      known.add(att.pid);
      if (att.pid === pid) firstSeen = Math.min(firstSeen, att.firstSeen);
    }
    if (!known.has(pid) && known.size >= PRESENT.MAX_MEMBERS) {
      return jsonResponse({ error: "room_full" }, 503);
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const attachment: PresentAttachment = {
      pid,
      sid,
      look,
      firstSeen,
      lastMsg: now,
      bye: false,
      msgTokens: MESSAGE_BUCKET,
    };
    server.serializeAttachment(attachment);
    this.state.acceptWebSocket(server, [pid]);

    if (this.detached.delete(pid)) await this.persist();
    const members = this.members(now);
    try {
      server.send(
        JSON.stringify({
          type: "hello",
          you: pid,
          room: this.state.id.toString(),
          now,
          members,
        })
      );
    } catch {
      // gone already; the runtime reaps it
    }
    this.broadcast(members, now, server);
    await this.ensureAlarm();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== "string" || raw.length === 0 || raw.length > MESSAGE_MAX_BYTES) return;
    const att = readAttachment(ws);
    if (!att || att.bye) return;
    const now = Date.now();
    att.msgTokens = Math.min(MESSAGE_BUCKET, att.msgTokens + (now - att.lastMsg) * MESSAGE_REFILL_PER_MS);
    att.lastMsg = now;
    if (att.msgTokens < 1) {
      ws.serializeAttachment(att);
      return;
    }
    att.msgTokens -= 1;
    let msg: any;
    try {
      msg = JSON.parse(raw);
    } catch {
      ws.serializeAttachment(att);
      return;
    }
    const type = msg && typeof msg === "object" ? String(msg.type || "") : "";

    if (type === "look") {
      const look = Boolean(msg.look);
      const changed = look !== att.look;
      att.look = look;
      ws.serializeAttachment(att);
      if (changed) this.broadcast(this.members(now), now);
      return;
    }

    if (type === "bye") {
      att.bye = true;
      ws.serializeAttachment(att);
      await this.depart(ws, now);
      try {
        ws.close(1000, "bye");
      } catch {
        // already closed
      }
      return;
    }

    ws.serializeAttachment(att);
  }

  async webSocketClose(ws: WebSocket, code: number, _reason: string, _wasClean: boolean): Promise<void> {
    await this.depart(ws, Date.now());
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, "closing");
    } catch {
      // already closed
    }
  }

  async webSocketError(ws: WebSocket, _error: unknown): Promise<void> {
    await this.depart(ws, Date.now());
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    let changed = false;
    for (const ws of this.liveSockets()) {
      const att = readAttachment(ws);
      if (!att) continue;
      const lastContact = this.lastContact(ws, att);
      if (!isStale({ look: att.look, lastContact, now })) continue;
      // Count the departure from the last time we heard from it, not from now.
      if (await this.depart(ws, lastContact, { quiet: true })) changed = true;
      try {
        ws.close(4000, "stale");
      } catch {
        // already closed
      }
    }
    for (const [pid, d] of this.detached) {
      if (d.until <= now) {
        this.detached.delete(pid);
        changed = true;
      }
    }
    if (changed) {
      await this.persist();
      this.broadcast(this.members(now), now);
    }
    if (this.liveSockets().length > 0 || this.detached.size > 0) {
      await this.state.storage.setAlarm(now + ALARM_INTERVAL_MS);
    } else {
      await this.state.storage.deleteAll();
    }
  }

  // A page that is closing sends this by beacon as well as over its socket,
  // since the socket message is often lost while a page unloads.
  private async handleBye(request: Request): Promise<Response> {
    const body = await readJson(request);
    const token = String(body?.token || "").toLowerCase();
    const sid = String(body?.sid || "").toLowerCase();
    if (!isToken(token) || !isSid(sid)) return jsonResponse({ error: "bad_token" }, 400);
    const pid = await pidFor(token);
    const now = Date.now();
    for (const ws of this.state.getWebSockets(pid)) {
      const att = readAttachment(ws);
      if (!att || att.sid !== sid) continue;
      att.bye = true;
      try {
        ws.serializeAttachment(att);
      } catch {
        // closed between list and write
      }
      await this.depart(ws, now);
      try {
        ws.close(1000, "bye");
      } catch {
        // already closed
      }
    }
    // The socket may have closed before the beacon arrived and left a grace
    // entry behind; a goodbye clears it unless another tab is still open.
    const stillOpen = this.liveSockets().some((ws) => readAttachment(ws)?.pid === pid);
    if (!stillOpen && this.detached.delete(pid)) {
      await this.persist();
      this.broadcast(this.members(now), now);
    }
    return new Response(null, { status: 204 });
  }

  // The same browser connected from a different network: it has left this room.
  private async handleForget(request: Request): Promise<Response> {
    const body = await readJson(request);
    const token = String(body?.token || "").toLowerCase();
    if (!isToken(token)) return jsonResponse({ error: "bad_token" }, 400);
    const pid = await pidFor(token);
    let changed = false;
    for (const ws of this.state.getWebSockets(pid)) {
      if (!this.markGone(ws)) continue;
      changed = true;
      try {
        ws.close(4001, "moved");
      } catch {
        // already closed
      }
    }
    if (this.detached.delete(pid)) {
      changed = true;
      await this.persist();
    }
    if (changed) this.broadcast(this.members(Date.now()), Date.now());
    return new Response(null, { status: 204 });
  }

  // Returns true if the room changed.
  private async depart(ws: WebSocket, lastContact: number, opts: { quiet?: boolean } = {}): Promise<boolean> {
    const att = readAttachment(ws);
    if (!this.markGone(ws) || !att) return false;
    const othersLive = this.liveSockets().some((other) => readAttachment(other)?.pid === att.pid);
    const entry = departureEntry({
      pid: att.pid,
      look: att.look,
      firstSeen: att.firstSeen,
      lastContact,
      bye: att.bye,
      othersLive,
    });
    if (entry) {
      this.detached.set(att.pid, entry);
      await this.persist();
    }
    if (!opts.quiet) {
      const now = Date.now();
      this.broadcast(this.members(now), now);
    }
    await this.ensureAlarm();
    return true;
  }

  // Returns false if the socket was already counted as gone.
  private markGone(ws: WebSocket): boolean {
    if (this.departed.has(ws)) return false;
    this.departed.add(ws);
    const att = readAttachment(ws);
    if (att?.gone) return false;
    if (att) {
      att.gone = true;
      try {
        ws.serializeAttachment(att);
      } catch {
        // closed: the WeakSet covers the rest of this lifetime
      }
    }
    return true;
  }

  private lastContact(ws: WebSocket, att: PresentAttachment): number {
    let pong = 0;
    try {
      pong = this.state.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
    } catch {
      pong = 0;
    }
    return Math.max(att.lastMsg, pong);
  }

  private liveSockets(): WebSocket[] {
    return this.state.getWebSockets().filter((ws) => {
      if (this.departed.has(ws) || ws.readyState !== WebSocket.OPEN) return false;
      const att = readAttachment(ws);
      return Boolean(att && !att.bye && !att.gone);
    });
  }

  private members(now: number) {
    const sockets = [];
    for (const ws of this.liveSockets()) {
      const att = readAttachment(ws);
      if (att) sockets.push({ pid: att.pid, look: att.look, firstSeen: att.firstSeen });
    }
    return deriveMembers({ sockets, detached: [...this.detached.values()], now });
  }

  private broadcast(members: ReturnType<typeof deriveMembers>, now: number, exclude?: WebSocket): void {
    const message = JSON.stringify({ type: "room", now, members });
    for (const ws of this.liveSockets()) {
      if (ws === exclude) continue;
      try {
        ws.send(message);
      } catch {
        // dead socket; the runtime reaps it
      }
    }
  }

  private async persist(): Promise<void> {
    try {
      if (this.detached.size === 0) await this.state.storage.delete(DETACHED_KEY);
      else await this.state.storage.put(DETACHED_KEY, [...this.detached.values()]);
    } catch {
      // observability surfaces it; the next change retries
    }
  }

  private async ensureAlarm(): Promise<void> {
    try {
      if ((await this.state.storage.getAlarm()) == null) {
        await this.state.storage.setAlarm(Date.now() + ALARM_INTERVAL_MS);
      }
    } catch {
      // best effort
    }
  }
}
