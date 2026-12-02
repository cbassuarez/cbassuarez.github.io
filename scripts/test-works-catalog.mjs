import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { embeddedMedia, hasPlayableMedia } from '../public/works-console/lib/work-media.js';
const data = JSON.parse(fs.readFileSync(new URL('../.prae/works.json', import.meta.url)));
const html = fs.readFileSync(new URL('../public/works-console/index.html', import.meta.url), 'utf8');

test('the one catalog keeps all 47 original works plus the consolidated performance', () => {
  assert.equal(data.works.length, 48);
  assert.deepEqual(data.works.map(w => w.id).sort((a,b) => a-b), Array.from({length:48}, (_,i) => i+1));
  assert.equal(new Set(data.works.map(w => w.slug)).size, 48);
  const inline = JSON.parse(html.match(/window\.__PRAE_DATA__ = (.*?);<\/script>/s)[1]);
  assert.equal(inline.count, 48);
  const context = {};
  vm.runInNewContext(fs.readFileSync(new URL('../public/works-console/script.js', import.meta.url), 'utf8').replace('if (!hasWindow) return;', 'globalThis.generatedFallback = fallback; if (!hasWindow) return;'), context);
  assert.deepEqual(JSON.parse(JSON.stringify(context.generatedFallback)), inline);
  for (const work of inline.works) {
    assert.equal(work.slug, data.works.find(w => w.id === work.id).slug);
    assert.deepEqual(work.credits, data.works.find(w => w.id === work.id).credits);
  }
});

test('every local work recording, score and poster exists with the correct file format', () => {
  for (const work of data.works) {
    const urls = [work.audio, work.pdf, ...work.links.map(l => l.href), ...(work.images || []).map(i => i.src)].filter(u => u?.startsWith('/'));
    for (const url of urls) {
      const bytes = fs.readFileSync(new URL('../public' + url, import.meta.url));
      assert.ok(bytes.length > 0, url);
      if (url.endsWith('.pdf')) assert.equal(bytes.subarray(0,5).toString(), '%PDF-', url);
      if (url.endsWith('.jpg')) assert.equal(bytes.subarray(0,2).toString('hex'), 'ffd8', url);
    }
  }
});

test('third-party players accept HTTPS and exact publisher hosts only', () => {
  for (const work of data.works.filter(w => w.media)) assert.ok(embeddedMedia(work), work.slug);
  for (const embedUrl of ['javascript:alert(1)', 'https://www.youtube-nocookie.com.evil.test/embed/123', 'http://bandcamp.com/EmbeddedPlayer/album=1']) {
    assert.equal(embeddedMedia({media:{kind:'youtube',embedUrl}}), null);
  }
  assert.equal(hasPlayableMedia({}), false);
  assert.equal(hasPlayableMedia({audio:'/recording.mp3'}), true);
});

test('legacy pages redirect to the canonical work page and retain real media labels', () => {
  for (const alias of ['work-list','works-list']) {
    const page = fs.readFileSync(new URL(`../public/labs/${alias}/index.html`, import.meta.url), 'utf8');
    const code = page.match(/<script>([\s\S]*?)<\/script>/)[1];
    for (const [hash, expected] of [['', '/works'], ['#work=1&tab=score','/works#work-29'], ['#work=2&tab=playback','/works#work-48'], ['#work=3','/works#work-9'], ['#work-23','/works#work-23']]) {
      let target;
      vm.runInNewContext(code, { URLSearchParams, location: { hash, replace: value => { target = value; } } });
      assert.equal(target, expected);
    }
  }
  assert.match(html, /location\.replace\('\/works' \+ location\.hash\)/);
  const meditation = data.works.find(w => w.slug === 'meditation');
  assert.equal(meditation.audioLabel, 'Computer realization');
  const demos = data.works.find(w => w.slug === '25hundred');
  assert.match(demos.mediaNote, /demo/);
  assert.match(demos.links[0].label, /demo collection/);
  assert.equal(data.works.find(w => w.slug === 'embodied-space').documentLabel, 'Topic Driven Research summaries');
});
