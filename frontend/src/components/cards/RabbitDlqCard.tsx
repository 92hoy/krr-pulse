import { fmtInt } from '../../lib/format';
import { RABBIT_BAD } from '../../hooks/useBrokerArena';
import type { RabbitDlqState } from '../../types/brokerArena';
import { Button } from '../ui';
import { CardShell, StatusPill } from './CardShell';

const STATUS: Record<RabbitDlqState['status'], { label: string; tone: 'idle' | 'run' | 'done' | 'warn' }> = {
  IDLE: { label: 'IDLE', tone: 'idle' },
  INJECTING: { label: 'RETRYING', tone: 'run' },
  QUARANTINED: { label: 'QUARANTINED', tone: 'warn' },
  REPLAYING: { label: 'REPLAYING', tone: 'run' },
  REPLAYED: { label: 'RECOVERED', tone: 'done' },
};

export function RabbitDlqCard({
  rabbit,
  onPoison,
  onReplay,
  onOpenDrawer,
}: {
  rabbit: RabbitDlqState;
  onPoison: () => void;
  onReplay: () => void;
  onOpenDrawer: () => void;
}) {
  const busy = rabbit.status === 'INJECTING' || rabbit.status === 'REPLAYING';
  const { summary } = rabbit;
  const st = STATUS[rabbit.status];
  const canReplay = !busy && rabbit.items.length > 0;
  const canOpen = rabbit.items.length > 0 || !!rabbit.lastReplay;
  const reasons = summary.reasonBreakdown;
  const reasonTotal = Math.max(1, reasons.NEGATIVE_QUANTITY + reasons.PG_TIMEOUT);

  return (
    <CardShell
      broker="RABBITMQ"
      title="불량 격리 & 재시도"
      description="음수 수량·PG 타임아웃 주문은 3회 재시도 후 DLX를 거쳐 DLQ로 격리됩니다. 정상 주문 흐름은 막히지 않고, 격리된 메시지는 검사 후 일괄 복구합니다."
      status={<StatusPill label={st.label} tone={st.tone} />}
    >
      <div className="grid grid-cols-2 gap-2">
        <Button variant="rabbit" onClick={onPoison} disabled={busy}>
          <span aria-hidden>☠️</span> 불량 {RABBIT_BAD}건 투하
        </Button>
        <Button variant="ghost" onClick={onReplay} disabled={!canReplay}>
          <span aria-hidden>🔁</span> DLQ 일괄 복구
        </Button>
      </div>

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
          <div className="text-[11px] text-slate-500">DLQ</div>
          <div className="num text-lg font-semibold text-danger">{fmtInt(summary.dlqCount)}</div>
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex justify-between text-[11px] text-slate-500">
          <span>격리 사유</span>
          <span className="num">
            음수 수량 {reasons.NEGATIVE_QUANTITY} · PG 타임아웃 {reasons.PG_TIMEOUT}
          </span>
        </div>
        <div className="flex h-2.5 overflow-hidden rounded-full bg-canvas ring-1 ring-line">
          <div className="bg-danger transition-[width]" style={{ width: `${(reasons.NEGATIVE_QUANTITY / reasonTotal) * 100}%` }} />
          <div className="bg-rabbit transition-[width]" style={{ width: `${(reasons.PG_TIMEOUT / reasonTotal) * 100}%` }} />
        </div>
      </div>

      {rabbit.lastReplay && (
        <p className="text-xs text-success">
          ✓ {fmtInt(rabbit.lastReplay.recoveredCount)}건 복구
          {rabbit.lastReplay.stillFailedCount > 0 && (
            <span className="text-warning"> · {rabbit.lastReplay.stillFailedCount}건 DLQ 잔류 (다시 복구 가능)</span>
          )}
        </p>
      )}

      <Button variant="ghost" onClick={onOpenDrawer} disabled={!canOpen} className="mt-auto">
        상세 내역 보기 <span aria-hidden>→</span>
      </Button>
    </CardShell>
  );
}
