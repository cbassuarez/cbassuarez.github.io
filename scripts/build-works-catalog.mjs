import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeWork } from '../public/works-console/lib/work-normalize.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const input = JSON.parse(fs.readFileSync(path.join(root, '.prae/works.json'), 'utf8'));
const data = {
  works: input.works.map((work) => ({ ...normalizeWork(work), audioId: `wc-a${work.id}` })),
  pageFollowMaps: {},
  config: { theme: 'light', site: { fullName: 'Seb Suarez', listLabel: 'Works', subtitle: '', updated: { mode: 'manual', value: 'December 2, 2026' }, links: [ { label: 'Home', href: '/', external: false }, { label: 'Works', href: '/works', external: false }, { label: 'Contact', href: '/contact', external: false } ] } },
  source: 'user', seeded: false, count: input.works.length, schemaVersion: '0.2.8', warnings: [],
};
const serialized = JSON.stringify(data).replace(/</g, '\\u003c');
const htmlPath = path.join(root, 'public/works-console/index.html');
let html = fs.readFileSync(htmlPath, 'utf8');
html = html.replace(/<script id="prae-data"[^>]*>[\s\S]*?<\/script>/, `<script id="prae-data" data-source="user" data-count="${data.count}">window.__PRAE_DATA__ = ${serialized};</script>`);
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
for (const [attribute, value] of Object.entries({
  'data-site-title': data.config.site.fullName,
  'data-list-label': data.config.site.listLabel,
  'data-site-subtitle': data.config.site.subtitle,
  'data-copyright-name': data.config.site.copyrightName || data.config.site.fullName,
  'data-updated': `Updated ${data.config.site.updated.value}`,
})) {
  html = html.replace(new RegExp(`(<span\\b[^>]*\\b${attribute}(?:[\\s=][^>]*)?>)[\\s\\S]*?(</span>)`), (_match, open, close) => `${open}${escapeHtml(value)}${close}`);
}
fs.writeFileSync(htmlPath, html);
const scriptPath = path.join(root, 'public/works-console/script.js');
let script = fs.readFileSync(scriptPath, 'utf8');
const start = script.indexOf('  var fallback = ');
const end = script.indexOf("  var hasWindow = ", start);
if (start < 0 || end < 0) throw new Error('Missing works fallback markers');
script = script.slice(0, start) + `  var fallback = ${serialized};\n` + script.slice(end);
fs.writeFileSync(scriptPath, script);
console.log(`Synced ${data.count} works from .prae/works.json`);
