import { fmtElapsed, fmtInt } from '../lib/format';
import { CONSUMER_DELAY_MS, type ArenaActions } from '../hooks/useBrokerArena';
import type { ArenaState } from '../types/brokerArena';
import { Button, Chip } from './ui';

const STATUS_STYLE = {
  READY: 'text-slate-300',
  RUNNING: 'text-warning',
  FINISHED: 'text-success',
} as const;

export function ModeBadge({ state }: { state: ArenaState }) {
  const { connection } = state;
  const cfg =
    connection === 'LIVE'
      ? { dot: 'bg-success', label: 'LIVE', hint: '로컬 백엔드 SSE 스트림에 연결됨' }
      : connection === 'RECONNECTING'
        ? { dot: 'bg-warning', label: 'LIVE · 재연결 중', hint: 'SSE 재연결 시도 중 (지수 백오프)' }
        : connection === 'DETECTING'
          ? { dot: 'bg-slate-400', label: '연결 확인 중', hint: '백엔드 헬스 체크 중' }
          : { dot: 'bg-kafka', label: 'DEMO', hint: '브라우저 내장 시뮬레이션 엔진으로 동작 중 (백엔드 불필요)' };
  return (
    <Chip className="cursor-help" >
      <span className={`h-2 w-2 rounded-full ${cfg.dot} animate-pulse-dot`} aria-hidden />
      <span className="font-medium text-slate-400">모드</span>
      <span className="font-semibold text-slate-100" title={cfg.hint}>
        {cfg.label}
      </span>
    </Chip>
  );
}

export function TopControlBar({ state, actions }: { state: ArenaState; actions: ArenaActions }) {
  const running = state.raceStatus === 'RUNNING';
  const delayOn = state.consumerDelayMs > 0;

  return (
    <section className="card relative overflow-hidden p-4 sm:p-6" aria-label="레이스 컨트롤">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 right-0 h-48 w-2/3 bg-[radial-gradient(closest-side,rgb(99_102_241/0.18),transparent),radial-gradient(closest-side,rgb(16_185_129/0.12),transparent)] blur-2xl"
      />
      <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">레이스 컨트롤</h2>
          <p className="mt-0.5 hidden text-sm text-slate-400 sm:block">동시 주문을 발사하고, 컨슈머 지연을 걸어 부하 변화를 비교합니다.</p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap [&>button]:whitespace-nowrap">
          <Button variant="primary" onClick={actions.fireRace} disabled={running} className="col-span-2 px-5">
            <span aria-hidden>⚡</span> 동시 주문 {fmtInt(state.totalCount)}건 발사
          </Button>
          <Button
            variant="toggle"
            aria-pressed={delayOn}
            onClick={() => actions.toggleConsumerDelay(!delayOn)}
            disabled={running}
            title="모든 컨슈머에 메시지당 처리 지연을 인가해 백로그가 쌓이는 모습을 관찰합니다"
          >
            <span aria-hidden>🐢</span> 지연 +{CONSUMER_DELAY_MS}ms
            <span className="num text-[11px] opacity-70">{delayOn ? 'ON' : 'OFF'}</span>
          </Button>
          <Button variant="ghost" onClick={actions.reset}>
            <span aria-hidden>🔄</span> 리셋
          </Button>
        </div>
      </div>

      <div className="relative mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4 sm:mt-5">
        <ModeBadge state={state} />
        <Chip>
          <span className="text-slate-400">상태</span>
          <span className={`num font-semibold ${STATUS_STYLE[state.raceStatus]}`}>{state.raceStatus}</span>
        </Chip>
        <Chip>
          <span className="text-slate-400">경과</span>
          <span className="num font-semibold text-slate-100">{fmtElapsed(state.elapsedMs)}</span>
        </Chip>
        <Chip>
          <span className="text-slate-400">타깃</span>
          <span className="num font-semibold text-slate-100">{fmtInt(state.totalCount)}건</span>
        </Chip>
        {delayOn && (
          <Chip className="border-warning/30 bg-warning/10 text-warning">
            <span aria-hidden>🐢</span> 컨슈머 지연 <span className="num">+{state.consumerDelayMs}ms</span> 적용 중
          </Chip>
        )}
      </div>

      <div className="relative mt-3 flex flex-wrap items-center gap-2 border-t border-line/60 pt-3">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">실무 상황 프리셋</span>
        <button
          type="button"
          disabled={running}
          onClick={async () => {
            await actions.toggleConsumerDelay(false);
            await actions.fireRace();
          }}
          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas/60 px-3 py-1 text-xs font-medium text-slate-300 transition hover:border-line-focus hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span aria-hidden>🛒</span> 선착순 타임세일 (지연 OFF)
        </button>
        <button
          type="button"
          disabled={running}
          onClick={async () => {
            await actions.toggleConsumerDelay(true);
            await actions.fireRace();
          }}
          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas/60 px-3 py-1 text-xs font-medium text-slate-300 transition hover:border-warning/40 hover:text-amber-200 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span aria-hidden>💳</span> PG 결제 API 지연 (+{CONSUMER_DELAY_MS}ms)
        </button>
        <a
          href="#/lab/isolation"
          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas/60 px-3 py-1 text-xs font-medium text-slate-400 transition hover:border-line-focus hover:text-white"
        >
          <span aria-hidden>🛡️</span> 불량 주문 격리 체험 →
        </a>
      </div>
    </section>
  );
}
