import { useCallback, useState } from 'react';
import { RaceComparisonSection } from './components/RaceComparisonSection';
import { SignatureCardsSection } from './components/SignatureCardsSection';
import { TopControlBar } from './components/TopControlBar';
import { DlqDetailDrawer } from './components/dlq/DlqDetailDrawer';
import { useBrokerArena } from './hooks/useBrokerArena';

const REPO_URL = 'https://github.com/92hoy/krr-pulse';

const STEPS = [
  { n: '1', text: '⚡ 2,000건 발사로 세 브로커의 처리 속도·백로그를 비교' },
  { n: '2', text: '🐢 컨슈머 지연을 켜고 다시 발사해 부하 변화를 관찰' },
  { n: '3', text: '아래 카드에서 재처리 · 스파이크 · DLQ 격리/복구를 체험' },
];

export default function App() {
  const { state, actions } = useBrokerArena();
  const [dlqOpen, setDlqOpen] = useState(false);
  const closeDlq = useCallback(() => setDlqOpen(false), []);

  return (
    <div className="relative min-h-screen">
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgb(99_102_241/0.08),transparent_60%)]"
      />
      <main className="relative mx-auto flex max-w-7xl flex-col gap-5 px-4 py-6 sm:px-6 lg:py-10">
        <TopControlBar state={state} actions={actions} />

        <ol className="grid gap-2 text-sm text-slate-400 sm:grid-cols-3">
          {STEPS.map((s) => (
            <li key={s.n} className="flex items-center gap-2.5 rounded-xl border border-line bg-surface/50 px-3.5 py-2.5">
              <span className="num flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-elevated text-[11px] font-semibold text-slate-300">
                {s.n}
              </span>
              {s.text}
            </li>
          ))}
        </ol>

        <RaceComparisonSection state={state} />
        <SignatureCardsSection state={state} actions={actions} onOpenDlq={() => setDlqOpen(true)} />

        <footer className="mt-4 flex flex-col items-center justify-between gap-3 border-t border-line pt-5 text-xs text-slate-500 sm:flex-row">
          <span>
            KRR Pulse · React · TypeScript · Vite · Tailwind CSS ·{' '}
            {state.mode === 'DEMO' ? '브라우저 내장 DEMO 엔진으로 동작 중' : 'LIVE 백엔드 연결'}
          </span>
          <a href={REPO_URL} target="_blank" rel="noreferrer" className="text-slate-400 hover:text-white">
            GitHub 저장소 →
          </a>
        </footer>
      </main>

      <DlqDetailDrawer open={dlqOpen} onClose={closeDlq} rabbit={state.rabbit} onReplay={actions.dlqReplay} />
    </div>
  );
}
