// Checks the finished site as a search engine first gets it: files only, with no JavaScript. Run after scripts/prerender.mjs.
//   node scripts/test-search.mjs [dist directory]
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { PAGES, SITE_URL } from '../src/pages.js';

const dist = resolve(process.argv[2] ?? join(import.meta.dirname, '..', 'dist'));
const fileOf = (path) => join(dist, path.endsWith('.html') ? path : join(path, 'index.html'));
const one = (html, pattern, what) => { const all = [...html.matchAll(pattern)]; assert.equal(all.length, 1, `${what}: ${all.length} found`); return all[0][1].trim(); };
const TITLE = /<title>([^<]*)<\/title>/g, ABOUT = /<meta[^>]*name="description"[^>]*content="([^"]*)"/g, CANONICAL = /<link[^>]*rel="canonical"[^>]*href="([^"]*)"/g;
const HIDDEN = /<meta[^>]*name="robots"[^>]*noindex/, words = (html) => html.replace(/[\s\S]*<body[^>]*>/, '').replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;

const listed = [...(await readFile(join(dist, 'sitemap.xml'), 'utf8')).matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => url);
assert.equal(new Set(listed).size, listed.length, 'the sitemap lists a page twice');
const titles = new Map();
for (const url of listed) {
  const path = url.replace(SITE_URL, ''), html = await readFile(fileOf(path), 'utf8'), title = one(html, TITLE, `${path} title`);
  assert.ok(one(html, ABOUT, `${path} description`).length >= 20, `${path}: description too short`);
  assert.equal(one(html, CANONICAL, `${path} canonical`), url, `${path}: canonical points elsewhere`);
  assert.doesNotMatch(html, HIDDEN, `${path}: listed, and hidden from search`);
  assert.ok(!titles.has(title), `${path} and ${titles.get(title)} share the title "${title}"`);
  titles.set(title, path);
}
for (const [path, page] of Object.entries(PAGES)) {
  const html = await readFile(fileOf(path), 'utf8'), url = SITE_URL + (path === '/' ? '/' : `${path}/`);
  assert.equal(HIDDEN.test(html), Boolean(page.hidden), `${path}: hidden from search, or not`);
  assert.equal(listed.includes(url), !page.hidden && !page.canonical, `${path}: in the sitemap, or not`);
  if (!page.hidden) assert.ok(words(html) > 25, `${path}: only ${words(html)} words without JavaScript`);
  for (const [, data] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(data);
}
for (const [, image] of (await readFile(fileOf('/'), 'utf8')).matchAll(/og:image" content="([^"]+)"/g)) await access(join(dist, image.replace(SITE_URL, '')));
assert.doesNotMatch(await readFile(join(dist, '404.html'), 'utf8'), /data-static/, '404.html is the plain app');
assert.match(await readFile(fileOf('/works'), 'utf8'), /Seven Sounds for Strings/);
console.log(`${listed.length} pages in the sitemap, each with its own title, description, canonical address and text`);
