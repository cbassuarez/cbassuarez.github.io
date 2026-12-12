import { getSeoPage, getStructuredData, SITE_ORIGIN } from './seo-pages.js';

const MANAGED = 'data-site-seo';
const STRUCTURED_ID = 'site-structured-data';
const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));
const absolute = value => new URL(value, SITE_ORIGIN).href;
const serializeJson = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

function metadata(page) {
  const portrait = page.image && /\/(?:seb-portrait|seb-suarez-headshot)\.jpg$/.test(page.image);
  const extension = page.image && new URL(page.image, SITE_ORIGIN).pathname.split('.').pop().toLowerCase();
  const imageType = page.imageType || ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' }[extension]);
  const tags = [
    ['name', 'description', page.description],
    ['name', 'robots', page.robots],
    ['property', 'og:type', 'website'],
    ['property', 'og:site_name', 'seb suarez'],
    ['property', 'og:locale', 'en_US'],
    ['property', 'og:title', page.title],
    ['property', 'og:description', page.description],
    ['property', 'og:url', page.canonical],
    ['property', 'og:image', page.image && absolute(page.image)],
    ['property', 'og:image:alt', page.imageAlt],
    ['property', 'og:image:type', imageType],
    ['property', 'og:image:width', page.imageWidth || (portrait ? 960 : null)],
    ['property', 'og:image:height', page.imageHeight || (portrait ? 960 : null)],
    ['name', 'twitter:card', portrait ? 'summary' : 'summary_large_image'],
    ['name', 'twitter:title', page.title],
    ['name', 'twitter:description', page.description],
    ['name', 'twitter:image', page.image && absolute(page.image)],
    ['name', 'twitter:image:alt', page.imageAlt],
  ];
  return tags.filter(([, , value]) => value !== undefined && value !== null && value !== '');
}

export function renderSeoHead(page) {
  const tags = [`<title ${MANAGED}>${escapeHtml(page.title)}</title>`];
  for (const [attribute, key, value] of metadata(page)) {
    tags.push(`<meta ${MANAGED} ${attribute}="${escapeHtml(key)}" content="${escapeHtml(value)}">`);
  }
  if (page.canonical) tags.push(`<link ${MANAGED} rel="canonical" href="${escapeHtml(page.canonical)}">`);
  const structured = getStructuredData(page);
  if (structured) tags.push(`<script ${MANAGED} id="${STRUCTURED_ID}" type="application/ld+json">${serializeJson(structured)}</script>`);
  return tags.join('\n    ');
}

function attribute(tag, name) {
  const openingTag = tag.match(/^<[^>]*>/)?.[0] || tag;
  const match = openingTag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? '').toLowerCase();
}

// This deliberately touches the document head only. Verification tokens,
// application scripts, lab styles and the original document body survive.
export function replaceSeoHead(html, page) {
  if (!/<head(?:\s[^>]*)?>[\s\S]*?<\/head>/i.test(html)) throw new Error('SEO document is missing its head');
  return html.replace(/<head(\s[^>]*)?>([\s\S]*?)<\/head>/i, (_match, attributes = '', source) => {
    const protectedBlocks = [];
    let head = source.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, tag => {
      if (attribute(tag, 'id') === STRUCTURED_ID || (tag.includes(MANAGED) && attribute(tag, 'type') === 'application/ld+json')) return '';
      protectedBlocks.push(tag);
      return `\u0001SEO_BLOCK_${protectedBlocks.length - 1}\u0002`;
    });
    head = head.replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, '');
    head = head.replace(/<meta\b[^>]*>/gi, tag => {
      const key = attribute(tag, 'name') || attribute(tag, 'property');
      return key === 'description' || key === 'robots' || /^(?:og|twitter):/.test(key) ? '' : tag;
    });
    head = head.replace(/<link\b[^>]*>/gi, tag => attribute(tag, 'rel').split(/\s+/).includes('canonical') ? '' : tag);
    head = head.replace(/\u0001SEO_BLOCK_(\d+)\u0002/g, (_block, index) => protectedBlocks[Number(index)]);
    if (!/<link\b[^>]*\brel\s*=\s*["'][^"']*\bicon\b/i.test(head)) {
      head += '\n    <link rel="icon" href="/favicon.svg" type="image/svg+xml" sizes="any">';
    }
    return `<head${attributes}>${head.trimEnd()}\n    ${renderSeoHead(page)}\n  </head>`;
  });
}

export function updatePageSeo(pathname, document = globalThis.document) {
  if (!document) return;
  const page = getSeoPage(pathname);
  document.title = page.title;
  // Reconcile all metadata on client navigation without replacing the header,
  // sidebar, page root or any live lab/audio state.
  const wanted = new Map(metadata(page).map(([attribute, key, value]) => [`${attribute}:${key}`, { attribute, key, value }]));
  for (const tag of document.head.querySelectorAll('meta[name], meta[property]')) {
    const field = tag.hasAttribute('name') ? 'name' : 'property';
    const key = tag.getAttribute(field).toLowerCase();
    if (key !== 'description' && key !== 'robots' && !/^(?:og|twitter):/.test(key)) continue;
    const desired = wanted.get(`${field}:${key}`);
    if (!desired) { tag.remove(); continue; }
    tag.setAttribute('content', String(desired.value));
    tag.setAttribute(MANAGED, '');
    wanted.delete(`${field}:${key}`);
  }
  for (const { attribute, key, value } of wanted.values()) {
    const tag = document.createElement('meta');
    tag.setAttribute(attribute, key); tag.setAttribute('content', String(value)); tag.setAttribute(MANAGED, '');
    document.head.appendChild(tag);
  }
  const canonicals = [...document.head.querySelectorAll('link[rel="canonical"]')];
  const canonical = canonicals.shift();
  canonicals.forEach(tag => tag.remove());
  if (page.canonical) {
    const tag = canonical || document.createElement('link');
    tag.rel = 'canonical'; tag.href = page.canonical; tag.setAttribute(MANAGED, '');
    if (!canonical) document.head.appendChild(tag);
  } else canonical?.remove();
  document.getElementById(STRUCTURED_ID)?.remove();
  const structured = getStructuredData(page);
  if (structured) {
    const tag = document.createElement('script');
    tag.id = STRUCTURED_ID; tag.type = 'application/ld+json'; tag.setAttribute(MANAGED, '');
    tag.textContent = serializeJson(structured); document.head.appendChild(tag);
  }
  if (!document.head.querySelector('link[rel~="icon"]')) {
    const tag = document.createElement('link'); tag.rel = 'icon'; tag.href = '/favicon.svg'; tag.type = 'image/svg+xml';
    document.head.appendChild(tag);
  }
}
