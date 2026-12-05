import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PRESENT,
  departureEntry,
  deriveMembers,
  isStale,
  networkKey,
  pidFor,
  roomName,
  tally,
} from "../src/present/core.js";

test("IPv4 clients on one network share a key", () => {
  assert.equal(networkKey("203.0.113.7"), "4:203.0.113.7");
  assert.equal(networkKey(" 203.0.113.7 "), "4:203.0.113.7");
  assert.equal(networkKey("203.0.113.256"), null);
});

test("IPv6 clients are grouped by their /64", () => {
  const a = networkKey("2001:db8:abcd:12:1c2b:3a4f:5e6d:7a8b");
  const b = networkKey("2001:0db8:abcd:0012:ffff:0:0:1");
  const c = networkKey("2001:db8:abcd:13::1");
  assert.equal(a, "6:2001:0db8:abcd:0012");
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.equal(networkKey("2001:db8:abcd:12::1%en0"), a);
});

test("IPv4-mapped IPv6 is treated as IPv4", () => {
  assert.equal(networkKey("::ffff:198.51.100.4"), "4:198.51.100.4");
  assert.equal(networkKey("::ffff:c633:6404"), "4:198.51.100.4");
});

test("malformed addresses have no network", () => {
  for (const bad of ["", null, "unknown", "1::2::3", "2001:db8:::1", "1:2:3:4:5:6:7:8:9", "gggg::1"]) {
    assert.equal(networkKey(bad), null, String(bad));
  }
  assert.equal(networkKey("::1"), "6:0000:0000:0000:0000");
});

test("room names and pids are stable hashes that do not contain the input", async () => {
  const name = await roomName("4:203.0.113.7");
  assert.equal(name, await roomName("4:203.0.113.7"));
  assert.notEqual(name, await roomName("4:203.0.113.8"));
  assert.ok(!name.includes("203.0.113.7"));
  const pid = await pidFor("a".repeat(32));
  assert.match(pid, /^[0-9a-f]{12}$/);
  assert.notEqual(pid, await pidFor("b".repeat(32)));
});

test("a browser with several tabs counts once, looking if any tab is visible", () => {
  const members = deriveMembers({
    sockets: [
      { pid: "aaa", look: false, firstSeen: 20 },
      { pid: "aaa", look: true, firstSeen: 10 },
      { pid: "bbb", look: false, firstSeen: 15 },
    ],
    detached: [],
    now: 100,
  });
  assert.deepEqual(members, [
    { id: "aaa", state: "looking" },
    { id: "bbb", state: "away" },
  ]);
  assert.deepEqual(tally(members), { total: 2, looking: 1, away: 1, unheard: 0 });
});

test("a goodbye removes a browser at once", () => {
  assert.equal(departureEntry({ pid: "a", look: false, firstSeen: 0, lastContact: 50, bye: true, othersLive: false }), null);
});

test("closing one of two tabs keeps the browser counted", () => {
  assert.equal(departureEntry({ pid: "a", look: true, firstSeen: 0, lastContact: 50, bye: false, othersLive: true }), null);
});

test("a phone that went quiet with its screen off fades over the away grace", () => {
  const entry = departureEntry({ pid: "a", look: false, firstSeen: 0, lastContact: 1_000, bye: false, othersLive: false });
  assert.equal(entry.until, 1_000 + PRESENT.AWAY_GRACE_MS);
  const later = 1_000 + 5 * 60_000;
  const [m] = deriveMembers({ sockets: [], detached: [entry], now: later });
  assert.equal(m.state, "unheard");
  assert.equal(m.ttl, PRESENT.AWAY_GRACE_MS - 5 * 60_000);
  assert.equal(m.grace, PRESENT.AWAY_GRACE_MS);
  assert.deepEqual(deriveMembers({ sockets: [], detached: [entry], now: entry.until }), []);
});

test("a looked-at page that drops without goodbye only gets a short grace", () => {
  const entry = departureEntry({ pid: "a", look: true, firstSeen: 0, lastContact: 1_000, bye: false, othersLive: false });
  assert.equal(entry.until, 1_000 + PRESENT.BLIP_GRACE_MS);
});

test("a reconnected browser is live, not unheard, and keeps its place", () => {
  const detached = [{ pid: "aaa", look: false, firstSeen: 5, lastContact: 50, until: 10_000 }];
  const members = deriveMembers({
    sockets: [
      { pid: "bbb", look: true, firstSeen: 1 },
      { pid: "aaa", look: true, firstSeen: 5 },
      { pid: "ccc", look: true, firstSeen: 9 },
    ],
    detached,
    now: 100,
  });
  assert.deepEqual(members.map((m) => [m.id, m.state]), [["bbb", "looking"], ["aaa", "looking"], ["ccc", "looking"]]);
});

test("visible tabs go stale sooner than hidden ones", () => {
  const now = 1_000_000;
  assert.equal(isStale({ look: true, lastContact: now - PRESENT.STALE_LOOKING_MS - 1, now }), true);
  assert.equal(isStale({ look: false, lastContact: now - PRESENT.STALE_LOOKING_MS - 1, now }), false);
  assert.equal(isStale({ look: false, lastContact: now - PRESENT.STALE_AWAY_MS - 1, now }), true);
});
