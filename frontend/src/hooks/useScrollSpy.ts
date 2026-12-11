import { useEffect, useState } from 'react';

/** Returns the id of the section currently under the sticky header (first visible from the top). */
export function useScrollSpy(ids: string[], extraPx = 80): string | null {
  const [active, setActive] = useState<string | null>(ids[0] ?? null);
  const key = ids.join('|');
  useEffect(() => {
    const ids = key.split('|');
    const onScroll = () => {
      // Sticky header height (published by SiteHeader) + the in-page nav itself.
      const headerH = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) || 64;
      const offsetPx = headerH + extraPx;
      let current = ids[0] ?? null;
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top - offsetPx <= 0) current = id;
      }
      // At the very bottom, the last section is active even if it's short.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = ids[ids.length - 1] ?? current;
      setActive(current);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [key, extraPx]);
  return active;
}

/** Smooth-scrolls to a section without touching the hash (the hash is the router). */
export function scrollToSection(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
