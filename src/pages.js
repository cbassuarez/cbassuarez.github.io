// What each page of the app says about itself: the browser's title, and what search engines and link previews show.
// scripts/prerender.mjs writes these into the built pages.
export const SITE_URL = 'https://cbassuarez.com';

export const PAGES = {
  '/': {
    title: 'Seb Suarez, creative technology and cybernetics',
    description: 'Creative technology and cybernetics by Seb Suarez in Los Angeles: connected pieces that listen and adapt in real time, open-source software, music, and instruments to play in the browser.',
  },
  '/about': {
    title: 'about · seb suarez',
    description: 'Seb Suarez is a composer-performer and visual artist based in Los Angeles, working across albums, installation and research, and a creative technologist at Ideum.',
  },
  '/works': {
    title: 'works, 2020 to 2026 · seb suarez',
    description: 'Works by Seb Suarez: chamber and orchestral music, prepared piano and harpsichord, albums, light sculpture, installation and performance.',
  },
  '/portfolio': {
    title: 'portfolio, design and engineering · seb suarez',
    description: 'Selected design and engineering work by Seb Suarez, including nus, an open-source terminal and browser, and tools for working with AI agents.',
  },
  '/portfolio/nus': {
    title: 'nus, a terminal, browser and editor in one window · seb suarez',
    description: 'nus is an open-source terminal, browser and editor in one window for Windows, macOS and Linux, designed and built by Seb Suarez.',
  },
  '/labs': {
    title: 'labs, instruments and experiments for the browser · seb suarez',
    description: 'Things to play in the browser: ContinuoNet, a neural network that realizes figured bass; String, a shared live instrument; Word Drift; a live-coding REPL and more.',
  },
  '/labs/feed': { title: 'seb feed · seb suarez', description: 'A live timeline of what Seb Suarez is making and listening to.' },
  '/labs/guestbook': { title: 'guestbook · seb suarez', description: 'A public guestbook. Leave a name and a message.' },
  '/labs/tell-me-about-your-day': { title: 'tell me about your day · seb suarez', description: 'Tell me about your day, a participatory piece by Seb Suarez that takes daily submissions.' },
  '/press': {
    title: 'press · seb suarez',
    description: 'Biographies, photographs and CV for Sebastian Suarez-Solis (Seb Suarez), a Caracas-born Venezuelan-American sonic and visual artist.',
  },
  '/contact': { title: 'contact · seb suarez', description: 'Write to Seb Suarez about commissions, installations, performances, talks, and design or engineering work.' },
  '/board': { title: 'board · seb suarez', description: 'Lines left by visitors, each fading word by word over ten days.' },
  '/recent': { title: 'recent · seb suarez', description: 'Recent work and news from Seb Suarez.' },
  '/colophon': { title: 'colophon · seb suarez', description: 'How cbassuarez.com is made.' },
  '/access': { title: 'access · seb suarez', description: 'Read, play and write on cbassuarez.com from a terminal over SSH, or with a Gemini browser.' },
  // These answer visitors and stay out of search results.
  '/events': { title: 'recent · seb suarez', canonical: '/recent' },
  '/contact/sent': { title: 'contact · seb suarez', hidden: true },
  '/dma-2026': { title: 'concerning human understanding · seb suarez', hidden: true },
  '/chu': { title: 'concerning human understanding · seb suarez', hidden: true },
  '/room': { title: 'anteroom · seb suarez', hidden: true },
};

export function pageAt(pathname) {
  const path = pathname.replace(/\/+$/, '').toLowerCase() || '/';
  return PAGES[path] ?? (path.startsWith('/labs/tell-me-about-your-day/') ? PAGES['/labs/tell-me-about-your-day'] : null);
}
