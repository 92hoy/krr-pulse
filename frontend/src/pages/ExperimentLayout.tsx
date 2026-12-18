import type { ReactNode } from 'react';
import { LAB_ROUTES, type RouteId } from '../lib/routes';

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

/** Previous / next experiment, so the four labs read as one guided sequence. */
export function LabPager({ route }: { route: RouteId }) {
  const i = LAB_ROUTES.findIndex((r) => r.id === route);
  if (i < 0) return null;
  const prev = LAB_ROUTES[i - 1];
  const next = LAB_ROUTES[i + 1];
  const cell = 'group flex flex-1 flex-col rounded-xl border border-white/10 bg-surface/60 px-4 py-3 transition hover:border-line-focus hover:bg-white/[0.03]';
  return (
    <nav aria-label="실험 이동" className="mt-6 flex flex-col gap-2 sm:flex-row">
      {prev ? (
        <a href={prev.hash} className={cell}>
          <span className="text-[11px] text-slate-500">← 이전 실험 0{i}</span>
          <span className="font-semibold text-slate-200 group-hover:text-white">{prev.label}</span>
        </a>
      ) : (
        <a href="#/overview" className={cell}>
          <span className="text-[11px] text-slate-500">← 처음으로</span>
          <span className="font-semibold text-slate-200 group-hover:text-white">개요</span>
        </a>
      )}
      {next ? (
        <a href={next.hash} className={`${cell} sm:items-end sm:text-right`}>
          <span className="text-[11px] text-slate-500">다음 실험 0{i + 2} →</span>
          <span className="font-semibold text-slate-200 group-hover:text-white">{next.label}</span>
        </a>
      ) : (
        <a href="#/ai" className={`${cell} border-kafka/40 bg-kafka/10 sm:items-end sm:text-right`}>
          <span className="text-[11px] text-indigo-300">실험을 다 봤다면 →</span>
          <span className="font-semibold text-white">AI에게 내 서비스에 맞는 브로커 묻기</span>
        </a>
      )}
    </nav>
  );
}
