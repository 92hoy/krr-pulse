import { RotateCcw, Skull } from 'lucide-react';
import { BROKER_META, BROKER_TONE } from '../../lib/brokers';
import { fmtInt } from '../../lib/format';
import { MECHANISM } from '../../lib/mechanisms';
import { POISON_BAD } from '../../hooks/useBrokerArena';
import { BROKERS, type BrokerId, type DlqLaneState, type ScenarioState } from '../../types/brokerArena';
import { BrokerBadge } from '../icons';
import { LaneHeader, ScenarioControl, phaseOf } from '../ScenarioControl';
import { Button } from '../ui';
import { Term } from '../Term';
import type { GlossaryKey } from '../../content/glossary';

const STATUS: Record<DlqLaneState['status'], { label: string; cls: string; term?: GlossaryKey }> = {
  IDLE: { label: 'IDLE', cls: 'border-line text-slate-400' },
  INJECTING: { label: 'RETRYING', cls: 'border-warning/40 text-warning', term: 'RETRYING' },
  QUARANTINED: { label: 'ISOLATED', cls: 'border-danger/40 text-rose-300', term: 'ISOLATED' },
  REPLAYING: { label: 'REPLAYING', cls: 'border-warning/40 text-warning', term: 'REPLAYING' },
  REPLAYED: { label: 'RECOVERED', cls: 'border-success/40 text-success', term: 'RECOVERED' },
};
const DEAD_LETTER_TERM: Record<BrokerId, GlossaryKey> = { KAFKA: 'DLT', REDIS_STREAMS: 'DLQ', RABBITMQ: 'DLX' };

function IsolationCard({ lane, onOpen }: { lane: DlqLaneState; onOpen: (b: BrokerId) => void }) {
  const b = lane.broker;
  const mech = MECHANISM.isolation[b];
  const { summary } = lane;
  const reasons = summary.reasonBreakdown;
  const reasonTotal = Math.max(1, reasons.NEGATIVE_QUANTITY + reasons.PG_TIMEOUT);
  const st = STATUS[lane.status];
  return (
    <article className="card relative flex flex-col gap-4 overflow-hidden p-5">
      <div className={`absolute inset-x-0 top-0 h-0.5 ${BROKER_TONE[b].bar}`} aria-hidden />
      <LaneHeader
        name={BROKER_META[b].short}
        mechanism={mech.label}
        badge={<BrokerBadge broker={b} />}
        right={
          <span className={`num shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${st.cls}`}>
            {st.term ? <Term k={st.term}>{st.label}</Term> : st.label}
          </span>
        }
      />

      <ol className="space-y-1.5 text-xs text-slate-400">
        {mech.steps!.map((step, i) => (
          <li key={step} className="flex gap-2">
            <span className={`num flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${BROKER_TONE[b].soft} ${BROKER_TONE[b].text}`}>
              {i + 1}
            </span>
            {step}
          </li>
        ))}
      </ol>

      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg border border-line bg-elevated/60 px-2 py-2.5">
          <div className="text-[11px] text-slate-500">정상 처리</div>
          <div className="num text-lg font-semibold text-success">{fmtInt(summary.successCount)}</div>
        </div>
        <div className="rounded-lg border border-line bg-elevated/60 px-2 py-2.5">
          <div className="text-[11px] text-slate-500">재시도 중</div>
          <div className="num text-lg font-semibold text-warning">{fmtInt(summary.retryingCount)}</div>
        </div>
        <div className="rounded-lg border border-line bg-elevated/60 px-2 py-2.5">
          <div className="text-[11px] text-slate-500">
            <Term k="DLQ">격리</Term>
          </div>
          <div className="num text-lg font-semibold text-danger">{fmtInt(summary.dlqCount)}</div>
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex justify-between text-[11px] text-slate-500">
          <span>
            <Term k={DEAD_LETTER_TERM[b]}>격리 위치</Term> · {mech.location}
          </span>
          <span className="num">
            음수 {reasons.NEGATIVE_QUANTITY} · PG {reasons.PG_TIMEOUT}
          </span>
        </div>
        <div className="flex h-2 overflow-hidden rounded-full bg-canvas ring-1 ring-line">
          <div className="bg-danger transition-[width]" style={{ width: `${(reasons.NEGATIVE_QUANTITY / reasonTotal) * 100}%` }} />
          <div className="bg-rabbit transition-[width]" style={{ width: `${(reasons.PG_TIMEOUT / reasonTotal) * 100}%` }} />
        </div>
      </div>

      <p className="text-xs leading-relaxed text-slate-400">{mech.detail}</p>

      {lane.isolatedAfterMs !== null && (
        <p className="num text-xs text-slate-300">⏱ 불량 {POISON_BAD}건 전부 격리까지 {(lane.isolatedAfterMs / 1000).toFixed(2)}s</p>
      )}

      {lane.lastReplay && (
        <p className="text-xs text-success">
          ✓ {fmtInt(lane.lastReplay.recoveredCount)}건 복구
          {lane.lastReplay.stillFailedCount > 0 && <span className="text-warning"> · {lane.lastReplay.stillFailedCount}건 잔류</span>}
        </p>
      )}

      <Button variant="ghost" onClick={() => onOpen(b)} disabled={lane.items.length === 0 && !lane.lastReplay} className="mt-auto">
        격리 내역 보기 <span aria-hidden>→</span>
      </Button>
    </article>
  );
}

export function IsolationComparison({
  dlq,
  onPoison,
  onReplay,
  onOpen,
}: {
  dlq: ScenarioState<DlqLaneState>;
  onPoison: () => void;
  onReplay: () => void;
  onOpen: (b: BrokerId) => void;
}) {
  const phase = phaseOf(BROKERS.map((b) => dlq.lanes[b].status));
  const busy = phase === 'RUNNING';
  const canReplay = !busy && BROKERS.some((b) => dlq.lanes[b].items.length > 0);
  return (
    <>
      <ScenarioControl
        title="장애 격리 컨트롤"
        description="정상 주문 150건과 불량 주문 50건(음수 수량 · PG 타임아웃)을 세 브로커에 똑같이 보냅니다."
        phase={phase}
      >
        <Button variant="primary" onClick={onPoison} disabled={busy} className="px-5">
          <Skull className="h-4 w-4" aria-hidden /> 불량 {POISON_BAD}건 투하
        </Button>
        <Button variant="ghost" onClick={onReplay} disabled={!canReplay}>
          <RotateCcw className="h-4 w-4" aria-hidden /> 격리분 일괄 복구
        </Button>
      </ScenarioControl>
      <div className="grid gap-4 lg:grid-cols-3">
        {BROKERS.map((b) => (
          <IsolationCard key={b} lane={dlq.lanes[b]} onOpen={onOpen} />
        ))}
      </div>
    </>
  );
}
