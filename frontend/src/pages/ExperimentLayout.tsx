import type { ReactNode } from 'react';

export interface ExplainerSection {
  title: string;
  points: ReactNode[];
}

export function PageIntro({ eyebrow, eyebrowTone = 'text-slate-400', title, description }: { eyebrow: string; eyebrowTone?: string; title: string; description: ReactNode }) {
  return (
    <div className="px-1">
      <div className={`text-xs font-semibold uppercase tracking-wider ${eyebrowTone}`}>{eyebrow}</div>
      <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">{title}</h1>
      <div className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-400 sm:text-base">{description}</div>
    </div>
  );
}

export function Explainer({ sections }: { sections: ExplainerSection[] }) {
  return (
    <aside className="card space-y-5 p-5">
      {sections.map((s) => (
        <section key={s.title}>
          <h3 className="text-sm font-semibold text-slate-100">{s.title}</h3>
          <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-slate-400">
            {s.points.map((p, i) => (
              <li key={i} className="flex gap-2">
                <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-slate-500" aria-hidden />
                <span>{p}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </aside>
  );
}

export function ExperimentLayout({ intro, main, explainer }: { intro: ReactNode; main: ReactNode; explainer: ReactNode }) {
  return (
    <div className="flex flex-col gap-5">
      {intro}
      <div className="grid items-start gap-5 lg:grid-cols-5">
        <div className="lg:col-span-3">{main}</div>
        <div className="lg:col-span-2">{explainer}</div>
      </div>
    </div>
  );
}

export const Code = ({ children }: { children: ReactNode }) => (
  <code className="num rounded bg-elevated px-1.5 py-0.5 text-[12px] text-slate-200">{children}</code>
);
