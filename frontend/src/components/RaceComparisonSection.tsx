import { useState } from 'react';
import { BROKER_META, BROKER_TONE } from '../lib/brokers';
import { BrokerBadge, BrokerLogo } from './icons';
import { Term } from './Term';
import type { GlossaryKey } from '../content/glossary';
import { fmtInt, fmtSec } from '../lib/format';
import { BROKERS, type ArenaState, type BrokerId, type FeedItem, type LaneState } from '../types/brokerArena';

const MEDAL = ['🥇', '🥈', '🥉'];
const BACKLOG_TERM: Record<BrokerId, GlossaryKey> = { KAFKA: 'LAG', REDIS_STREAMS: 'PEL', RABBITMQ: 'QUEUE' };

function RaceLane({ lane, running }: { lane: LaneState; running: boolean }) {
  const meta = BROKER_META[lane.broker];
  const tone = BROKER_TONE[lane.broker];
  const done = !!lane.result;
  const pct = Math.min(100, lane.progressPercent);

  return (
    <div className="grid grid-cols-1 items-center gap-x-5 gap-y-2 py-3.5 md:grid-cols-[11rem_1fr_17rem]">
      <div className="flex items-center gap-2.5">
        <BrokerBadge broker={lane.broker} size="sm" />
        <div className="min-w-0">
          <div className="font-semibold text-slate-100">{meta.short}</div>
          <div className="truncate text-xs text-slate-500">{meta.tagline}</div>
        </div>
      </div>

      <div
        className="relative h-7 overflow-hidden rounded-lg border border-line bg-canvas"
        role="progressbar"
        aria-label={`${meta.short} 처리 진행률`}
        aria-valuenow={Math.round(pct)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        {[25, 50, 75].map((m) => (
          <span key={m} className="absolute inset-y-0 w-px bg-white/10" style={{ left: `${m}%` }} aria-hidden />
        ))}
        <div
          className={`relative h-full rounded-md ${tone.bar} transition-[width] duration-100 ease-linear`}
          style={{ width: `${pct}%` }}
        >
          {running && !done && pct > 0 && <div className="bar-shimmer absolute inset-0 rounded-md" />}
        </div>
        <span className="num absolute inset-y-0 right-2 flex items-center text-xs font-semibold text-white/90 drop-shadow">
          {done ? `${MEDAL[lane.result!.rank - 1] ?? ''} ${fmtSec(lane.result!.durationSec * 1000)}` : `${pct.toFixed(1)}%`}
        </span>
      </div>

      <div className="num grid grid-cols-3 gap-3 whitespace-nowrap text-right text-sm">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-500">처리</div>
          <div className="font-semibold text-slate-100">
            {fmtInt(lane.processedCount)}
            <span className="text-slate-500">/{fmtInt(lane.totalCount)}</span>
          </div>
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-500">
            <Term k={done ? 'AVG_TPS' : 'TPS'}>{done ? 'Avg TPS' : 'TPS'}</Term>
          </div>
          <div className={`font-semibold ${tone.text}`}>{fmtInt(lane.currentTps)}</div>
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-500">
            <Term k={BACKLOG_TERM[lane.broker]}>{meta.backlogShort}</Term>
          </div>
          <div className={`font-semibold ${lane.backlogCount > 300 ? 'text-warning' : 'text-slate-100'}`}>
            {done ? '🏁' : fmtInt(lane.backlogCount)}
          </div>
        </div>
      </div>
    </div>
  );
}

function MilestoneFeed({ feed }: { feed: FeedItem[] }) {
  const [frozen, setFrozen] = useState<FeedItem[] | null>(null);
  const shown = frozen ?? feed;
  const pending = frozen ? feed.filter((f) => !frozen.some((x) => x.id === f.id)).length : 0;

  return (
    <div
      className="rounded-xl border border-line bg-elevated/60 p-4"
      onMouseEnter={() => setFrozen(feed)}
      onMouseLeave={() => setFrozen(null)}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="text-sm font-semibold text-slate-200">실시간 마일스톤 피드</h3>
        <span className="text-xs text-slate-500">
          {frozen ? (
            <span className="text-warning">⏸ 일시정지{pending > 0 && ` · 새 이벤트 ${pending}건`}</span>
          ) : (
            '25 · 50 · 75% · 완주만 기록 (최대 8건)'
          )}
        </span>
      </div>
      {shown.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">레이스를 시작하면 마일스톤이 여기에 기록됩니다.</p>
      ) : (
        <ul className="space-y-1.5" aria-live="polite">
          {shown.map((item) => (
            <li
              key={item.id}
              className={`flex animate-feed-in items-center gap-3 rounded-lg px-2.5 py-1.5 text-sm ${
                item.kind === 'FINISH' ? `${BROKER_TONE[item.broker].soft}` : ''
              }`}
            >
              <BrokerLogo broker={item.broker} className="h-3.5 w-3.5" />
              <span className="num w-14 shrink-0 text-xs text-slate-500">{fmtSec(item.elapsedMs)}</span>
              <span className={item.kind === 'FINISH' ? 'font-semibold text-slate-100' : 'text-slate-300'}>
                {item.kind === 'FINISH' && '🏁 '}
                {item.message}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ResultBoard({ state }: { state: ArenaState }) {
  const results = BROKERS.map((b) => state.lanes[b].result)
    .filter((r): r is NonNullable<typeof r> => !!r)
    .sort((a, b) => a.rank - b.rank);

  return (
    <div className="rounded-xl border border-line bg-elevated/60 p-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-200">완주 결과</h3>
        {state.consumerDelayMs > 0 && <span className="text-xs text-warning">🐢 +{state.consumerDelayMs}ms</span>}
      </div>
      {results.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">완주한 브로커가 순위대로 표시됩니다.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500">
              <th className="pb-2 font-medium">순위</th>
              <th className="pb-2 font-medium">브로커</th>
              <th className="pb-2 text-right font-medium">완주</th>
              <th className="pb-2 text-right font-medium">
                <Term k="AVG_TPS">Avg TPS</Term>
              </th>
              <th className="pb-2 text-right font-medium">
                <Term k="P95">p95</Term>
              </th>
            </tr>
          </thead>
          <tbody className="num">
            {results.map((r) => (
              <tr key={r.broker} className="animate-feed-in border-t border-line">
                <td className="py-2">{MEDAL[r.rank - 1] ?? r.rank}</td>
                <td className={`py-2 font-sans font-semibold ${BROKER_TONE[r.broker].text}`}>{BROKER_META[r.broker].short}</td>
                <td className="py-2 text-right text-slate-100">{r.durationSec.toFixed(2)}s</td>
                <td className="py-2 text-right text-slate-100">{fmtInt(r.avgTps)}</td>
                <td className="py-2 text-right text-slate-300">{r.p95LatencyMs.toFixed(1)}ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function RaceComparisonSection({ state }: { state: ArenaState }) {
  const running = state.raceStatus === 'RUNNING';
  return (
    <section id="race-board" className="card scroll-mt-32 p-4 sm:p-6" aria-labelledby="race-title">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="race-title" className="text-lg font-semibold text-white">
            메인 레이스 비교
          </h2>
          <p className="hidden text-sm text-slate-400 sm:block">
            같은 2,000건 주문을 세 브로커에 동시에 발행하고, 컨슈머가 모두 소진할 때까지의 처리량과 백로그를 비교합니다.
          </p>
        </div>
        <span className="text-xs text-slate-500">
          용어: <Term k="BACKLOG">백로그</Term> · <Term k="LAG">Lag</Term> · <Term k="PEL">PEL</Term> · <Term k="QUEUE">Q</Term> · <Term k="TPS">TPS</Term>
        </span>
      </div>

      <div className="mt-3 divide-y divide-line">
        {BROKERS.map((b) => (
          <RaceLane key={b} lane={state.lanes[b]} running={running} />
        ))}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <MilestoneFeed feed={state.feed} />
        </div>
        <div className="lg:col-span-2">
          <ResultBoard state={state} />
        </div>
      </div>

      {state.mode === 'DEMO' && (
        <p className="mt-4 text-xs text-slate-500">
          ℹ️ DEMO 모드의 수치는 브로커별 특성을 표현한 시뮬레이션 프로파일이며 실측값이 아닙니다. 로컬 Docker + k6 실측 결과는 개요의
          'k6 실측 · 비교표' 탭에서 볼 수 있습니다.
        </p>
      )}
    </section>
  );
}
