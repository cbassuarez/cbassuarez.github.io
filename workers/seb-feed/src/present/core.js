// present — pure rules for counting who is in a room.
//
// A browser has no sensor for bodies once the microphone and camera are
// excluded. What it can report is itself: a page that is open, whether it is
// being looked at, and the network it reached us from. A room is therefore
// the set of browsers that share a network egress (one IPv4 address, or one
// IPv6 /64) and have this page open. Each browser counts once, however many
// tabs it has open.
//
// Nothing here stores an address or a browser token. The Durable Object is
// named by a hash of the network key, and members are tracked by `pid`, a
// hash of the browser's ephemeral token.

export const PRESENT = Object.freeze({
  // A browser whose screen was off when it went quiet stays counted this long
  // after its last contact. A locked phone in a pocket is probably still in
  // the room; the count says so, and fades it out as that guess ages.
  AWAY_GRACE_MS: 20 * 60_000,
  // A browser that was being looked at and dropped without saying goodbye
  // (lost wifi, crashed) gets this long to reconnect before it is removed.
  BLIP_GRACE_MS: 45_000,
  // No ping for this long marks a socket dead. Visible tabs ping every 20s;
  // hidden tabs can be throttled to one timer a minute.
  STALE_LOOKING_MS: 50_000,
  STALE_AWAY_MS: 150_000,
  MAX_MEMBERS: 400,
});

const TOKEN_RE = /^[0-9a-f]{16,64}$/;
const SID_RE = /^[0-9a-f]{8,32}$/;
const ROOM_ID_RE = /^[0-9a-f]{64}$/;

export const isToken = (value) => typeof value === "string" && TOKEN_RE.test(value);
export const isSid = (value) => typeof value === "string" && SID_RE.test(value);
export const isRoomId = (value) => typeof value === "string" && ROOM_ID_RE.test(value);

function expandIPv6(raw) {
  let ip = raw.split("%")[0].toLowerCase();
  // An embedded IPv4 tail (::ffff:1.2.3.4) becomes two hextets.
  const v4Tail = ip.match(/(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4Tail) {
    const octets = v4Tail.slice(1).map(Number);
    if (octets.some((o) => o > 255)) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    ip = ip.slice(0, ip.length - v4Tail[0].length) + `${hi}:${lo}`;
  }
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 && missing !== 0) return null;
  if (halves.length === 2 && missing < 1) return null;
  const parts = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  if (parts.length !== 8) return null;
  if (!parts.every((p) => /^[0-9a-f]{1,4}$/.test(p))) return null;
  return parts.map((p) => p.padStart(4, "0"));
}

// The part of an address that devices on one local network share.
export function networkKey(rawIp) {
  const ip = String(rawIp ?? "").trim();
  if (!ip) return null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    if (ip.split(".").some((o) => Number(o) > 255)) return null;
    return `4:${ip}`;
  }
  if (!ip.includes(":")) return null;
  const hextets = expandIPv6(ip);
  if (!hextets) return null;
  // IPv4-mapped addresses are IPv4 clients.
  if (hextets.slice(0, 5).every((h) => h === "0000") && hextets[5] === "ffff") {
    const a = parseInt(hextets[6], 16);
    const b = parseInt(hextets[7], 16);
    return `4:${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
  }
  return `6:${hextets.slice(0, 4).join(":")}`;
}

async function sha256Hex(text) {
  const buffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function roomName(key) {
  return `present:v1:${await sha256Hex(`present-room-v1:${key}`)}`;
}

export async function pidFor(token) {
  return (await sha256Hex(`present-pid-v1:${token}`)).slice(0, 12);
}

export function isStale({ look, lastContact, now }) {
  return now - lastContact > (look ? PRESENT.STALE_LOOKING_MS : PRESENT.STALE_AWAY_MS);
}

// What remains of a browser once its last socket closes. A goodbye removes it;
// otherwise it is held for a grace period that depends on whether anyone was
// looking at it.
export function departureEntry({ pid, look, firstSeen, lastContact, bye, othersLive }) {
  if (bye || othersLive) return null;
  const grace = look ? PRESENT.BLIP_GRACE_MS : PRESENT.AWAY_GRACE_MS;
  return { pid, look: Boolean(look), firstSeen, lastContact, until: lastContact + grace };
}

// sockets:  [{ pid, look, firstSeen }]           — open connections
// detached: [{ pid, firstSeen, lastContact, until }] — recently gone quiet
// Returns one entry per browser, ordered by arrival:
//   looking — a tab is open and visible
//   away    — tabs are open but none is visible (screen off, other tab)
//   unheard — no connection; `ttl` ms remain before it stops counting
export function deriveMembers({ sockets, detached, now }) {
  const live = new Map();
  for (const s of sockets) {
    const prior = live.get(s.pid);
    if (prior) {
      prior.look = prior.look || Boolean(s.look);
      prior.firstSeen = Math.min(prior.firstSeen, s.firstSeen);
    } else {
      live.set(s.pid, { pid: s.pid, look: Boolean(s.look), firstSeen: s.firstSeen });
    }
  }
  const members = [];
  for (const m of live.values()) {
    members.push({ id: m.pid, state: m.look ? "looking" : "away", firstSeen: m.firstSeen });
  }
  for (const d of detached) {
    if (live.has(d.pid) || d.until <= now) continue;
    members.push({
      id: d.pid,
      state: "unheard",
      firstSeen: d.firstSeen,
      ttl: d.until - now,
      grace: d.look ? PRESENT.BLIP_GRACE_MS : PRESENT.AWAY_GRACE_MS,
    });
  }
  members.sort((a, b) => a.firstSeen - b.firstSeen || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return members.map(({ firstSeen, ...rest }) => rest);
}

export function tally(members) {
  const counts = { total: members.length, looking: 0, away: 0, unheard: 0 };
  for (const m of members) counts[m.state] += 1;
  return counts;
}
