import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blogOrigin, blogPage, BlogViews } from '../src/blog-views.ts';

const page = '/blog/continue/';
const paper = page + 'zeroth-order.html';
const url = 'https://seb-feed.cbassuarez.workers.dev/api/blog/views';

test('only published article paths can address counters', () => {
  for (const path of [page, paper, '/blog/', '/blog/continue/?a', '/unknown/', '__proto__', '']) {
    const endpoint = new URL(url);
    endpoint.searchParams.set('page', path);
    assert.equal(blogPage(endpoint), [page, paper].includes(path) ? path : null);
  }
});

test('only the site can write to the hosted counters, previews use local storage', () => {
  const originOk = (origin, endpoint = url) =>
    blogOrigin(new Request(endpoint, { method: 'POST', headers: { origin } }));
  assert.equal(originOk('https://cbassuarez.com'), true);
  assert.equal(originOk('https://www.cbassuarez.com'), true);
  for (const origin of ['null', '', 'https://other.example', 'http://localhost:5010', 'https://cbassuarez.com.example']) {
    assert.equal(originOk(origin), false);
  }
  assert.equal(originOk('http://localhost:5010', 'http://127.0.0.1:8787/api/blog/views'), true);
});

test('refreshes advance one shared integer per article, including across cold starts', async () => {
  function storage() {
    const kv = Object.assign(new Map(), { put: Map.prototype.set });
    let ready = Promise.resolve();
    return { kv, transaction: fn => (ready = ready.then(() => fn(kv))) };
  }
  const state = { storage: storage() };
  const essay = new BlogViews(state);
  const other = new BlogViews({ storage: storage() });
  const view = async (counter, method = 'POST') => {
    const res = await counter.fetch(new Request(url, {method}));
    assert.equal(res.status, 200);
    return (await res.json()).value;
  };
  assert.equal(await view(essay, 'GET'), 0);
  assert.deepEqual(await Promise.all(Array.from({length: 32}, () => view(essay))), Array.from({length: 32}, (_, i) => i + 1));
  assert.equal(await view(other), 1);
  assert.equal(await view(essay, 'GET'), 32);
  assert.equal(await view(new BlogViews(state)), 33);
  assert.equal((await essay.fetch(new Request(url, {method: 'DELETE'}))).status, 405);
  assert.deepEqual(Array.from(state.storage.kv), [['views', 33]]);
});
