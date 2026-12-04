import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.mjs';

const base = 'https://cbassuarez.com/labs/word-drift';

function fixture() {
  const received = [];
  const env = {
    GAME: { async fetch(request) {
      received.push(request);
      return Response.json({ ready: true }, { headers: {
        'Set-Cookie': 'word_drift_daily=123; Path=/labs/word-drift/; Secure; HttpOnly',
      } });
    } },
    ASSETS: { async fetch(request) { return new Response(new URL(request.url).pathname); } },
  };
  return { env, received, run: (path, options) => worker.fetch(new Request(base + path, options), env) };
}

test('the public path keeps draw links and exposes About and fonts under its mount', async () => {
  const {run, received} = fixture();
  const redirect = await run('?draw=example');
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.get('Location'), base + '/?draw=example');
  assert.equal(await (await run('/about/')).text(), '/about/index.html');
  assert.equal(await (await run('/fonts/AmaticSC-Regular.ttf')).text(), '/fonts/AmaticSC-Regular.ttf');
  const r = await run('/?challenge=manuscript-stone&draw=example');
  assert.equal(r.status, 200);
  assert.equal(received[0].url, 'http://127.0.0.1:4310/?challenge=manuscript-stone&draw=example');
});

test('a start forwards consent, the game cookie and the actual draw', async () => {
  const {run, received} = fixture();
  const body = JSON.stringify({challengeId:'manuscript-stone'});
  const r = await run('/api/round', {method: 'POST', body, headers: {
    Origin: 'https://cbassuarez.com', 'Content-Type': 'application/json', Cookie: 'other=123; word_drift_daily=' + 'a'.repeat(32)
  } });
  assert.equal(await received[0].text(), body);
  assert.equal(received[0].headers.get('Cookie'), 'word_drift_daily=' + 'a'.repeat(32));
  assert.match(r.headers.get('Set-Cookie'), /Path=\/labs\/word-drift\//);
  assert.equal(r.headers.get('Cache-Control'), 'no-store');
});

test('out-of-scope requests stay outside the model service', async () => {
  const {run, received} = fixture();
  assert.equal((await run('/api/unknown')).status, 404);
  assert.equal((await run('/api/round', {method:'POST', headers:{Origin:'https://unrelated.test'}})).status, 403);
  assert.equal(received.length, 0);
});

test('home, Help and About remain reachable during a model restart', async () => {
  const {env, run} = fixture();
  env.GAME.fetch = async () => { throw new Error('service restarting'); };
  assert.equal(await (await run('/')).text(), '/index.html');
  assert.equal(await (await run('/about/')).text(), '/about/index.html');
  const status = await run('/api/status');
  assert.equal(status.status, 503);
  assert.equal(status.headers.get('Cache-Control'), 'no-store');
});
