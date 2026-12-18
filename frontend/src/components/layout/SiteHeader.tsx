import { Activity, BookOpen, Sparkles } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useEasyGuide } from '../../hooks/useEasyGuide';
import { APP_TABS, LAB_ROUTES, SECTIONS, appTabOf, sectionOf, type AppRoute, type AppTabId, type RouteId, type SectionId } from '../../lib/routes';
import { BROKERS, type ArenaState } from '../../types/brokerArena';
import { RouteIcon } from '../icons';
import { ModeBadge } from '../TopControlBar';
import { GuideButton } from './SiteGuide';

export const REPO_URL = 'https://github.com/92hoy/krr-pulse';
const TRIO = 'bg-gradient-to-r from-kafka via-redis to-rabbit';

/** Which experiments are currently running — shown as a pulsing dot in the nav. */
export function runningRoutes(state: ArenaState): Set<RouteId> {
  const s = new Set<RouteId>();
  if (state.raceStatus === 'RUNNING') s.add('race');
  if (BROKERS.some((b) => state.replay.lanes[b].status === 'RUNNING')) s.add('replay');
  if (BROKERS.some((b) => state.spike.lanes[b].status === 'RUNNING')) s.add('spike');
  if (BROKERS.some((b) => ['INJECTING', 'REPLAYING'].includes(state.dlq.lanes[b].status))) s.add('isolation');
  return s;
}

const RunningDot = ({ className = '' }: { className?: string }) => (
  <span className={`h-1.5 w-1.5 animate-pulse-dot rounded-full bg-warning ${className}`} aria-label="실행 중" />
);

function GitHubIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="currentColor" aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

const sectionFor = (route: AppRoute): SectionId | null => (route === 'ai' || route === 'intro' ? null : sectionOf(route));

/** Top-level header tabs: 실시간 벤치마크 (every existing page) · AI 아키텍처 어드바이저. */
function AppTabs({ route, running, className = '' }: { route: AppRoute; running: boolean; className?: string }) {
  const current = appTabOf(route);
  const icon = (id: AppTabId) =>
    id === 'ai' ? <Sparkles className="h-3.5 w-3.5" aria-hidden /> : <Activity className="h-3.5 w-3.5" aria-hidden />;
  return (
    <nav aria-label="상단 탭" className={`grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-canvas/70 p-1 shadow-[inset_0_1px_0_rgb(255_255_255/0.03)] ${className}`}>
      {APP_TABS.map((t) => {
        const active = t.id === current;
        return (
          <a
            key={t.id}
            href={t.id === 'benchmark' && current === 'benchmark' ? undefined : t.hash}
            aria-current={active ? 'page' : undefined}
            className={`relative flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kafka/60 sm:text-[13px] ${
              active
                ? t.id === 'ai'
                  ? 'bg-kafka/25 text-white shadow-[0_0_18px_-6px_rgb(99_102_241/0.8)] ring-1 ring-kafka/50'
                  : 'bg-white/[0.09] text-white shadow-sm ring-1 ring-white/20'
                : 'cursor-pointer text-slate-300 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            {icon(t.id)}
            <span className="xl:hidden">{t.short}</span>
            <span className="hidden xl:inline">{t.label}</span>
            {t.id === 'benchmark' && running && !active && <RunningDot />}
          </a>
        );
      })}
    </nav>
  );
}

export function SiteHeader({ route, state }: { route: AppRoute; state: ArenaState }) {
  const running = runningRoutes(state);
  const section = sectionFor(route);
  const { easyMode, toggleEasyMode } = useEasyGuide();
  const ref = useRef<HTMLElement>(null);
  // Publish the header height so in-page sticky navs can sit right under it.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => document.documentElement.style.setProperty('--header-h', `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <header ref={ref} className="sticky top-0 z-40 border-b border-white/10 bg-[#0c111d]/85 shadow-[0_8px_24px_-12px_rgb(0_0_0/0.6)] backdrop-blur-xl backdrop-saturate-150">
      {/* Thin brand-tinted top edge so the bar reads as its own layer over the page */}
      <div aria-hidden className="h-px bg-gradient-to-r from-kafka/0 via-kafka/40 to-rabbit/0" />
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4 sm:h-16 sm:px-6">
        <a href="#/" className="flex shrink-0 items-center gap-2.5" aria-label="KRR Pulse 소개 페이지">
          <img src="/favicon.svg" alt="" className="h-8 w-8 rounded-lg ring-1 ring-line sm:h-9 sm:w-9" />
          <div className="leading-tight">
            <div className="text-[15px] font-bold tracking-tight text-white sm:text-base">KRR Pulse</div>
            <div className="hidden text-[11px] text-slate-400 sm:block">메시지 브로커 관제실</div>
          </div>
        </a>

        <AppTabs route={route} running={running.size > 0} className="ml-2 hidden shrink-0 sm:grid" />

        <nav className={`ml-1 hidden flex-1 items-center gap-1 ${section ? 'md:flex' : ''}`} aria-label="주 메뉴">
          {section && SECTIONS.map((s) => {
            const active = s.id === section;
            return (
              <a
                key={s.id}
                href={s.hash}
                aria-current={active ? 'page' : undefined}
                className={`relative flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kafka/60 ${
                  active ? 'bg-white/[0.09] text-white ring-1 ring-white/15' : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                <RouteIcon route={s.id} />
                <span className="hidden lg:inline">{s.label}</span>
                <span className="sr-only lg:hidden">{s.label}</span>
                {s.id === 'lab' && running.size > 0 && <RunningDot />}
                {active && <span className={`absolute inset-x-3 -bottom-[13px] h-0.5 rounded-full ${TRIO}`} aria-hidden />}
              </a>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <GuideButton />
          <button
            type="button"
            onClick={toggleEasyMode}
            aria-pressed={easyMode}
            title="전문 용어 설명을 유지한 채 비유·입문 가이드를 함께 표시합니다"
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition ${
              easyMode
                ? 'border-kafka/40 bg-kafka/15 text-indigo-200'
                : 'border-white/10 bg-elevated/70 text-slate-300 hover:border-line-focus hover:text-white'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden />
            <span className="hidden sm:inline">쉬운 설명</span>
            <span className={`num text-[10px] ${easyMode ? 'text-indigo-200' : 'text-slate-500'}`}>
              {easyMode ? 'ON' : 'OFF'}
            </span>
          </button>
          <ModeBadge state={state} />
          <a
            href={REPO_URL}
            target="_blank"
            rel="noreferrer"
            className="hidden h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-slate-300 hover:border-line-focus hover:text-white sm:flex"
            aria-label="GitHub 저장소"
          >
            <GitHubIcon />
          </a>
        </div>
      </div>

      <div className="border-t border-white/[0.07] px-4 py-2 sm:hidden">
        <AppTabs route={route} running={running.size > 0} />
      </div>

      {section === 'lab' && route !== 'ai' && route !== 'intro' && <LabTabs route={route} running={running} />}
    </header>
  );
}

/** Second-level tabs for the four experiments; scrolls sideways on narrow screens. */
function LabTabs({ route, running }: { route: RouteId; running: Set<RouteId> }) {
  return (
    <div className="border-t border-white/[0.07]">
      <nav
        className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 py-2 [scrollbar-width:none] sm:px-6 [&::-webkit-scrollbar]:hidden"
        aria-label="실험 메뉴"
      >
        {LAB_ROUTES.map((r, i) => {
          const active = r.id === route;
          return (
            <a
              key={r.id}
              href={r.hash}
              aria-current={active ? 'page' : undefined}
              className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition ${
                active
                  ? 'border-white/20 bg-white/[0.09] text-white'
                  : 'border-transparent text-slate-300 hover:border-line hover:text-white'
              }`}
            >
              <span className="num text-[11px] text-slate-500">0{i + 1}</span>
              <RouteIcon route={r.id} className="h-3.5 w-3.5" />
              {r.label}
              {running.has(r.id) && <RunningDot />}
            </a>
          );
        })}
      </nav>
    </div>
  );
}

/** Mobile-only bottom tab bar (top-level sections). */
export function BottomNav({ route, state }: { route: AppRoute; state: ArenaState }) {
  const running = runningRoutes(state);
  const section = sectionFor(route);
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#0c111d]/90 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-12px_rgb(0_0_0/0.6)] backdrop-blur-xl md:hidden"
      aria-label="주 메뉴"
    >
      <ul className="grid grid-cols-3">
        {SECTIONS.map((s) => {
          const active = s.id === section;
          return (
            <li key={s.id}>
              <a
                href={s.hash}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${active ? 'text-white' : 'text-slate-400'}`}
              >
                {active && <span className={`absolute inset-x-8 top-0 h-0.5 rounded-full ${TRIO}`} aria-hidden />}
                <span className="relative" aria-hidden>
                  <RouteIcon route={s.id} className="h-5 w-5" />
                  {s.id === 'lab' && running.size > 0 && <RunningDot className="absolute -right-1.5 -top-0.5 h-2 w-2" />}
                </span>
                {s.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function SiteFooter({ state }: { state: ArenaState }) {
  const links: { hash: string; label: string }[] = [
    { hash: '#/', label: '포트폴리오 소개' },
    ...LAB_ROUTES.map((r) => ({ hash: r.hash, label: r.label })),
    { hash: '#/code', label: '코드 · 사용법' },
  ];
  return (
    <footer className="mt-10 border-t border-line">
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-8 text-sm sm:px-6 md:grid-cols-3">
        <div>
          <div className="flex items-center gap-2 font-semibold text-white">
            <img src="/favicon.svg" alt="" className="h-6 w-6 rounded-md" /> KRR Pulse
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-500">
            Kafka · Redis Streams · RabbitMQ를 같은 부하에서 비교하고, 각 브로커의 설계상 강점을 직접 실행해 보는 포트폴리오 프로젝트입니다.
          </p>
        </div>
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">바로가기</div>
          <ul className="mt-2 grid grid-cols-2 gap-1.5 text-slate-400">
            {links.map((l) => (
              <li key={l.hash}>
                <a href={l.hash} className="hover:text-white">
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">프로젝트</div>
          <ul className="mt-2 space-y-1.5 text-slate-400">
            <li>
              <a href={REPO_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 hover:text-white">
                <GitHubIcon /> GitHub 저장소
              </a>
            </li>
            <li className="text-xs text-slate-500">React · TypeScript · Vite · Tailwind CSS · Spring Boot</li>
            <li className="text-xs text-slate-500">
              {state.mode === 'DEMO' ? '현재 브라우저 내장 DEMO 엔진으로 동작 중' : '현재 LIVE 백엔드에 연결됨'}
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
