import { Zap } from 'lucide-react';
import { BROKER_META, BROKER_TONE } from '../../lib/brokers';
import { fmtInt } from '../../lib/format';
import { MECHANISM } from '../../lib/mechanisms';
import { BROKERS, type BrokerId, type ScenarioState, type SpikeLaneState } from '../../types/brokerArena';
import { BrokerBadge } from '../icons';
import { LaneHeader, ScenarioControl, phaseOf } from '../ScenarioControl';
import { Button } from '../ui';
import { Term } from '../Term';

const MEDAL = ['🥇', '🥈', '🥉'];

function retentionText(broker: BrokerId, lane: SpikeLaneState) {
  const p = lane.progress;
  if (!p) return { main: '—', sub: '' };
  if (broker === 'KAFKA') return { main: `${fmtInt(p.retainedCount)}건 보존`, sub: '디스크 로그에 전부 남아 재처리 가능' };
  if (broker === 'REDIS_STREAMS')
    return { main: `${fmtInt(p.retainedCount)} / ${fmtInt(p.maxLen ?? 0)}`, sub: `MAXLEN 초과분 ${fmtInt(p.trimmedCount)}건 트리밍` };
  return { main: `큐 잔량 ${fmtInt(p.retainedCount)}건`, sub: '소비·ACK된 메시지는 즉시 삭제' };
}

function Bar({ label, value, total, cls }: { label: string; value: number; total: number; cls: string }) {
  const pct = total ? (value / total) * 100 : 0;
  return (
    <div>
      <div className="num mb-1 flex justify-between text-[11px] text-slate-500">
        <span className="font-sans">{label}</span>
        <span>{fmtInt(value)}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-canvas ring-1 ring-line">
        <div className={`h-full rounded-full ${cls} transition-[width] duration-75`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function SpikeCard({ lane, rank }: { lane: SpikeLaneState; rank: number | null }) {
  const b = lane.broker;
  const p = lane.progress;
  const tone = BROKER_TONE[b];
  const ret = retentionText(b, lane);
  return (
    <article className="card relative flex flex-col gap-4 overflow-hidden p-5">
      <div className={`absolute inset-x-0 top-0 h-0.5 ${tone.bar}`} aria-hidden />
      <LaneHeader
        name={BROKER_META[b].short}
        mechanism={MECHANISM.spike[b].label}
        badge={<BrokerBadge broker={b} />}
        right={rank !== null ? <span className="text-xl" title={`p99 ${rank + 1}위`}>{MEDAL[rank]}</span> : undefined}
      />
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-lg border border-line bg-elevated/60 p-3">
          <div className="text-[11px] uppercase tracking-wider text-slate-500">평균 지연</div>
          <div className={`num mt-1 text-2xl font-semibold ${tone.text}`}>
            {p ? p.avgLatencyMs.toFixed(2) : '—'}
            <span className="ml-0.5 text-sm text-slate-400">ms</span>
          </div>
        </div>
        <div className="rounded-lg border border-line bg-elevated/60 p-3">
          <div className="text-[11px] uppercase tracking-wider text-slate-500">
            <Term k="P99">p99 지연</Term>
          </div>
          <div className="num mt-1 text-2xl font-semibold text-slate-100">
            {p ? p.p99LatencyMs.toFixed(2) : '—'}
            <span className="ml-0.5 text-sm text-slate-400">ms</span>
          </div>
        </div>
      </div>
      <div className="space-y-2.5">
        <Bar label="발행" value={p?.publishedCount ?? 0} total={p?.count ?? 1} cls="bg-slate-400/70" />
        <Bar label="소비" value={p?.processedCount ?? 0} total={p?.count ?? 1} cls={tone.bg} />
      </div>
      <div className="rounded-lg border border-line bg-elevated/60 px-3 py-2.5">
        <div className="text-[11px] uppercase tracking-wider text-slate-500">버스트 후 보존</div>
        <div className="num mt-0.5 font-semibold text-slate-100">{ret.main}</div>
        {ret.sub && (
          <div className="mt-0.5 text-xs text-slate-400">
            {b === 'REDIS_STREAMS' ? (
              <>
                <Term k="MAXLEN">MAXLEN</Term> {ret.sub.replace('MAXLEN ', '')}
              </>
            ) : b === 'KAFKA' ? (
              <>
                디스크 로그에 전부 남아 <Term k="OFFSET">offset</Term>으로 재처리 가능
              </>
            ) : (
              <>
                소비·<Term k="ACK">ACK</Term>된 메시지는 즉시 삭제
              </>
            )}
          </div>
        )}
      </div>
      <p className="text-xs leading-relaxed text-slate-400">{MECHANISM.spike[b].detail}</p>
      {lane.result && (
        <p className="num mt-auto text-xs text-success">✓ {(lane.result.durationMs / 1000).toFixed(2)}s 만에 소진</p>
      )}
    </article>
  );
}

export function SpikeComparison({ spike, onSpike }: { spike: ScenarioState<SpikeLaneState>; onSpike: () => void }) {
  const phase = phaseOf(BROKERS.map((b) => spike.lanes[b].status));
  const done = BROKERS.every((b) => spike.lanes[b].result);
  const order = done ? [...BROKERS].sort((a, b) => spike.lanes[a].result!.p99LatencyMs - spike.lanes[b].result!.p99LatencyMs) : [];
  return (
    <>
      <ScenarioControl
        title="스파이크 컨트롤"
        description="주문 10,000건을 한꺼번에 세 브로커로 쏟아붓고 지연과 저장 방식의 차이를 봅니다."
        phase={phase}
      >
        <Button variant="primary" onClick={onSpike} disabled={phase === 'RUNNING'} className="px-5">
          <Zap className="h-4 w-4" aria-hidden /> 10,000건 버스트 발사
        </Button>
      </ScenarioControl>
      <div className="grid gap-4 lg:grid-cols-3">
        {BROKERS.map((b) => (
          <SpikeCard key={b} lane={spike.lanes[b]} rank={done ? order.indexOf(b) : null} />
        ))}
      </div>
    </>
  );
}
