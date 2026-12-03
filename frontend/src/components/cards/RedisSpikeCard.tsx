import { fmtInt } from '../../lib/format';
import type { RedisSpikeState } from '../../types/brokerArena';
import { Button } from '../ui';
import { CardShell, StatusPill } from './CardShell';

export function RedisSpikeCard({ redis, onSpike }: { redis: RedisSpikeState; onSpike: () => void }) {
  const running = redis.status === 'RUNNING';
  const fill = redis.maxLen ? (redis.streamLength / redis.maxLen) * 100 : 0;
  const processedPct = redis.count ? (redis.processedCount / redis.count) * 100 : 0;
  const idle = redis.status === 'IDLE';

  return (
    <CardShell
      broker="REDIS_STREAMS"
      title="초저지연 & 메모리 관리"
      description={`${fmtInt(redis.count)}건 버스트를 인메모리 스트림으로 흘려 보내며 서브 밀리초 지연을 확인합니다. MAXLEN이 스트림 길이를 고정해 메모리가 무한히 늘지 않습니다.`}
      status={<StatusPill label={idle ? 'IDLE' : running ? 'BURSTING' : 'DONE'} tone={idle ? 'idle' : running ? 'run' : 'done'} />}
    >
      <Button variant="redis" onClick={onSpike} disabled={running}>
        <span aria-hidden>🔥</span> 초저지연 스파이크 ({fmtInt(redis.count)}건)
      </Button>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-lg border border-line bg-elevated/60 p-3">
          <div className="text-[11px] uppercase tracking-wider text-slate-500">평균 지연</div>
          <div className="num mt-1 text-2xl font-semibold text-emerald-300">
            {idle ? '—' : redis.avgLatencyMs.toFixed(2)}
            <span className="ml-0.5 text-sm text-slate-400">ms</span>
          </div>
        </div>
        <div className="rounded-lg border border-line bg-elevated/60 p-3">
          <div className="text-[11px] uppercase tracking-wider text-slate-500">p99 지연</div>
          <div className="num mt-1 text-2xl font-semibold text-slate-100">
            {idle ? '—' : redis.p99LatencyMs.toFixed(2)}
            <span className="ml-0.5 text-sm text-slate-400">ms</span>
          </div>
        </div>
      </div>

      <div>
        <div className="mb-1.5 flex justify-between text-[11px] text-slate-500">
          <span>XLEN orders:stream</span>
          <span className="num">
            {fmtInt(redis.streamLength)} / MAXLEN {fmtInt(redis.maxLen)}
          </span>
        </div>
        <div className="relative h-2.5 overflow-hidden rounded-full bg-canvas ring-1 ring-line">
          <div
            className={`h-full rounded-full transition-[width] duration-75 ${fill >= 100 ? 'bg-warning' : 'bg-redis'}`}
            style={{ width: `${Math.min(100, fill)}%` }}
          />
        </div>
        <div className="num mt-2 flex justify-between text-xs">
          <span className="text-slate-400">
            소비 {fmtInt(redis.processedCount)} ({processedPct.toFixed(0)}%)
          </span>
          <span className={redis.trimmedCount > 0 ? 'text-warning' : 'text-slate-500'}>
            ✂ 트리밍 {fmtInt(redis.trimmedCount)}건
          </span>
        </div>
      </div>

      {redis.status === 'DONE' && (
        <p className="text-xs text-success">
          ✓ 버스트 소진 완료 · 스트림은 최근 {fmtInt(redis.maxLen)}건만 보존 (오래된 {fmtInt(redis.trimmedCount)}건 트리밍)
        </p>
      )}
    </CardShell>
  );
}
