// Validate the shipped HTML and crawl inventory, independently of head rendering.
// Run after npm run build. SEO_DIST_DIR may select another build directory.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { resolve, extname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const repo = fileURLToPath(new URL('../', import.meta.url));
const dist = resolve(repo, process.env.SEO_DIST_DIR || 'dist');
const origin = 'https://cbassuarez.com';
const { SEO_PAGES } = await import('../src/seo-pages.js');
const pages = SEO_PAGES;

function decode(value = '') {
  return value.replace(/&(?:#(x[\da-f]+|\d+)|amp|quot|apos|lt|gt|nbsp);/gi, entity => {
    const named = { '&amp;':'&', '&quot;':'"', '&apos;':"'", '&lt;':'<', '&gt;':'>', '&nbsp;':' ' };
    if (named[entity.toLowerCase()] !== undefined) return named[entity.toLowerCase()];
    const n = entity.slice(2,-1);
    return String.fromCodePoint(n[0].toLowerCase() === 'x' ? parseInt(n.slice(1),16) : parseInt(n,10));
  });
}

function attrs(tag) {
  const result = {};
  const rest = tag.replace(/^<\/?[\w:-]+/, '').replace(/\/?\s*>$/, '');
  for (const match of rest.matchAll(/([\w:.-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    const name = match[1].toLowerCase();
    assert.equal(result[name], undefined, `Duplicate HTML attribute ${name}: ${tag}`);
    result[name] = decode(match[2] ?? match[3] ?? match[4] ?? '');
  }
  return result;
}

function tags(html, name) {
  return [...html.matchAll(new RegExp('<' + name + '\\b(?:[^"\'<>]|"[^"]*"|\'[^\']*\')*>', 'gi'))].map(match => attrs(match[0]));
}

function exactly(items, label) {
  assert.equal(items.length, 1, `${label}: expected exactly one, found ${items.length}`);
  return items[0];
}

function oneMeta(html, field, value, label) {
  return exactly(tags(html, 'meta').filter(tag => tag[field]?.toLowerCase() === value.toLowerCase()), label).content;
}

function canonicalFor(page) { return page.canonical; }
function indexable(page) { return page.indexable !== false; }
function fileFor(path) {
  const pathname = new URL(path, origin).pathname;
  const file = resolve(dist, '.' + pathname, extname(pathname) ? '' : 'index.html');
  assert.ok(!relative(dist,file).startsWith('..'), 'Build path stays inside dist');
  return file;
}
function bodyOnly(html) { return html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1] || ''; }
function headOnly(html) { return html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] || ''; }
function textOnly(html) {
  return decode(html.replace(/<!--[^]*?-->/g,'').replace(/<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'').replace(/<[^>]+>/g,' ')).replace(/\s+/g,' ').trim();
}
function styles(html) { return [...html.matchAll(/<style\b[^>]*>([^]*?)<\/style>/gi)].map(match => match[1]); }
function jsonLd(html) {
  return [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(match => attrs('<script'+match[1]+'>').type?.toLowerCase() === 'application/ld+json')
    .map(match => JSON.parse(match[2]));
}
function objects(value) {
  if (!value || typeof value !== 'object') return [];
  return [value, ...Object.values(value).flatMap(objects)];
}

const documents = new Map();
for (const page of pages) documents.set(page.path, await readFile(fileFor(page.path),'utf8'));

test('crawl inventory uses unique preferred-host canonical paths and descriptions', () => {
  assert.ok(Array.isArray(pages) && pages.length > 0, 'Explicit page inventory exists');
  assert.equal(new Set(pages.map(page => page.path)).size,pages.length,'No duplicate page paths');
  const included = pages.filter(indexable);
  assert.equal(new Set(included.map(page => page.title)).size,included.length,'Indexable page titles are distinctive');
  assert.equal(new Set(included.map(page => page.description)).size,included.length,'Indexable descriptions are distinctive');
  for (const page of pages) {
    assert.ok(page.path.startsWith('/') && !page.path.includes('?') && !page.path.includes('#'),page.path+' has a clean path');
    assert.ok(page.path.endsWith('/') || extname(page.path),page.path+' matches directory canonical policy');
    for (const field of ['title','description']) assert.ok(typeof page[field] === 'string' && page[field].trim(),page.path+' has '+field);
    assert.ok(!/TODO|placeholder|loading\.\.\./i.test(page.description),page.path+' has a finished description');
  }
});

test('every shipped page has one correct title, description, canonical and indexing directive', () => {
  for (const page of pages) {
    const html=documents.get(page.path),head=headOnly(html),label=page.path;
    assert.equal(decode(exactly([...head.matchAll(/<title\b[^>]*>([^]*?)<\/title>/gi)],label+' title')[1]),page.title,label+' title');
    assert.equal(oneMeta(head,'name','description',label+' description'),page.description,label+' description');
    const canonicals=tags(head,'link').filter(tag=>tag.rel?.split(/\s+/).includes('canonical'));
    if(page.canonical)assert.equal(exactly(canonicals,label+' canonical').href,canonicalFor(page),label+' preferred canonical');
    else assert.equal(canonicals.length,0,label+' intentionally has no canonical');
    const robots=oneMeta(head,'name','robots',label+' robots');
    assert.equal(robots,page.robots,label+' indexing policy');
    if(indexable(page))assert.equal(/\bnoindex\b/i.test(robots),false,label+' can be indexed');
    assert.ok(!/VITE_BUILD_|%[A-Z_]+%/.test(html),label+' contains no unresolved build placeholders');
    assert.ok(!/src=["'][^"']*(?:localhost|127\.0\.0\.1|@vite\/client)/i.test(html),label+' ships no development scripts');
    assert.ok(!/__SEO_BUILD__|__SEO_PRERENDER__|__seoPrerenderFixture|__PRERENDER_FIXTURE__/.test(html),label+' ships no rendering fixture');
  }
});

test('social previews use page-specific text and real absolute image URLs', async () => {
  for (const page of pages.filter(indexable)) {
    const html=headOnly(documents.get(page.path)),label=page.path;
    assert.equal(oneMeta(html,'property','og:title',label+' og:title'),page.title);
    assert.equal(oneMeta(html,'property','og:description',label+' og:description'),page.description);
    assert.equal(oneMeta(html,'property','og:url',label+' og:url'),canonicalFor(page));
    assert.ok(oneMeta(html,'property','og:type',label+' og:type'));
    const image=oneMeta(html,'property','og:image',label+' og:image');
    const parsed=new URL(image);assert.equal(parsed.protocol,'https:',label+' share image is HTTPS');
    assert.equal(parsed.origin,origin,label+' share image belongs to this site');
    await access(resolve(dist,'.'+parsed.pathname));
    assert.ok(['summary','summary_large_image'].includes(oneMeta(html,'name','twitter:card',label+' twitter:card')),'Supported Twitter card type');
    assert.equal(oneMeta(html,'name','twitter:title',label+' twitter:title'),page.title);
    assert.equal(oneMeta(html,'name','twitter:description',label+' twitter:description'),page.description);
    assert.equal(oneMeta(html,'name','twitter:image',label+' twitter:image'),image);
    assert.ok(oneMeta(html,'property','og:image:alt',label+' og:image:alt'),label+' has descriptive preview alt text');
  }
});

test('structured data parses and identifies the real site, person and canonical page', () => {
  for (const page of pages.filter(indexable)) {
    const html=documents.get(page.path),label=page.path;
    const blocks=jsonLd(html);assert.ok(blocks.length,label+' has structured data');
    assert.ok(blocks.every(block=>block['@context']==='https://schema.org'),label+' uses the schema context');
    const entities=blocks.flatMap(objects);
    const ids=entities.filter(entity=>entity['@id']).map(entity=>entity['@id']);
    for (const id of ids) assert.ok(typeof id==='string'&&id.startsWith(origin+'/'),label+' has stable first-party entity IDs');
    const person=entities.find(entity=>[].concat(entity['@type']||[]).includes('Person'));
    assert.ok(person,label+' identifies its artist');
    assert.ok(/seb(?:astian)?\s+su[aá]rez/i.test(person.name),label+' names the actual artist');
    assert.equal(person['@id'],origin+'/#seb-suarez',label+' reuses one stable artist identity');
    assert.equal(person.url,origin+'/about/',label+' points to the real artist biography');
    assert.ok(entities.some(entity=>entity['@id']===origin+'/#website'&&[].concat(entity['@type']||[]).includes('WebSite')),label+' identifies the real website');
    const webPage=entities.find(entity=>entity['@id']===canonicalFor(page)+'#webpage');
    assert.ok(webPage,label+' identifies the canonical page');
    assert.equal(webPage.url,canonicalFor(page));assert.equal(webPage.name,page.title);assert.equal(webPage.description,page.description);
    assert.equal(entities.some(entity=>entity.aggregateRating||entity.review),false,label+' has no invented ratings/reviews');
  }
});

test('initial HTML includes real page content and crawlable links', () => {
  for (const page of pages.filter(page=>indexable(page)&&page.format==='spa')) {
    const html=documents.get(page.path),body=bodyOnly(html);
    assert.ok(body.trim(),page.path+' has a body');
    assert.equal(/<div\b[^>]*id=["']root["'][^>]*>\s*<\/div>/i.test(body),false,page.path+' is not an empty app shell');
    assert.ok(/<h1\b/i.test(body),page.path+' has a document heading');
    assert.ok(tags(body.replace(/<script\b[^>]*>[^]*?<\/script>/gi,''),'a').some(link=>link.href&&!link.href.startsWith('#')),page.path+' exposes real links');
    assert.ok(textOnly(body).length > page.title.length + page.description.length,page.path+' content is more than a metadata-only placeholder');
  }
});

test('prerender audit proves network confinement without publishing its fixture', async () => {
  const report=JSON.parse(await readFile(resolve(repo,process.env.SEO_BUILD_REPORT||'scripts/.cache/seo-build-report.json'),'utf8'));
  assert.equal(report.pass,true,'Prerender completed its own guarded execution');
  assert.equal(report.externalRequestsAllowed,0,'No production/API request was allowed');
  assert.ok(report.allowedOrigins.length>0,'Allowed origins are explicit');
  for(const allowed of report.allowedOrigins){const url=new URL(allowed);assert.ok(url.protocol==='http:'&&['127.0.0.1','localhost'].includes(url.hostname),'Only loopback origins are permitted');}
  assert.ok(report.routes.some(route=>route.prerender),'Report includes actual DOM rendering');
  const inventory=new Map(report.routes.map(route=>[route.path,route]));
  for(const page of pages.filter(page=>page.prerender))assert.ok(inventory.get(page.path)?.prerender,page.path+' was rendered, not replaced with generic HTML');
});

test('the works catalogue exists in initial HTML and cache versions match its interactive code', async () => {
  const catalogue=JSON.parse(await readFile(resolve(repo,'.prae/works.json'),'utf8')).works;
  const parent=documents.get('/works/'),fallback=exactly([...parent.matchAll(/<noscript\b[^>]*>([^]*?)<\/noscript>/gi)],'Works no-JavaScript fallback')[1];
  const links=tags(fallback,'a');
  assert.equal(links.length,catalogue.length,'Every work has a crawlable fallback link');
  for(const work of catalogue){
    assert.ok(links.some(link=>link.href==='/works/#work-'+work.id),work.title+' links to its real catalogue position');
    assert.ok(textOnly(fallback).includes(work.title),work.title+' has real source copy');
  }
  const html=documents.get('/works-console/');
  const rows=tags(bodyOnly(html),'div').filter(tag=>tag.class?.split(/\s+/).includes('row')&&tag['data-work-index']);
  assert.equal(rows.length,catalogue.length,'Standalone initial HTML has exactly one row per work');
  assert.equal(new Set(rows.map(row=>row['data-work-index'])).size,catalogue.length,'Catalogue snapshot contains no duplicate work IDs');
  for(const name of ['script.js','app.js']){
    const bytes=await readFile(resolve(dist,'works-console',name));
    const hash=createHash('sha256').update(bytes).digest('hex').slice(0,12);
    assert.ok(tags(html,'script').some(tag=>tag.src&&new URL(tag.src,origin+'/works-console/').pathname==='/works-console/'+name&&new URL(tag.src,origin+'/works-console/').searchParams.get('v')===hash),name+' URL busts caches for the shipped snapshot-aware code');
  }
});

test('sitemap exactly names indexable canonicals, with no duplicate/private/error URLs', async () => {
  const xml=await readFile(resolve(dist,'sitemap.xml'),'utf8');
  assert.match(xml,/<urlset\b[^>]*xmlns=["']http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9["']/);
  const urls=[...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match=>decode(match[1]));
  assert.equal(new Set(urls).size,urls.length,'No duplicate sitemap entries');
  assert.deepEqual([...urls].sort(),pages.filter(indexable).map(canonicalFor).sort());
  assert.ok(!urls.some(url=>/\/404(?:\.html)?|\/contact\/sent\/|\/admin(?:\/|$)/.test(url)),'Private/confirmation/error routes are omitted');
  for(const url of urls)await access(fileFor(new URL(url).pathname));
  const robots=await readFile(resolve(dist,'robots.txt'),'utf8');
  assert.match(robots,/Sitemap:\s*https:\/\/cbassuarez\.com\/sitemap\.xml/i);
  assert.match(robots,/User-agent:\s*\*[\s\S]*?Allow:\s*\//i);
});

test('404 stays nonindexable and cannot claim a real page canonical', async () => {
  const html=headOnly(await readFile(resolve(dist,'404.html'),'utf8'));
  assert.match(oneMeta(html,'name','robots','404 robots'),/\bnoindex\b/);
  assert.equal(tags(html,'link').filter(tag=>tag.rel?.split(/\s+/).includes('canonical')).length,0);
  assert.equal(tags(html,'meta').filter(tag=>tag.property==='og:url').length,0);
  const workflow=await readFile(resolve(repo,'.github/workflows/ci-deploy-pages.yml'),'utf8');
  assert.equal(/cp\s+dist\/index\.html\s+dist\/404\.html/.test(workflow),false,'CI does not overwrite the SEO-aware 404 with homepage HTML');
});

test('SEO build preserves String audio assets and established lab styles', async () => {
  const lab='labs/string/';
  for(const name of ['script.js','bow-engine.js','bow-controller.js','audio-focus.js']) {
    assert.deepEqual(await readFile(resolve(dist,lab+name)),await readFile(resolve(repo,'public',lab+name)),name+' is copied without DSP or control changes');
  }
  const source=await readFile(resolve(repo,'public',lab+'index.html'),'utf8');
  const shipped=await readFile(resolve(dist,lab+'index.html'),'utf8');
  assert.deepEqual(styles(shipped),styles(source),'String style rules are preserved');
});
