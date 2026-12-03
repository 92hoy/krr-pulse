import { fmtElapsed, fmtInt } from '../lib/format';
import { CONSUMER_DELAY_MS, type ArenaActions } from '../hooks/useBrokerArena';
import type { ArenaState } from '../types/brokerArena';
import { Button, Chip } from './ui';

const STATUS_STYLE = {
  READY: 'text-slate-300',
  RUNNING: 'text-warning',
  FINISHED: 'text-success',
} as const;

function ModeBadge({ state }: { state: ArenaState }) {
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
    <header className="card relative overflow-hidden p-5 sm:p-6">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 right-0 h-48 w-2/3 bg-[radial-gradient(closest-side,rgb(99_102_241/0.18),transparent),radial-gradient(closest-side,rgb(16_185_129/0.12),transparent)] blur-2xl"
      />
      <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3.5">
          <img src="/favicon.svg" alt="" className="h-11 w-11 rounded-xl ring-1 ring-line" />
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
              KRR Pulse <span className="font-medium text-slate-400">관제실</span>
            </h1>
            <p className="mt-0.5 text-sm text-slate-400">
              <span className="text-kafka">Kafka</span> · <span className="text-redis">Redis Streams</span> ·{' '}
              <span className="text-rabbit">RabbitMQ</span> 실시간 비교 레이스 & 장애·복구 플레이그라운드
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Button variant="primary" onClick={actions.fireRace} disabled={running} className="px-5">
            <span aria-hidden>⚡</span> 동시 주문 {fmtInt(state.totalCount)}건 발사
          </Button>
          <Button
            variant="toggle"
            aria-pressed={delayOn}
            onClick={() => actions.toggleConsumerDelay(!delayOn)}
            disabled={running}
            title="모든 컨슈머에 메시지당 처리 지연을 인가해 백로그가 쌓이는 모습을 관찰합니다"
          >
            <span aria-hidden>🐢</span> 컨슈머 지연 +{CONSUMER_DELAY_MS}ms
            <span className="num text-[11px] opacity-70">{delayOn ? 'ON' : 'OFF'}</span>
          </Button>
          <Button variant="ghost" onClick={actions.reset}>
            <span aria-hidden>🔄</span> 리셋
          </Button>
        </div>
      </div>

      <div className="relative mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4">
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

      {state.notice && (
        <div
          role="status"
          className="relative mt-4 flex items-start justify-between gap-3 rounded-xl border border-warning/30 bg-warning/10 px-4 py-2.5 text-sm text-amber-100"
        >
          <span>⚠️ {state.notice}</span>
          <button className="text-amber-200/80 hover:text-white" onClick={actions.dismissNotice} aria-label="알림 닫기">
            ✕
          </button>
        </div>
      )}
    </header>
  );
}
