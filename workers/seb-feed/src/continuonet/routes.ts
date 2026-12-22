import { Resvg, initWasm } from "@resvg/resvg-wasm";
// @ts-ignore a compiled module, which the bundler hands over as it is
import resvg from "@resvg/resvg-wasm/index_bg.wasm";
import { LONGEST, isName, linkPage, missingPage, nameTake, readTake } from "./links.js";
import { drawTake } from "./picture.js";

type Deps = {
  store?: KVNamespace;
  ctx: ExecutionContext;
  headers: Record<string, string>;
  allowed: () => Promise<boolean>;
  tooMany: () => Response;
  trusted: boolean;
};

const SITE = "https://cbassuarez.com";
const keyOf = (name: string) => `continuonet:${name}`;
const text = { "content-type": "text/html; charset=utf-8", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };
let ready: Promise<void> | null = null;

const refuse = (status: number, error: string, headers: Record<string, string>) =>
  new Response(JSON.stringify({ error }), { status, headers });

async function paint(svg: string): Promise<Uint8Array> {
  ready ??= initWasm(resvg);
  await ready;
  const drawing = new Resvg(svg, { font: { loadSystemFonts: false } });
  const image = drawing.render();
  const png = image.asPng();
  image.free();
  drawing.free();
  return png;
}

// POST /api/continuonet stores a take and answers with its short link.
// GET /continuonet/<name> is that link, and /continuonet/<name>.png its picture.
export async function handleContinuoNet(request: Request, url: URL, deps: Deps): Promise<Response | null> {
  if (url.pathname === "/api/continuonet") {
    if (request.method !== "POST") return refuse(405, "method_not_allowed", { ...deps.headers, allow: "POST, OPTIONS" });
    if (!deps.trusted) return refuse(403, "origin_not_allowed", deps.headers);
    if (!(await deps.allowed())) return deps.tooMany();
    if (!deps.store) return refuse(503, "storage_unavailable", deps.headers);
    if (Number(request.headers.get("content-length") || 0) > LONGEST) return refuse(413, "too_long", deps.headers);
    const found = readTake(await request.text());
    if (!found) return refuse(400, "not_a_take", deps.headers);
    const name = await nameTake(found.query);
    // Not looked up first: a store that has just answered "nothing here" goes on saying so for a minute.
    try {
      await deps.store.put(keyOf(name), found.query);
    } catch {
      return refuse(503, "storage_unavailable", deps.headers);
    }
    return new Response(JSON.stringify({ url: `${SITE}/continuonet/${name}` }), { status: 200, headers: deps.headers });
  }

  const match = url.pathname.match(/^\/continuonet\/([^/]+?)(\.png)?\/?$/);
  if (!match) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  const [, name, picture] = match;
  const missing = () => new Response(missingPage, { status: 404, headers: { ...text, "cache-control": "no-store" } });
  if (!isName(name) || !deps.store) return missing();

  const cache = typeof caches === "undefined" ? null : (caches as unknown as { default: Cache }).default;
  const cacheKey = new Request(`${url.origin}/continuonet/${name}.png?v=1`);
  if (picture) {
    const kept = await cache?.match(cacheKey);
    if (kept) return kept;
  }
  const stored = await deps.store.get(keyOf(name));
  const found = stored && readTake(stored);
  if (!found) return missing();
  if (!picture) {
    return new Response(linkPage({ name, piece: found.piece, query: found.query }), {
      status: 200,
      headers: { ...text, "cache-control": "public, max-age=300" },
    });
  }
  const answer = new Response(await paint(drawTake(found.piece, found.take)), {
    status: 200,
    headers: { "content-type": "image/png", "cache-control": "public, max-age=604800" },
  });
  if (cache) deps.ctx.waitUntil(cache.put(cacheKey, answer.clone()));
  return answer;
}
