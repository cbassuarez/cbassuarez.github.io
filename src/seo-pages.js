// One route registry for initial HTML, client navigation and sitemap generation.
// Copy comes from the visible site. No inferred credentials or invented dates.
export const SITE_ORIGIN = 'https://cbassuarez.com';

const SITE_NAME = 'seb suarez';
const PERSON_ID = `${SITE_ORIGIN}/#seb-suarez`;
const WEBSITE_ID = `${SITE_ORIGIN}/#website`;
const DEFAULT_IMAGE = '/press/seb-suarez-headshot.jpg';
const DEFAULT_IMAGE_ALT = 'Portrait of Seb Suarez';
const INDEX_ROBOTS = 'index,follow,max-image-preview:large';
const NOINDEX_ROBOTS = 'noindex,follow';

function page(path, title, description, options = {}) {
  const format = options.format || 'spa';
  const indexable = options.indexable ?? true;
  return Object.freeze({
    path,
    title,
    description,
    canonical: `${SITE_ORIGIN}${path}`,
    robots: indexable ? INDEX_ROBOTS : NOINDEX_ROBOTS,
    indexable,
    format,
    prerender: format === 'spa',
    image: DEFAULT_IMAGE,
    imageAlt: DEFAULT_IMAGE_ALT,
    ...options,
  });
}

const lab = (path, title, description, image, imageAlt, options = {}) => page(path, title, description, {
  format: 'static', prerender: false, image, imageAlt, ...options,
});
const utility = (path, title, description, options = {}) => page(path, title, description, {
  format: 'utility', indexable: false, prerender: false, robots: NOINDEX_ROBOTS, ...options,
});
const alias = (path, target, title, description) => page(path, title, description, {
  format: 'alias', indexable: false, prerender: false,
  canonical: `${SITE_ORIGIN}${target}`, robots: 'index,follow',
});

export const SEO_PAGES = Object.freeze([
  page('/', 'Seb Suarez — cybernetic art, music & creative technology',
    'Composer-performer, visual artist and creative technologist in Los Angeles. Explore Seb Suarez’s music, installations, live cybernetic works and software.'),
  page('/portfolio/', 'Design & engineering portfolio · Seb Suarez',
    'Design and engineering projects by Seb Suarez, with working interfaces, source links and case studies across creative software and artist-built tools.'),
  page('/portfolio/nus/', 'nus — terminal & browser case study · Seb Suarez',
    'The design and engineering of nus: an open-source terminal, browser and code editor, with agent tooling, interface demonstrations and source links.',
    { image: '/media/portfolio/nus/thumb.png', imageAlt: 'nus showing a terminal and browser side by side' }),
  page('/works/', 'Works — music, installations & cybernetic art · Seb Suarez',
    'Music, installations, performances and cybernetic art by Seb Suarez. Browse the works archive, documentation and links to live pieces.'),
  page('/about/', 'About Seb Suarez — artist, composer & creative technologist',
    'About Seb Suarez, a Los Angeles-based composer-performer, visual artist, designer and engineer. Biography, selected highlights, teaching and contact.'),
  page('/press/', 'Press — biographies, portrait & CV · Seb Suarez',
    'Biographies, press portrait and downloadable CV for Sebastian Suarez-Solis, also known as Seb Suarez, with selected works and project links.'),
  page('/recent/', 'Recent work & current projects · Seb Suarez',
    'Recent work and current projects by Seb Suarez: music, installations, performances and artist-built cybernetic systems.'),
  page('/labs/', 'Labs — live browser works & experiments · Seb Suarez',
    'Play and explore live browser works by Seb Suarez: Word Drift, String, (to)complete, seb’s REPL, microwear and other connected experiments.'),
  page('/contact/', 'Contact Seb Suarez — commissions & collaborations',
    'Contact Seb Suarez about commissions, installations, performances, talks, design and engineering collaborations.'),
  page('/access/', 'SSH, Gemini & terminal access · Seb Suarez',
    'Visit Seb Suarez’s portfolio and shared works through SSH, Gemini or plain text. Commands for reading, playing String and configuring browser sound.'),
  page('/colophon/', 'Colophon — how this site is made · Seb Suarez',
    'How cbassuarez.com is made: browser-default rendering, live data sources, Praetorius, static hosting, Cloudflare endpoints and alternate access.'),

  lab('/labs/word-drift/', 'Word Drift — a daily word game · Seb Suarez',
    'A daily word game with two cards and thirty seconds to start. Steer one continuing word chain and be on the target when the buzzer sounds.',
    '/labs/word-drift/social/word-drift-share.png', 'Word Drift daily word game', { imageWidth: 1200, imageHeight: 630, imageType: 'image/png' }),
  lab('/labs/word-drift/about/', 'How to play Word Drift · Seb Suarez',
    'Read the rules of Word Drift: daily trials, word cards, the continuing chain, time bonuses and the language-model readouts behind the game.',
    '/labs/word-drift/social/word-drift-share.png', 'Word Drift daily word game', { imageWidth: 1200, imageHeight: 630, imageType: 'image/png' }),
  lab('/labs/corpus/', '(to)complete — a shared sentence · Seb Suarez',
    'One shared sentence, shaped by visits: (to)complete is a connected browser work by Seb Suarez.',
    '/labs/stills/to-complete.webp', 'The shared sentence in (to)complete'),
  lab('/labs/string/', 'String — a shared browser instrument · Seb Suarez',
    'Play a shared string instrument by Seb Suarez. Pluck, hold to bow and bend notes with other visitors; SSH visitors join the same lobby.',
    '/labs/stills/string.webp', 'String’s shared live instrument'),
  lab('/labs/repl/', 'seb’s REPL — live coding music in the browser',
    'Write code and perform music in seb’s REPL, an in-browser live-coding environment with a score grid and synthesis tools.',
    '/labs/stills/repl.webp', 'The editor and score grid in seb’s REPL'),
  lab('/labs/repl/manual.html', 'Manual — seb’s REPL',
    'Learn how to use seb’s REPL: the editor, score grid, sounds, live coding and sharing a patch.',
    '/labs/stills/repl.webp', 'The editor and score grid in seb’s REPL'),
  lab('/labs/repl/reference.html', 'Language reference — seb’s REPL',
    'Reference for seb’s REPL: musical notation, language forms, instruments and commands for the browser live-coding environment.',
    '/labs/stills/repl.webp', 'The editor and score grid in seb’s REPL'),
  lab('/labs/morts/', 'microwear — browser computation benchmark · Seb Suarez',
    'A browser computation benchmark by Seb Suarez, with modeled battery wear when compatible local hardware measurements are available.',
    '/labs/stills/microwear.webp', 'The microwear browser computation benchmark'),
  lab('/labs/this-person/', 'this person — browser signals, ads & identity · Seb Suarez',
    'An artwork that generates a profile from browser signals, advertisements and optional selected account information, for review before publication.',
    '/labs/stills/this-person.webp', 'The this person browser artwork'),
  page('/labs/feed/', 'seb feed — live activity timeline · Seb Suarez',
    'A live timeline of Seb Suarez’s operator activity, music, software and published updates.',
    { image: '/labs/stills/feed.webp', imageAlt: 'Seb Suarez’s live activity timeline' }),
  page('/labs/guestbook/', 'Guestbook · Seb Suarez',
    'Read the public guestbook and leave a note for Seb Suarez and other visitors.',
    { image: '/labs/stills/guestbook.webp', imageAlt: 'The public guestbook on cbassuarez.com' }),
  page('/labs/tell-me-about-your-day/', 'tell me about your day · Seb Suarez',
    'A participatory project by Seb Suarez for submitting a day and exploring the daily archive.',
    { image: '/labs/stills/tell-me-about-your-day.webp', imageAlt: 'tell me about your day' }),

  alias('/events/', '/recent/', 'Recent work · Seb Suarez', 'Recent work and current projects by Seb Suarez.'),
  utility('/works-console/', 'Works · Seb Suarez', 'The works archive by Seb Suarez.', {
    canonical: `${SITE_ORIGIN}/works/`, robots: 'index,follow', prerender: true,
  }),
  alias('/labs/works-list/', '/works/', 'Works · Seb Suarez', 'The works archive by Seb Suarez.'),
  alias('/labs/work-list/', '/works/', 'Works · Seb Suarez', 'The works archive by Seb Suarez.'),

  utility('/board/', 'Board · Seb Suarez', 'Public board and messages on cbassuarez.com.'),
  utility('/contact/sent/', 'Message received · Seb Suarez', 'Contact confirmation on cbassuarez.com.', { robots: 'noindex,nofollow' }),
  utility('/dma-2026/', 'Concerning human understanding · Seb Suarez', 'Talk materials and notes by Seb Suarez.', { robots: 'noindex,nofollow' }),
  utility('/chu/', 'Concerning human understanding · Seb Suarez', 'A paper by Sebastian Suarez-Solis.', { robots: 'noindex,nofollow' }),
  utility('/room/', 'Anteroom · Seb Suarez', 'The anteroom on cbassuarez.com.'),
  utility('/labs/this-person/wall/', 'this person — public wall · Seb Suarez', 'The participant wall for this person.', { format: 'static' }),
  utility('/labs/this-person/gallery/', 'this person — installation · Seb Suarez', 'Installation mode for this person.', { format: 'static' }),
  utility('/labs/this-person/return/', 'this person — return · Seb Suarez', 'Return route for this person.', { format: 'static', robots: 'noindex,nofollow' }),
  utility('/labs/this-person/admin/', 'this person — administration', 'Administration for this person.', { format: 'static', robots: 'noindex,nofollow' }),
  utility('/labs/morts/evidence/', 'microwear — evidence', 'Supporting evidence for the microwear prototype.', { format: 'static' }),
  utility('/labs/morts/evidence/measured-index.html', 'microwear — measurements', 'Supporting measurements for the microwear prototype.', { format: 'static' }),
  utility('/labs/morts/evidence/reference-v6-report.html', 'microwear — reference report', 'Supporting reference report for the microwear prototype.', { format: 'static' }),
  utility('/labs/tell-me-about-your-day/ops/', 'tell me about your day — operations', 'Operations for tell me about your day.', { robots: 'noindex,nofollow' }),
  utility('/labs/tell-me-about-your-day/preflight/', 'tell me about your day — preflight', 'Preflight checks for tell me about your day.', { robots: 'noindex,nofollow' }),
  utility('/labs/tell-me-about-your-day/live/', 'tell me about your day — live', 'Live view for tell me about your day.'),
  utility('/labs/tell-me-about-your-day/reel/', 'tell me about your day — reels', 'Reel viewer for tell me about your day.'),
]);

function normalizedPath(value) {
  let path;
  try { path = new URL(String(value || '/'), SITE_ORIGIN).pathname; }
  catch { return '/404/'; }
  path = path.replace(/\/{2,}/g, '/').replace(/\/index\.html\/?$/i, '/') || '/';
  if (!path.startsWith('/')) path = `/${path}`;
  if (!path.endsWith('/') && !/\.[^/]+$/.test(path)) path += '/';
  return path.toLowerCase();
}

const pagesByPath = new Map(SEO_PAGES.map(entry => [entry.path, entry]));

export function getSeoPage(pathname) {
  const path = normalizedPath(pathname);
  const known = pagesByPath.get(path);
  if (known) return known;
  // Receipt/archive URLs are valid application routes, not landing pages.
  if (/^\/labs\/tell-me-about-your-day\/(?:day|reel)\/[^/]+\/$/.test(path)) {
    return utility(path, 'tell me about your day · Seb Suarez', 'A record or reel in tell me about your day.', { canonical: null });
  }
  return utility(path, 'Page not found · Seb Suarez', 'This page could not be found on cbassuarez.com.', { canonical: null, robots: 'noindex,follow' });
}

function person(detailed = false) {
  const identity = {
    '@type': 'Person', '@id': PERSON_ID, name: 'Seb Suarez',
    url: `${SITE_ORIGIN}/about/`,
  };
  if (!detailed) return identity;
  return {
    ...identity,
    alternateName: 'Sebastian Suarez-Solis',
    description: 'Composer-performer, visual artist, designer and engineer based in Los Angeles.',
    image: `${SITE_ORIGIN}${DEFAULT_IMAGE}`,
    jobTitle: 'Creative technologist',
    worksFor: { '@type': 'Organization', name: 'Ideum' },
    sameAs: [
      'https://github.com/cbassuarez',
      'https://instagram.com/cbassuarez',
      'https://open.spotify.com/artist/7HS6WVr7YFFl7Yf0fM7Y3W',
      'https://cbassuarez.bandcamp.com',
    ],
  };
}

export function getStructuredData(entry) {
  if (!entry?.canonical || entry.format === 'alias' || !entry.indexable) return null;
  const isHome = entry.path === '/', isAbout = entry.path === '/about/';
  const webPage = {
    '@type': isAbout ? 'ProfilePage' : 'WebPage',
    '@id': `${entry.canonical}#webpage`,
    url: entry.canonical,
    name: entry.title,
    description: entry.description,
    isPartOf: { '@id': WEBSITE_ID },
    author: { '@id': PERSON_ID },
    inLanguage: 'en',
    ...(isAbout || isHome ? { mainEntity: { '@id': PERSON_ID } } : {}),
    ...(entry.image ? { primaryImageOfPage: { '@type': 'ImageObject', url: new URL(entry.image, SITE_ORIGIN).href } } : {}),
  };
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': WEBSITE_ID, url: `${SITE_ORIGIN}/`, name: SITE_NAME, creator: { '@id': PERSON_ID }, inLanguage: 'en' },
      person(isHome || isAbout),
      webPage,
    ],
  };
}
