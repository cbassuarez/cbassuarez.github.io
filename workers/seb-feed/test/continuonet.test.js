import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { PRESETS } from "../../../public/labs/continuonet/presets.js";
import { address, open } from "../../../public/labs/continuonet/address.js";
import { body, heard, inWriting, last, pack, unpack } from "../../../public/labs/continuonet/take.js";
import { isName, linkPage, nameTake, readTake, titleOf } from "../src/continuonet/links.js";
import { drawTake } from "../src/continuonet/picture.js";

const TEXT = "A2*3 | C3*1.5 B2:6*1.5 | F3*3 | D3*1.5 F3:6*1.5 | E3:54-5#3*3";
const piece = (more = {}) => open(new URLSearchParams({ k: "Am", m: "3/4", n: "2", b: TEXT, f: "A2:53*3", i: "organ", ...more }));
// A made-up playing: a triad over every bass note, half a second for each quarter.
function playing(p, rounds, closing = true) {
  const count = body(p), notes = [], bass = [], starts = [];
  let t = 0;
  const strike = (note, i) => { bass.push([t, i, starts.length]); for (const m of [45, 60, 64, 69]) notes.push([m, t + (m > 45 ? 0.013 : 0), t + note.dur / 2 - 0.02, 0]); t += note.dur / 2; };
  for (let r = 0; r < rounds; r += 1) { starts.push(t); p.notes.slice(0, count).forEach(strike); }
  if (closing) strike(p.notes[count] ?? p.notes[0], count);
  return { notes, bass, rounds: starts, length: t, now: t };
}
const queryOf = (p, take) => { const params = address(p); params.set("p", pack(take)); return params.toString(); };

test("a take comes back from its address, to within 5 ms", () => {
  const p = piece(), take = last(heard(playing(p, 3)), 2), back = unpack(pack(take), p);
  assert.equal(back.rounds, 2);
  assert.equal(back.notes.length, take.notes.length);
  assert.equal(back.bass.length, 2 * body(p) + 1);
  back.notes.forEach((note, i) => { assert.equal(note[0], take.notes[i][0]); for (const k of [1, 2]) assert.ok(Math.abs(note[k] - take.notes[i][k]) <= 0.005); });
});
test("a stopped playing keeps only its complete rounds", () => {
  const p = piece(), all = playing(p, 3);
  assert.equal(heard({ ...all, now: all.rounds[1] - 0.1 }, true), null);
  const kept = heard({ ...all, now: all.rounds[2] + 1 }, true), take = last(kept, 8);
  assert.equal(take.rounds, 2);
  assert.ok(Math.abs(take.length - all.rounds[2]) < 1e-9);
  assert.ok(unpack(pack(take), p));
});
test("every ready-made bass can be shared and drawn", () => {
  for (const preset of Object.values(PRESETS).flat()) for (const h of ["1", "0"]) {
    const p = open(new URLSearchParams({ k: preset.k, m: preset.m, n: "2", b: preset.b, ...(preset.f ? { f: preset.f } : {}), h }));
    const found = readTake(queryOf(p, last(heard(playing(p, 1)), 1)));
    assert.ok(found, preset.name);
    const svg = drawTake(found.piece, found.take);
    assert.doesNotMatch(svg, /NaN|undefined|currentColor|var\(|\sdata-/, preset.name);
    assert.equal(inWriting(found.take, found.piece).filter(Boolean).length, found.take.bass.length);
  }
});
test("nothing but a readable piece and its take is stored", async () => {
  const p = piece(), good = queryOf(p, last(heard(playing(p, 2)), 2)), clean = readTake(good);
  assert.equal(readTake(clean.query).query, clean.query);
  const junk = new URLSearchParams(good); junk.set("note", "hello"); junk.set("g", "<script>");
  assert.equal(readTake(junk.toString()).query, clean.query);
  const words = new URLSearchParams(good); words.set("b", TEXT.replace(":6", ":hello"));
  const spoken = readTake(words.toString());
  assert.ok(!spoken || !/hello/.test(spoken.query));
  for (const p2 of ["", "AQ", "!!!", "AAAA", new URLSearchParams(good).get("p").slice(0, 40)]) { const bad = new URLSearchParams(good); bad.set("p", p2); assert.equal(readTake(bad.toString()), null); }
  assert.equal(readTake(""), null);
  assert.equal(readTake("p=" + "A".repeat(30000)), null);
  const name = await nameTake(clean.query);
  assert.ok(isName(name));
  assert.equal(name, await nameTake(clean.query));
  assert.ok(!isName("../secret") && !isName(name + "x"));
});
test("a link says what it holds, before anything runs", () => {
  assert.equal(titleOf({ key: "Am", instrument: "organ" }), "Figured bass in A minor, on organ");
  assert.equal(titleOf({ key: "F#m", instrument: "harpsichord" }), "Figured bass in F sharp minor, on harpsichord");
  assert.equal(titleOf({ key: "Bb", instrument: "organ" }), "Figured bass in B flat major, on organ");
  const p = piece(), { query } = readTake(queryOf(p, last(heard(playing(p, 2)), 2))), html = linkPage({ name: "k7m2qdxa", piece: p, query });
  assert.match(html, /og:image" content="https:\/\/cbassuarez\.com\/continuonet\/k7m2qdxa\.png"/);
  assert.match(html, /og:title" content="Figured bass in A minor, on organ"/);
  assert.equal((html.match(/<script>/g) ?? []).length, 1);
});

const compiled = await build({
  entryPoints: [new URL("../src/continuonet/routes.ts", import.meta.url).pathname],
  bundle: true, write: false, format: "esm", platform: "neutral", mainFields: ["module", "main"], target: "node22", logLevel: "silent", loader: { ".wasm": "binary" },
});
const { handleContinuoNet } = await import("data:text/javascript;base64," + Buffer.from(compiled.outputFiles[0].text).toString("base64"));
function worker(more = {}) {
  const kept = new Map(), deps = {
    store: { get: async (k) => kept.get(k) ?? null, put: async (k, v) => { kept.set(k, v); } }, ctx: { waitUntil() {} }, headers: { "content-type": "application/json" },
    trusted: true, allowed: async () => true, tooMany: () => new Response(null, { status: 429 }), ...more,
  };
  return { kept, ask: (path, init) => { const request = new Request("https://cbassuarez.com" + path, init); return handleContinuoNet(request, new URL(request.url), deps); } };
}
test("a stored take has a link, a page and a picture", async () => {
  const p = piece(), body = queryOf(p, last(heard(playing(p, 2)), 2)), { kept, ask } = worker();
  const { url } = await (await ask("/api/continuonet", { method: "POST", body })).json(), path = new URL(url).pathname;
  await ask("/api/continuonet", { method: "POST", body });
  assert.equal(kept.size, 1, "the same take is kept once");
  assert.match(await (await ask(path)).text(), /location\.replace\("https:\/\/cbassuarez\.com\/labs\/continuonet\/#k=Am/);
  const picture = await ask(path + ".png"), png = Buffer.from(await picture.arrayBuffer());
  assert.equal(picture.headers.get("content-type"), "image/png");
  assert.deepEqual([png.toString("latin1", 1, 4), png.readUInt32BE(16), png.readUInt32BE(20)], ["PNG", 1200, 630]);
});
test("the routes turn away what is not theirs", async () => {
  const { kept, ask } = worker(), status = async (...all) => (await ask(...all))?.status ?? null;
  assert.equal(await status("/api/continuonet", { method: "POST", body: "b=hello" }), 400);
  assert.equal(await status("/api/continuonet"), 405);
  assert.equal(await status("/continuonet/abcdefgh"), 404);
  assert.equal(await status("/continuonet/abcdefgh.png"), 404);
  assert.equal(await status("/continuonet/%2e%2e"), null);
  assert.equal(await status("/api/feed"), null);
  assert.equal((await worker({ trusted: false }).ask("/api/continuonet", { method: "POST", body: "x" })).status, 403);
  assert.equal((await worker({ allowed: async () => false }).ask("/api/continuonet", { method: "POST", body: "x" })).status, 429);
  assert.equal(kept.size, 0);
});
