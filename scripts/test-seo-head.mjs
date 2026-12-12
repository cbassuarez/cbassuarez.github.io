import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { replaceSeoHead } from '../src/seo.js';
import { getSeoPage } from '../src/seo-pages.js';

test('head generation preserves owner verification and executable lab/template code', () => {
  const script = '<script>const example = \'<meta name="robots" content="example"><link rel="canonical" href="example">\';</script>';
  const style = '<style>p::before { content: "<title>example</title>"; }</style>';
  const body = '<body><canvas id="stage"></canvas><button>existing control</button><script src="./round.mjs" type="module"></script></body>';
  const input = '<html><head><meta name="google-site-verification" content="owner-issued-token"><meta name="google-adsense-account" content="existing-account"><title>Old</title><meta name="description" content="old"><link rel="canonical" href="https://wrong.invalid/">' + script + style + '</head>' + body + '</html>';
  const output = replaceSeoHead(input, getSeoPage('/about/'));
  assert.ok(output.includes('content="owner-issued-token"'));
  assert.ok(output.includes('content="existing-account"'));
  assert.ok(output.includes(script)); assert.ok(output.includes(style)); assert.ok(output.includes(body));
  assert.ok(!output.includes('https://wrong.invalid/'));
  assert.ok(output.includes('href="https://cbassuarez.com/about/"'));
});

test('route replacement clears stale identity and private/error canonicals', () => {
  const template = '<html><head><title>before</title></head><body>same content</body></html>';
  const home = replaceSeoHead(template, getSeoPage('/'));
  const about = replaceSeoHead(home, getSeoPage('/about/'));
  assert.equal((about.match(/id="site-structured-data"/g) || []).length, 1);
  assert.equal((about.match(/rel="canonical"/g) || []).length, 1);
  assert.ok(about.includes('ProfilePage'));
  const missing = replaceSeoHead(about, getSeoPage('/unknown-route/'));
  assert.ok(missing.includes('noindex,follow'));
  assert.ok(!missing.includes('rel="canonical"'));
  assert.ok(!missing.includes('site-structured-data'));
  assert.ok(!missing.includes('og:url'));
});

test('metadata is escaped and an actual static lab keeps its complete body', async () => {
  const original = await readFile(new URL('../public/labs/word-drift/index.html', import.meta.url), 'utf8');
  const page = { ...getSeoPage('/labs/word-drift/'), title: 'A <title> & "quoted" name', description: 'A <script> & description' };
  const result = replaceSeoHead(original, page);
  assert.equal(result.slice(result.indexOf('<body')), original.slice(original.indexOf('<body')));
  assert.ok(result.includes('A &lt;title&gt; &amp; &quot;quoted&quot; name'));
  assert.ok(result.includes('A &lt;script&gt; &amp; description'));
  assert.ok(result.includes('content="1200"')); assert.ok(result.includes('content="630"'));
  const payload = result.match(/id="site-structured-data"[^>]*>([\s\S]*?)<\/script>/)[1];
  assert.ok(!payload.includes('<script>')); assert.equal(JSON.parse(payload)['@context'], 'https://schema.org');
});
