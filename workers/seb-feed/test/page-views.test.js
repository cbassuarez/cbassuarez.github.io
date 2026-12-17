import { test } from "node:test";
import assert from "node:assert/strict";
import { PAGE_VIEWS_KEY, SHOWN_KEY, countPageView, readAllTimePageViews, readShownPageViews } from "../src/page-views.ts";

const DAY_MS = 86_400_000;
const day = (iso) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
const iso = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);

// A fake Cloudflare zone: `views` maps a day number to that day's page views.
// Days older than `retention` before `today` are gone, as in the real API.
function setup({ views, today, retention = 364, record } = {}) {
  const values = new Map();
  if (record) values.set(PAGE_VIEWS_KEY, JSON.stringify(record));
  const queries = [];
  let failing = false;
  const fetchImpl = async (_url, init) => {
    const { variables } = JSON.parse(init.body);
    queries.push(variables);
    if (failing) return new Response("down", { status: 503 });
    const groups = [];
    for (let n = day(variables.since); n <= day(variables.until); n += 1) {
      if (n < day(today) - retention || !(views.get(n) > 0)) continue;
      groups.push({ dimensions: { date: iso(n) }, sum: { pageViews: views.get(n) } });
    }
    return Response.json({ data: { viewer: { zones: [{ httpRequests1dGroups: groups }] } } });
  };
  const env = {
    HITS_KV: {
      get: async (key) => values.get(key) ?? null,
      put: async (key, value) => values.set(key, value),
    },
    CF_ZONE_ID: "zone",
    CF_API_TOKEN: "token",
  };
  return {
    env, values, queries,
    fail: () => { failing = true; },
    read: (todayIso) => readAllTimePageViews(env, { now: new Date(`${todayIso}T12:00:00Z`), fetchImpl }),
    visit: (todayIso) => countPageView(env, { now: new Date(`${todayIso}T12:00:00Z`), fetchImpl }),
    stored: () => JSON.parse(values.get(PAGE_VIEWS_KEY)),
  };
}

function everyDay(fromIso, toIso, perDay) {
  const views = new Map();
  for (let n = day(fromIso); n <= day(toIso); n += 1) views.set(n, perDay);
  return views;
}

test("the first read counts the whole retained year and folds in every settled day", async () => {
  const ctx = setup({ views: everyDay("2025-01-01", "2026-12-10", 10), today: "2026-12-10" });
  const result = await ctx.read("2026-12-10");
  assert.equal(result.since, "2025-12-11");
  assert.equal(result.value, 365 * 10);
  assert.deepEqual(ctx.stored(), { since: "2025-12-11", through: "2026-12-08", total: 363 * 10 });
});

test("days that leave Cloudflare's window stay in the count", async () => {
  const views = everyDay("2025-01-01", "2027-06-01", 10);
  const ctx = setup({ views, today: "2026-12-10" });
  await ctx.read("2026-12-10");
  // Half a year later the oldest folded days are long gone from Cloudflare.
  const later = setup({ views, today: "2027-06-01", record: ctx.stored() });
  const result = await later.read("2027-06-01");
  const daysCounted = day("2027-06-01") - day("2025-12-11") + 1;
  assert.equal(result.since, "2025-12-11");
  assert.equal(result.value, daysCounted * 10);
  assert.equal(later.queries[0].since, "2026-12-09", "only the days after the record are asked for");
});

test("reading again the same day neither double counts nor writes", async () => {
  const ctx = setup({ views: everyDay("2026-01-01", "2026-12-10", 3), today: "2026-12-10" });
  const first = await ctx.read("2026-12-10");
  const stored = ctx.values.get(PAGE_VIEWS_KEY);
  let writes = 0;
  const put = ctx.env.HITS_KV.put;
  ctx.env.HITS_KV.put = async (...args) => { writes += 1; return put(...args); };
  const second = await ctx.read("2026-12-10");
  assert.equal(second.value, first.value);
  assert.equal(writes, 0);
  assert.equal(ctx.values.get(PAGE_VIEWS_KEY), stored);
});

test("CF_ANALYTICS_SINCE inside the window starts the record there", async () => {
  const ctx = setup({ views: everyDay("2026-01-01", "2026-12-10", 5), today: "2026-12-10" });
  ctx.env.CF_ANALYTICS_SINCE = "2026-12-01";
  const result = await ctx.read("2026-12-10");
  assert.equal(result.since, "2026-12-01");
  assert.equal(result.value, 10 * 5);
});

test("a failed live read serves the folded total, and fails only with nothing folded", async () => {
  const ctx = setup({ views: everyDay("2026-01-01", "2026-12-10", 2), today: "2026-12-10" });
  await ctx.read("2026-12-10");
  const folded = ctx.stored().total;
  ctx.fail();
  assert.deepEqual(await ctx.read("2026-12-11"), { value: folded, since: ctx.stored().since });
  ctx.values.clear();
  await assert.rejects(ctx.read("2026-12-11"), /cloudflare graphql 503/);
});

test("missing analytics configuration is an error, not a zero", async () => {
  const ctx = setup({ views: new Map(), today: "2026-12-10" });
  delete ctx.env.CF_API_TOKEN;
  await assert.rejects(ctx.read("2026-12-10"), /not configured/);
});

test("every visit counts at once, even before Cloudflare has seen it", async () => {
  const ctx = setup({ views: everyDay("2026-01-01", "2026-12-10", 4), today: "2026-12-10" });
  const measured = (await ctx.read("2026-12-10")).value;
  assert.equal((await ctx.visit("2026-12-10")).value, measured);
  assert.equal((await ctx.visit("2026-12-10")).value, measured + 1);
  assert.equal((await ctx.visit("2026-12-10")).value, measured + 2);
  assert.deepEqual(await readShownPageViews(ctx.env), { value: measured + 2, since: "2025-12-11" });
});

test("once Cloudflare catches up its total is shown, so no visit counts twice", async () => {
  const views = everyDay("2026-01-01", "2026-12-10", 4);
  const ctx = setup({ views, today: "2026-12-10" });
  const measured = (await ctx.read("2026-12-10")).value;
  for (let i = 0; i < 3; i += 1) await ctx.visit("2026-12-10");
  // Cloudflare now reports those three visits and two more from elsewhere.
  views.set(day("2026-12-10"), 4 + 5);
  assert.equal((await ctx.visit("2026-12-10")).value, measured + 5);
  // Cloudflare is behind again on this visit only.
  assert.equal((await ctx.visit("2026-12-10")).value, measured + 6);
});

test("a visit still counts while Cloudflare is down", async () => {
  const ctx = setup({ views: everyDay("2026-01-01", "2026-12-10", 4), today: "2026-12-10" });
  const first = await ctx.visit("2026-12-10");
  ctx.fail();
  assert.deepEqual(await ctx.visit("2026-12-10"), { value: first.value + 1, since: first.since });
  ctx.values.delete(SHOWN_KEY);
  ctx.values.delete(PAGE_VIEWS_KEY);
  await assert.rejects(ctx.visit("2026-12-10"), /cloudflare graphql 503/);
});

test("a refused write still returns the visit's number", async () => {
  const ctx = setup({ views: everyDay("2026-01-01", "2026-12-10", 4), today: "2026-12-10" });
  const first = await ctx.visit("2026-12-10");
  ctx.env.HITS_KV.put = async () => { throw new Error("429 too many writes"); };
  assert.equal((await ctx.visit("2026-12-10")).value, first.value + 1);
});
