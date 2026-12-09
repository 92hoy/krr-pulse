import { BookOpen, X } from 'lucide-react';
import { PAGE_EASY_GUIDES } from '../content/guide';
import { useEasyGuide } from '../hooks/useEasyGuide';
import type { RouteId } from '../lib/routes';

/**
 * Renders a subtle beginner-friendly analogy banner when Easy Guide mode is ON.
 * Keeps the default technical UI completely untouched when OFF.
 */
export function EasyCallout({ route }: { route: RouteId }) {
  const { easyMode, setEasyMode } = useEasyGuide();
  if (!easyMode) return null;

  const copy = PAGE_EASY_GUIDES[route];
  return (
    <aside
      aria-label="쉬운 설명 가이드"
      className="animate-feed-in relative overflow-hidden rounded-2xl border border-kafka/25 bg-gradient-to-r from-kafka/[0.08] via-surface to-redis/[0.06] px-4 py-3.5 sm:px-5 sm:py-4"
    >
      <div className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-kafka via-redis to-rabbit" aria-hidden />
      <div className="flex items-start gap-3 pl-1">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-kafka/30 bg-kafka/15 text-indigo-300">
          <BookOpen className="h-3.5 w-3.5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-kafka/30 bg-kafka/15 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-indigo-200">
              쉬운 설명
            </span>
            <h2 className="text-sm font-semibold text-white">{copy.title}</h2>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-300">{copy.body}</p>
          {copy.bullets && (
            <ul className="mt-2.5 grid gap-1.5 sm:grid-cols-3">
              {copy.bullets.map((b) => (
                <li
                  key={b}
                  className="rounded-xl border border-line bg-canvas/60 px-3 py-2 text-xs leading-relaxed text-slate-300"
                >
                  {b}
                </li>
              ))}
            </ul>
          )}
        </div>
        <button
          type="button"
          onClick={() => setEasyMode(false)}
          className="rounded-lg p-1 text-slate-500 transition hover:bg-white/5 hover:text-slate-200"
          aria-label="쉬운 설명 닫기"
          title="쉬운 설명 끄기"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
}
