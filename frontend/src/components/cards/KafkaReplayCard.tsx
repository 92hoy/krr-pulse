import { fmtInt } from '../../lib/format';
import { TOTAL_ORDERS } from '../../hooks/useBrokerArena';
import type { KafkaReplayState } from '../../types/brokerArena';
import { Button, Stat } from '../ui';
import { CardShell, StatusPill } from './CardShell';

export function KafkaReplayCard({ kafka, onReplay }: { kafka: KafkaReplayState; onReplay: () => void }) {
  const running = kafka.status === 'RUNNING';
  const logEnd = TOTAL_ORDERS;
  const startPct = (kafka.fromOffset / logEnd) * 100;
  const cursorPct = (Math.min(kafka.currentOffset, logEnd) / logEnd) * 100;
  const pct = kafka.totalCount ? (kafka.processedCount / kafka.totalCount) * 100 : 0;

  return (
    <CardShell
      broker="KAFKA"
      title="로그 영속성 & 재처리"
      description="소비가 끝난 메시지도 커밋 로그에 남습니다. 별도 컨슈머 그룹이 오프셋을 되감아 과거 주문을 다시 읽어도 기존 서비스의 오프셋은 그대로입니다."
      status={
        <StatusPill
          label={kafka.status === 'IDLE' ? 'IDLE' : running ? 'REPLAYING' : 'DONE'}
          tone={kafka.status === 'IDLE' ? 'idle' : running ? 'run' : 'done'}
        />
      }
    >
      <Button variant="kafka" onClick={onReplay} disabled={running}>
        <span aria-hidden>⏪</span> #{fmtInt(kafka.fromOffset)}부터 재처리
      </Button>

      <div>
        <div className="mb-1.5 flex justify-between text-[11px] text-slate-500">
          <span>topic: orders · offset</span>
          <span className="num">
            0 — {fmtInt(logEnd)}
          </span>
        </div>
        <div className="relative h-6 overflow-hidden rounded-md border border-line bg-canvas">
          <div className="absolute inset-y-0 left-0 bg-kafka/15" style={{ width: `${startPct}%` }} />
          <div
            className="absolute inset-y-0 bg-gradient-to-r from-kafka/60 to-kafka transition-[width] duration-75"
            style={{ left: `${startPct}%`, width: `${Math.max(0, cursorPct - startPct)}%` }}
          />
          <div className="absolute inset-y-0 w-0.5 bg-white/70" style={{ left: `${startPct}%` }} aria-hidden />
          <div className="num absolute inset-0 flex items-center justify-between px-2 text-[10px] text-slate-300">
            <span>보존된 로그</span>
            <span>seek → {fmtInt(kafka.fromOffset)}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Stat label="진행" value={`${fmtInt(kafka.processedCount)} / ${fmtInt(kafka.totalCount)}건`} />
        <Stat label="현재 오프셋" value={kafka.status === 'IDLE' ? '—' : fmtInt(kafka.currentOffset)} tone="text-indigo-300" />
      </div>

      <div className="rounded-lg border border-line bg-elevated/60 p-3 text-xs">
        <div className="mb-2 font-medium text-slate-400">컨슈머 그룹 (독립 소비)</div>
        <div className="num space-y-1.5">
          <div className="flex justify-between">
            <span className="text-slate-300">order-service</span>
            <span className="text-slate-400">committed {fmtInt(logEnd)} · 변화 없음</span>
          </div>
          <div className="flex justify-between">
            <span className="text-indigo-300">audit-replay</span>
            <span className="text-slate-200">
              {kafka.status === 'IDLE' ? '대기' : `${fmtInt(kafka.currentOffset)} (${pct.toFixed(0)}%)`}
            </span>
          </div>
        </div>
      </div>

      {kafka.status === 'DONE' && kafka.durationSec !== null && (
        <p className="text-xs text-success">
          ✓ {fmtInt(kafka.totalCount)}건 재처리 완료 ({kafka.durationSec.toFixed(2)}s) · 원본 로그와 커밋은 보존됨
        </p>
      )}
    </CardShell>
  );
}
