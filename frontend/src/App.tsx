import { useCallback, useState } from 'react';
import { DlqDetailDrawer } from './components/dlq/DlqDetailDrawer';
import { BottomNav, SiteFooter, SiteHeader } from './components/layout/SiteHeader';
import { SiteGuide } from './components/layout/SiteGuide';
import { useBrokerArena } from './hooks/useBrokerArena';
import { EasyGuideProvider } from './hooks/useEasyGuide';
import { AI_HASH, useHashRoute } from './lib/routes';
import { buildBenchmarkSnapshot, type BenchmarkSnapshot } from './lib/benchmarkSnapshot';
import { AiAdvisorPage } from './pages/AiAdvisorPage';
import { IsolationPage, RacePage, ReplayPage, SpikePage } from './pages/ExperimentPages';
import type { BrokerId } from './types/brokerArena';
import { IntroPage } from './pages/IntroPage';
import { OverviewPage } from './pages/OverviewPage';
import { CodePage } from './pages/CodePage';
import { LabPager } from './pages/ExperimentLayout';

export default function App() {
  const { state, actions } = useBrokerArena();
  const route = useHashRoute();
  const [dlqOpen, setDlqOpen] = useState(false);
  const closeDlq = useCallback(() => setDlqOpen(false), []);
  const [dlqBroker, setDlqBroker] = useState<BrokerId>('RABBITMQ');
  const openDlq = useCallback((b: BrokerId) => {
    setDlqBroker(b);
    setDlqOpen(true);
  }, []);

  // "현재 지표로 AI 병목 진단받기 →": freeze the numbers on screen, then switch to the AI tab.
  const [aiSnapshot, setAiSnapshot] = useState<BenchmarkSnapshot | null>(null);
  const handoffToAi = useCallback(() => {
    setAiSnapshot(buildBenchmarkSnapshot(state));
    window.location.hash = AI_HASH;
  }, [state]);

  if (route === 'intro') {
    return (
      <EasyGuideProvider>
        <IntroPage state={state} />
      </EasyGuideProvider>
    );
  }

  return (
    <EasyGuideProvider>
    <div className="relative flex min-h-screen flex-col">
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgb(99_102_241/0.08),transparent_60%)]"
      />
      <SiteHeader route={route} state={state} />

      <main className="relative mx-auto w-full max-w-7xl flex-1 px-4 pb-6 pt-5 sm:px-6 md:pb-10 lg:pt-8">
        {state.notice && (
          <div
            role="status"
            className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-warning/30 bg-warning/10 px-4 py-2.5 text-sm text-amber-100"
          >
            <span>⚠️ {state.notice}</span>
            <button className="text-amber-200/80 hover:text-white" onClick={actions.dismissNotice} aria-label="알림 닫기">
              ✕
            </button>
          </div>
        )}

        {route === 'overview' && <OverviewPage onDiagnose={handoffToAi} />}
        {route === 'race' && <RacePage state={state} actions={actions} onDiagnose={handoffToAi} />}
        {route === 'replay' && <ReplayPage state={state} actions={actions} />}
        {route === 'spike' && <SpikePage state={state} actions={actions} onDiagnose={handoffToAi} />}
        {route === 'code' && <CodePage />}
        {route === 'isolation' && <IsolationPage state={state} actions={actions} onOpenDlq={openDlq} />}
        {route === 'ai' && <AiAdvisorPage snapshot={aiSnapshot} />}
        {route !== 'ai' && <LabPager route={route} />}
      </main>

      <div className="relative pb-16 md:pb-0">
        <SiteFooter state={state} />
      </div>
      <BottomNav route={route} state={state} />

      <SiteGuide />

      <DlqDetailDrawer
        open={dlqOpen}
        onClose={closeDlq}
        dlq={state.dlq}
        broker={dlqBroker}
        onBrokerChange={setDlqBroker}
        onReplay={actions.dlqReplay}
      />
    </div>
    </EasyGuideProvider>
  );
}
