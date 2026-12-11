import type { ReactNode } from 'react';
import { scrollToSection, useScrollSpy } from '../hooks/useScrollSpy';

export interface SectionLink {
  id: string;
  label: string;
  icon?: ReactNode;
  badge?: string;
}

/**
 * Sticky in-page navigation with scroll-spy. Sits right under the site header
 * (its height is published as --header-h) and scrolls sideways on narrow screens.
 */
export function SectionNav({ links, label }: { links: SectionLink[]; label: string }) {
  const active = useScrollSpy(links.map((l) => l.id));
  return (
    <nav
      aria-label={label}
      className="sticky z-30 -mx-4 border-b border-white/[0.07] bg-canvas/85 px-4 py-2 backdrop-blur-xl sm:-mx-6 sm:px-6"
      style={{ top: 'var(--header-h, 64px)' }}
    >
      <ul className="flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {links.map((l, i) => {
          const on = l.id === active;
          return (
            <li key={l.id} className="shrink-0">
              <button
                type="button"
                onClick={() => scrollToSection(l.id)}
                aria-current={on ? 'location' : undefined}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition ${
                  on ? 'border-kafka/50 bg-kafka/20 text-white' : 'border-white/10 text-slate-300 hover:border-line-focus hover:text-white'
                }`}
              >
                <span className="num text-[11px] text-slate-500">0{i + 1}</span>
                {l.icon}
                {l.label}
                {l.badge && <span className="num rounded-full bg-white/10 px-1.5 text-[10px] text-slate-300">{l.badge}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
