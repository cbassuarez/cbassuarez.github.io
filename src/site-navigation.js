import { useEffect, useState } from 'react';

const NAVIGATION_EVENT = 'site:navigate';

// Static labs, media, source files and other separately served sites retain
// normal browser navigation. Only routes owned by App use the persistent shell.
function isAppRoute(pathname) {
  return /^\/(?:portfolio(?:\/nus)?|about|press|board|works|recent|events|contact(?:\/sent)?|colophon|access|dma-2026|labs(?:\/(?:feed|guestbook|tell-me-about-your-day(?:\/[^.]*)?))?|room|chu)?\/?$/i.test(pathname);
}

function readLocation() {
  const { pathname, search, hash } = window.location;
  return { pathname, search, hash };
}

export function replaceSiteLocation(destination) {
  window.history.replaceState(null, '', destination);
  window.dispatchEvent(new Event(NAVIGATION_EVENT));
}

export function useSiteLocation() {
  const [location, setLocation] = useState(readLocation);

  useEffect(() => {
    const sync = () => setLocation(readLocation());
    const onClick = (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target.closest?.('a[href]');
      if (!anchor || anchor.hasAttribute('download') || anchor.relList.contains('external')) return;
      if (anchor.target && anchor.target.toLowerCase() !== '_self') return;

      const destination = new URL(anchor.href, window.location.href);
      if (destination.origin !== window.location.origin || !isAppRoute(destination.pathname)) return;
      if (destination.pathname === window.location.pathname && destination.search === window.location.search) {
        const pane = document.querySelector('.shell-right-pane');
        if (!pane) return;
        let target;
        if (destination.hash) {
          let id;
          try { id = decodeURIComponent(destination.hash.slice(1)); } catch (_) { return; }
          target = document.getElementById(id) || document.getElementsByName(id)[0];
          if (!target || !pane.contains(target)) return;
        }
        // Re-selecting the current page or one of its sections must not reload
        // the shell or scroll the outer document along with the right pane.
        event.preventDefault();
        if (destination.href !== window.location.href) window.history.pushState(null, '', destination);
        pane.focus({ preventScroll: true });
        pane.scrollTop = target
          ? pane.scrollTop + target.getBoundingClientRect().top - pane.getBoundingClientRect().top
          : 0;
        sync();
        return;
      }

      event.preventDefault();
      window.history.pushState(null, '', destination);
      sync();
    };

    document.addEventListener('click', onClick);
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    window.addEventListener(NAVIGATION_EVENT, sync);
    return () => {
      document.removeEventListener('click', onClick);
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
      window.removeEventListener(NAVIGATION_EVENT, sync);
    };
  }, []);

  return location;
}
