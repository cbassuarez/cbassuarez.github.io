import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(resolve(root, 'public/labs/repl/sample-bank.json'), 'utf8'));
const routerSource = readFileSync(resolve(root, 'public/labs/repl/audio-base.js'), 'utf8');

test('every shipped sample URL resolves to an actual nonempty public audio file', () => {
  assert.equal(manifest.samples.length, 300);
  assert.equal(new Set(manifest.samples.map(sample => sample.name)).size, 300);
  for (const sample of manifest.samples) {
    assert.match(sample.url, /^\/audio\/(main_b3|the_tub|amplifications|soundnoisemusic|lux_nova)\/[^/]+\.(mp3|wav)$/i);
    const file = statSync(resolve(root, 'public', sample.url.slice(1)));
    assert.ok(file.isFile() && file.size > 44, sample.name);
  }
  const names = new Set(manifest.samples.map(sample => sample.name));
  assert.equal(manifest.groups.length, 5);
  for (const group of manifest.groups) {
    assert.ok(group.samples.length > 0);
    for (const name of group.samples) assert.ok(names.has(name), name);
  }
});

test('production and local routing keep all shipped one-shots independent of R2', () => {
  for (const hostname of ['127.0.0.1', 'cbassuarez.com', 'cbassuarez.github.io']) {
    const context = { window: {}, location: { hostname }, document: { readyState: 'loading', addEventListener() {} } };
    vm.runInNewContext(routerSource, context);
    assert.equal(context.window.replAudioUrl('samples-manifest'), './sample-bank.json');
    for (const sample of manifest.samples) assert.equal(context.window.replAudioUrl('public-audio', sample.url), sample.url);
    if (hostname !== '127.0.0.1') {
      assert.match(context.window.replAudioUrl('instrument-manifest', 'iowa-piano'), /^https:\/\/.+\/repl\/instruments\/iowa-piano\/manifest.full.json$/);
    }
  }
});

test('the real sample voice loads all shipped names and wildcard groups', async () => {
  const fetched = [];
  const context = { window: {}, fetch: async url => { fetched.push(url); return { ok: true, json: async () => manifest }; } };
  vm.runInNewContext(readFileSync(resolve(root, 'public/labs/repl/voices/sample.js'), 'utf8'), context);
  const voice = context.window.SampleVoice;
  await voice.loadManifest('./sample-bank.json');
  assert.deepEqual(fetched, ['./sample-bank.json']);
  assert.equal(voice.list().length, 300);
  assert.ok(voice.has('snm-001'));
  assert.ok(voice.has('tub-xither-forge'));
  assert.equal(voice.expandPrefix('snm-').length, 64);
  assert.equal(voice.groups().length, 5);
});
