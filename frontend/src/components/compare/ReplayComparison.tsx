import { History } from 'lucide-react';
import { BROKER_META, BROKER_TONE } from '../../lib/brokers';
import { fmtInt } from '../../lib/format';
import { MECHANISM } from '../../lib/mechanisms';
import { BROKERS, type ReplayLaneState, type ScenarioState } from '../../types/brokerArena';
import { BrokerBadge } from '../icons';
import { LaneHeader, ScenarioControl, phaseOf } from '../ScenarioControl';
import { Button } from '../ui';
import { Term } from '../Term';

const HATCH = 'bg-[repeating-linear-gradient(135deg,rgb(244_63_94/0.28)_0_5px,transparent_5px_11px)]';

function Outcome({ lane }: { lane: ReplayLaneState }) {
  if (!lane.result) return null;
  const { processedCount, totalCount } = lane.result;
  const [label, cls] =
    processedCount >= totalCount && totalCount > 0
      ? ['전체 재처리', 'border-success/40 bg-success/10 text-success']
      : processedCount > 0
        ? ['일부만 가능', 'border-warning/40 bg-warning/10 text-warning']
        : ['재처리 불가', 'border-danger/40 bg-danger/10 text-rose-300'];
  return <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${cls}`}>{label}</span>;
}

function ReplayLane({ lane }: { lane: ReplayLaneState }) {
  const meta = BROKER_META[lane.broker];
  const tone = BROKER_TONE[lane.broker];
  const p = lane.progress;
  const total = p?.totalCount ?? 2000;
  const available = p?.availableCount ?? total;
  const processed = p?.processedCount ?? 0;
  const unavailable = Math.max(0, total - available);
  const lostPct = (unavailable / total) * 100;
  const donePct = (processed / total) * 100;

  return (
    <div className="py-4">
      <LaneHeader
        name={meta.short}
        mechanism={MECHANISM.replay[lane.broker].label}
        badge={<BrokerBadge broker={lane.broker} />}
        right={<Outcome lane={lane} />}
      />
      <div className="relative mt-3 h-7 overflow-hidden rounded-lg border border-line bg-canvas" aria-hidden>
        {p && unavailable > 0 && (
          <div className={`absolute inset-y-0 left-0 ${HATCH}`} style={{ width: `${lostPct}%` }} />
        )}
        <div
          className={`absolute inset-y-0 rounded-md ${tone.bar} transition-[width] duration-75 ease-linear`}
          style={{ left: `${lostPct}%`, width: `${donePct}%` }}
        />
        <div className="num absolute inset-0 flex items-center justify-between px-2.5 text-[11px] text-slate-200">
          <span>{p && unavailable > 0 ? `#0–${fmtInt(unavailable - 1)} 없음` : 'offset 0'}</span>
          <span>{fmtInt(total)}</span>
        </div>
      </div>
      <div className="num mt-2.5 grid grid-cols-3 gap-3 text-sm">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-500">재처리</div>
          <div className="font-semibold text-slate-100">
            {fmtInt(processed)}
            <span className="text-slate-500">/{fmtInt(total)}</span>
          </div>
        </div>
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-500">읽기 불가</div>
          <div className={`font-semibold ${unavailable > 0 && p ? 'text-rose-300' : 'text-slate-100'}`}>{p ? fmtInt(unavailable) : '—'}</div>
        </div>
        <div className="text-right">
          <div className="text-[11px] uppercase tracking-wider text-slate-500">소요</div>
          <div className="font-semibold text-slate-100">{lane.result ? `${lane.result.durationSec.toFixed(2)}s` : '—'}</div>
        </div>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-slate-400">{lane.result?.note ?? MECHANISM.replay[lane.broker].detail}</p>
    </div>
  );
}

export function ReplayComparison({ replay, onReplay }: { replay: ScenarioState<ReplayLaneState>; onReplay: () => void }) {
  const phase = phaseOf(BROKERS.map((b) => replay.lanes[b].status));
  return (
    <>
      <ScenarioControl
        title="재처리 컨트롤"
        description={
          <>
            레이스로 이미 소비한 주문 2,000건을 <Term k="OFFSET">offset</Term> #0부터 다시 읽도록 세 브로커에 요청합니다.
          </>
        }
        phase={phase}
      >
        <Button variant="primary" onClick={onReplay} disabled={phase === 'RUNNING'} className="px-5">
          <History className="h-4 w-4" aria-hidden /> 소비 끝난 2,000건 다시 읽기
        </Button>
      </ScenarioControl>
      <section className="card p-4 sm:p-6" aria-label="재처리 비교">
        <div className="divide-y divide-line">
          {BROKERS.map((b) => (
            <ReplayLane key={b} lane={replay.lanes[b]} />
          ))}
        </div>
      </section>
    </>
  );
}
