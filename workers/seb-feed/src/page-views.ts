// All-time page views for the site's hit counter.
//
// Cloudflare's zone analytics keep about a year of daily totals, so asking
// them directly can only ever answer "last 52 weeks". To keep an all-time
// count, every finished UTC day is folded into one HITS_KV record the first
// time a request finds it finished. A folded day stays counted after Cloudflare
// drops it. The days that may still be filling in are read live on top.
//
// The record is { since, through, total }: `total` is the page views of every
// day from `since` through `through`. Two requests that fold the same days
// write the same record, so concurrent writes agree. At most one write a day.
//
// Cloudflare's totals trail real traffic by a few minutes, so a visit would not
// show up in the count it is given. Each visit therefore moves the count up by
// at least one from the last number shown, kept in a second record. Once
// Cloudflare's total passes that number, Cloudflare's total is shown again, so
// a visit is never counted twice for long.

export const PAGE_VIEWS_KEY = "hits:all-time-v1";
export const SHOWN_KEY = "hits:shown-v1";

// Days at least this old are treated as final in Cloudflare's daily totals.
const SETTLE_DAYS = 2;
// The oldest day Cloudflare's daily groups still answer for.
const RETENTION_DAYS = 364;
// Days per GraphQL query; one query returns at most one group per day.
const QUERY_SPAN_DAYS = 364;

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

const QUERY =
  "query($zoneTag: string, $since: Date, $until: Date){ viewer { zones(filter: { zoneTag: $zoneTag }) { httpRequests1dGroups(filter: { date_geq: $since, date_leq: $until }, limit: 400) { dimensions { date } sum { pageViews } } } } }";

type KV = {
  get: (key: string) => Promise<string | null>;
  put: (key: string, value: string) => Promise<unknown>;
};

export type PageViewsEnv = {
  HITS_KV?: KV;
  CF_ZONE_ID?: string;
  CF_API_TOKEN?: string;
  CF_ANALYTICS_SINCE?: string;
};

export type PageViewsRecord = { since: string; through: string; total: number };

export type PageViews = { value: number; since: string };

const dayNumber = (day: string) => Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
const dayString = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);
const isDay = (value: unknown): value is string =>
  typeof value === "string" && DAY_PATTERN.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`));
const count = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
};

export function parseRecord(raw: string | null): PageViewsRecord | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!isDay(parsed?.since) || !isDay(parsed?.through)) return null;
    if (!Number.isSafeInteger(parsed?.total) || parsed.total < 0) return null;
    if (dayNumber(parsed.through) < dayNumber(parsed.since)) return null;
    return { since: parsed.since, through: parsed.through, total: parsed.total };
  } catch {
    return null;
  }
}

async function fetchDailyPageViews(
  env: PageViewsEnv,
  fromDay: number,
  toDay: number,
  fetchImpl: typeof fetch
): Promise<Map<number, number>> {
  const zoneTag = String(env.CF_ZONE_ID || "").trim();
  const token = String(env.CF_API_TOKEN || "").trim();
  if (!zoneTag || !token) throw new Error("page view analytics are not configured");

  const days = new Map<number, number>();
  for (let start = fromDay; start <= toDay; start += QUERY_SPAN_DAYS) {
    const end = Math.min(toDay, start + QUERY_SPAN_DAYS - 1);
    const response = await fetchImpl("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        query: QUERY,
        variables: { zoneTag, since: dayString(start), until: dayString(end) },
      }),
    });
    if (!response.ok) throw new Error(`cloudflare graphql ${response.status}`);

    const payload: any = await response.json();
    if (Array.isArray(payload?.errors) && payload.errors.length > 0) {
      throw new Error(String(payload.errors[0]?.message || "cloudflare graphql error"));
    }
    const zones = payload?.data?.viewer?.zones;
    if (!Array.isArray(zones) || zones.length === 0) throw new Error("cloudflare zone not found");

    for (const group of zones[0]?.httpRequests1dGroups ?? []) {
      const day = group?.dimensions?.date;
      if (!isDay(day)) continue;
      const n = dayNumber(day);
      if (n < start || n > end) continue;
      days.set(n, (days.get(n) ?? 0) + count(group?.sum?.pageViews));
    }
  }
  return days;
}

export async function readAllTimePageViews(
  env: PageViewsEnv,
  { now = new Date(), fetchImpl = fetch }: { now?: Date; fetchImpl?: typeof fetch } = {}
): Promise<PageViews> {
  const kv = env.HITS_KV;
  if (!kv) throw new Error("hits kv missing");

  const today = Math.floor(now.getTime() / DAY_MS);
  const settledThrough = today - SETTLE_DAYS;
  const oldestAvailable = today - RETENTION_DAYS;
  const record = parseRecord(await kv.get(PAGE_VIEWS_KEY));

  let firstDay: number;
  if (record) {
    // Days lost to a gap longer than Cloudflare's retention cannot be recovered.
    firstDay = Math.max(dayNumber(record.through) + 1, oldestAvailable);
  } else {
    const configured = String(env.CF_ANALYTICS_SINCE || "").trim();
    firstDay = isDay(configured) ? Math.max(dayNumber(configured), oldestAvailable) : oldestAvailable;
  }

  let days: Map<number, number>;
  try {
    days = await fetchDailyPageViews(env, Math.min(firstDay, today), today, fetchImpl);
  } catch (error) {
    // The folded total is still true when the live read fails, if a few days short.
    if (record) return { value: record.total, since: record.since };
    throw error;
  }

  let settled = 0;
  let open = 0;
  for (const [day, views] of days) {
    if (day < firstDay) continue;
    if (day <= settledThrough) settled += views;
    else open += views;
  }

  const since = record?.since ?? dayString(firstDay);
  let total = record?.total ?? 0;
  if (firstDay <= settledThrough) {
    total += settled;
    await kv.put(PAGE_VIEWS_KEY, JSON.stringify({ since, through: dayString(settledThrough), total }));
  }
  return { value: total + open, since };
}

function parseShown(raw: string | null): PageViews | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!isDay(parsed?.since)) return null;
    if (!Number.isSafeInteger(parsed?.value) || parsed.value < 0) return null;
    return { value: parsed.value, since: parsed.since };
  } catch {
    return null;
  }
}

// Counts one visit and returns the number to show for it.
export async function countPageView(
  env: PageViewsEnv,
  options: { now?: Date; fetchImpl?: typeof fetch } = {}
): Promise<PageViews> {
  const kv = env.HITS_KV;
  if (!kv) throw new Error("hits kv missing");

  const shown = parseShown(await kv.get(SHOWN_KEY));
  let measured: PageViews | null = null;
  try {
    measured = await readAllTimePageViews(env, options);
  } catch (error) {
    if (!shown) throw error;
  }

  const next: PageViews = {
    value: Math.max(measured?.value ?? 0, (shown?.value ?? 0) + 1),
    since: measured?.since ?? (shown as PageViews).since,
  };
  try {
    await kv.put(SHOWN_KEY, JSON.stringify(next));
  } catch {
    // KV takes one write a second per key. A lost write costs this visit's
    // step; the next visit or Cloudflare's own total makes it up.
  }
  return next;
}

// The last number shown, without counting a visit.
export async function readShownPageViews(env: PageViewsEnv): Promise<PageViews | null> {
  const kv = env.HITS_KV;
  if (!kv) return null;
  return parseShown(await kv.get(SHOWN_KEY));
}
