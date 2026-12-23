// Gives every page of the app its own HTML file with its text and head already in it, so that search engines, link
// previews and readers without JavaScript get the page and not an empty shell. Runs after `vite build`.
//   node scripts/prerender.mjs [dist directory]
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { PAGES, SITE_URL } from '../src/pages.js';

const root = resolve(import.meta.dirname, '..'), dist = resolve(process.argv[2] ?? join(root, 'dist'));
const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const exists = (path) => access(path).then(() => true, () => false);

const shell = await readFile(join(dist, 'index.html'), 'utf8');
if (shell.split('<div id="root"></div>').length !== 2 || (shell.match(/<title>[^<]*<\/title>/g) ?? []).length !== 1) throw new Error('dist/index.html is not the plain shell: build again first');
// An address nobody made answers with the shell, and the app says that it was not found.
await writeFile(join(dist, '404.html'), shell);

const PERSON = {
  '@type': 'Person', '@id': `${SITE_URL}/#seb`, name: 'Seb Suarez', alternateName: ['Sebastian Suarez-Solis', 'cbassuarez'], url: `${SITE_URL}/`, image: `${SITE_URL}/seb-portrait.jpg`,
  jobTitle: ['Creative technologist', 'Composer', 'Visual artist'], homeLocation: { '@type': 'Place', name: 'Los Angeles' },
  sameAs: ['https://github.com/cbassuarez', 'https://cbassuarez.bandcamp.com', 'https://open.spotify.com/artist/7HS6WVr7YFFl7Yf0fM7Y3W', 'https://instagram.com/cbassuarez'],
};
const DATA = {
  '/': { '@context': 'https://schema.org', '@graph': [{ '@type': 'WebSite', '@id': `${SITE_URL}/#site`, name: 'Seb Suarez', alternateName: 'cbassuarez.com', url: `${SITE_URL}/`, publisher: { '@id': PERSON['@id'] } }, PERSON] },
  '/about': { '@context': 'https://schema.org', '@type': 'ProfilePage', url: `${SITE_URL}/about/`, mainEntity: PERSON },
};

// The list on /works lives in a frame, whose text does not belong to the page. This says the same in plain HTML.
async function worksList() {
  const { works } = JSON.parse(await readFile(join(root, '.prae/works.json'), 'utf8'));
  return `<ul>${works.map(({ id, title, year, oneliner }) => `<li id="work-${escape(id)}"><b>${escape(title)}</b> (${escape(year)})${oneliner ? `, ${escape(oneliner)}` : ''}</li>`).join('')}</ul>`;
}

function head(path, { title, description, canonical = path, hidden }) {
  const url = SITE_URL + (canonical === '/' ? '/' : `${canonical}/`);
  const tags = [`<title>${escape(title)}</title>`, `<link rel="canonical" href="${url}" />`];
  if (hidden) tags.push('<meta name="robots" content="noindex" />');
  if (description) tags.push(
    `<meta name="description" content="${escape(description)}" />`,
    '<meta property="og:type" content="website" />', '<meta property="og:site_name" content="Seb Suarez" />',
    `<meta property="og:title" content="${escape(title)}" />`, `<meta property="og:description" content="${escape(description)}" />`, `<meta property="og:url" content="${url}" />`,
    `<meta property="og:image" content="${SITE_URL}/seb-portrait.jpg" />`, '<meta property="og:image:width" content="960" />', '<meta property="og:image:height" content="960" />', '<meta property="og:image:alt" content="Seb Suarez portrait" />',
    '<meta name="twitter:card" content="summary" />',
  );
  if (DATA[path]) tags.push(`<script type="application/ld+json">${JSON.stringify(DATA[path]).replaceAll('<', '\\u003c')}</script>`);
  // The app draws the page again when it starts. Until then a visitor sees what they saw before this file had text in it;
  // if the app never starts, the text shows after three seconds.
  tags.push('<style>@media (scripting: enabled) { #root[data-static] { visibility: hidden; animation: show 0s 3s forwards; } } @keyframes show { to { visibility: visible; } }</style>');
  return tags.join('\n    ');
}

const vite = await createServer({ root, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] } });
const complain = console.error;
console.error = (...all) => { if (!/useLayoutEffect does nothing on the server/.test(String(all[0]))) complain(...all); };
try {
  const { default: App } = await vite.ssrLoadModule('/src/App.jsx'), works = await worksList();
  for (const [path, page] of Object.entries(PAGES)) {
    const file = join(dist, path, 'index.html');
    if (path !== '/' && await exists(file)) { console.log(`skip ${path} (static page exists)`); continue; }
    globalThis.window = { location: { pathname: path, search: '', hash: '', origin: SITE_URL, href: SITE_URL + path } };
    let html = renderToStaticMarkup(React.createElement(App));
    delete globalThis.window;
    // Frames would load twice, once here and once when the app starts.
    html = html.replace(/<iframe[^>]*title="Works"[^>]*><\/iframe>/, () => works).replace(/<iframe[\s\S]*?<\/iframe>/g, '');
    const built = shell.replace(/<title>[^<]*<\/title>/, () => head(path, page)).replace('<div id="root"></div>', () => `<div id="root" data-static>${html}</div>`);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, built);
    console.log(`${path} ${html.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length} words`);
  }
} finally { console.error = complain; await vite.close(); }
