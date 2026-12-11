import { Bot, Coins, Database, ShieldAlert, ShieldCheck, Timer } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Grounding, Recommendation, Telemetry } from '../../lib/aiClient';
import { BROKER_TONE } from '../../lib/brokers';
import type { BrokerId } from '../../types/brokerArena';
import { BrokerLogo } from '../icons';
import { InfoTip, Tooltip } from '../Term';

const FACT_BROKER: Record<string, BrokerId | null> = {
  'Apache Kafka': 'KAFKA',
  'Redis Streams': 'REDIS_STREAMS',
  RabbitMQ: 'RABBITMQ',
  all: null,
};

const secs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`);
const num = (n: number) => n.toLocaleString('ko-KR');

function Pill({ children, tone = 'border-line bg-elevated/70 text-slate-300' }: { children: ReactNode; tone?: string }) {
  return <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] ${tone}`}>{children}</span>;
}

/** "근거 검증" badge: green when every number checks out, amber with the flagged numbers otherwise. */
export function GroundingBadge({ grounding, kind }: { grounding: Grounding; kind: 'recommend' | 'diagnose' }) {
  const ok = grounding.status === 'verified';
  const cited =
    kind === 'diagnose' && grounding.totalInputs
      ? `입력 수치 ${grounding.citedFacts}/${grounding.totalInputs}개 인용`
      : `실측 근거 ${grounding.citedFacts}개 인용`;
  return (
    <Tooltip
      bare
      title={ok ? '근거 검증 통과' : '근거 확인 필요'}
      width={300}
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
        ok ? 'border-success/40 bg-success/10 text-emerald-200' : 'border-warning/50 bg-warning/10 text-amber-200'
      }`}
      content={
        <div className="space-y-1.5">
          <p>
            서버가 답변 속 &lsquo;숫자 + 단위&rsquo; {grounding.checkedClaims}개를 모델에 준 데이터(실측 벤치마크 · 입력값)와 대조했습니다.
            설정값(<code className="num">acks=all</code> 같은 코드 표기)은 제안이므로 제외합니다.
          </p>
          {ok ? (
            <p className="text-emerald-200">데이터에 없는 수치는 발견되지 않았습니다.</p>
          ) : (
            <>
              <p className="text-amber-200">데이터에서 찾을 수 없는 수치: 재생성 후에도 남아 표시하며, 캐시에 저장하지 않습니다.</p>
              <ul className="num list-disc pl-4 text-amber-100">
                {grounding.ungrounded.map((u, i) => (
                  <li key={i}>{u.text}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      }
    >
      {ok ? <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> : <ShieldAlert className="h-3.5 w-3.5" aria-hidden />}
      {ok ? '근거 검증 통과' : `근거 확인 필요 ${grounding.ungrounded.length}`}
      <span className="hidden text-slate-400 sm:inline">· {cited}</span>
    </Tooltip>
  );
}

/** Compact one-line request detail: latency · tokens · cache · model, with the full breakdown in a tooltip. */
export function TelemetryStrip({ telemetry, grounding, kind }: { telemetry: Telemetry; grounding?: Grounding | null; kind: 'recommend' | 'diagnose' }) {
  const t = telemetry;
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="AI 요청 상세">
      {grounding && <GroundingBadge grounding={grounding} kind={kind} />}
      <Pill>
        <Timer className="h-3 w-3 text-slate-500" aria-hidden />
        <span className="num">{secs(t.latencyMs)}</span>
        {t.ttftMs !== null && <span className="num text-slate-500">· 첫 토큰 {secs(t.ttftMs)}</span>}
      </Pill>
      <Pill>
        <Coins className="h-3 w-3 text-slate-500" aria-hidden />
        <span className="num">{t.tokens ? `${num(t.tokens.total)} tok` : '0 tok'}</span>
      </Pill>
      <Pill tone={t.cache === 'HIT' ? 'border-warning/50 bg-warning/10 text-amber-200' : 'border-line bg-elevated/70 text-slate-300'}>
        <Database className="h-3 w-3" aria-hidden />
        <span className="num">cache {t.cache}</span>
      </Pill>
      <Pill>
        <Bot className="h-3 w-3 text-indigo-300" aria-hidden />
        <span className="num">{t.model ?? '—'}</span>
        {t.fallbackUsed && <span className="text-amber-200">· fallback</span>}
      </Pill>
      <InfoTip label="요청 상세 (관측성)" width={300}>
        <dl className="num grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px]">
          <dt className="text-slate-500">request id</dt>
          <dd className="text-slate-200">{t.requestId}</dd>
          <dt className="text-slate-500">Worker 총 지연</dt>
          <dd className="text-slate-200">{num(t.latencyMs)} ms</dd>
          <dt className="text-slate-500">LLM 대기</dt>
          <dd className="text-slate-200">{t.llmMs === null ? '— (캐시)' : `${num(t.llmMs)} ms`}</dd>
          {t.ttftMs !== null && (
            <>
              <dt className="text-slate-500">첫 토큰(TTFT)</dt>
              <dd className="text-slate-200">{num(t.ttftMs)} ms</dd>
            </>
          )}
          <dt className="text-slate-500">토큰 in / out</dt>
          <dd className="text-slate-200">
            {t.tokens ? `${num(t.tokens.input)} / ${num(t.tokens.output)}${t.tokens.thinking ? ` (+thinking ${num(t.tokens.thinking)})` : ''}` : '— (캐시 응답은 호출 없음)'}
          </dd>
          <dt className="text-slate-500">시도</dt>
          <dd className="text-slate-200">
            {t.attempts.length
              ? t.attempts.map((a) => `${a.model} ${a.outcome === 'ok' ? '✓' : a.outcome === 'ungrounded' ? '↻ 근거 미달' : `✕ ${a.status ?? ''}`}`).join(' → ')
              : '없음 (캐시)'}
          </dd>
        </dl>
        <p className="mt-2 font-sans text-slate-400">같은 값이 Workers Logs에 <code className="num">ai_call</code> JSON 한 줄과 <code className="num">Server-Timing</code> 헤더로도 남습니다.</p>
      </InfoTip>
    </div>
  );
}

/** Cited benchmark facts. The number shown is the server's own value for the cited id. */
export function EvidenceList({ evidence }: { evidence: Recommendation['evidence'] }) {
  if (!evidence?.length) return null;
  return (
    <div className="mt-4">
      <h3 className="flex items-center gap-1 text-xs font-semibold text-slate-400">
        실측 근거
        <InfoTip label="실측 근거란?">
          모델은 실측 벤치마크 표의 항목 id만 고르고, 화면의 수치는 서버가 표에서 그대로 채웁니다. 그래서 이 칸의 숫자는 모델이 지어낼 수 없습니다. 출처: load-test/RESULTS.md
        </InfoTip>
      </h3>
      <ul className="mt-2 grid gap-2 sm:grid-cols-2">
        {evidence.map((e) => {
          const b = FACT_BROKER[e.fact.broker];
          return (
            <li key={e.factId} className="rounded-lg border border-line bg-elevated/50 px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className={`inline-flex min-w-0 items-center gap-1.5 text-[11px] font-medium ${b ? BROKER_TONE[b].text : 'text-slate-300'}`}>
                  {b && <BrokerLogo broker={b} className="h-3.5 w-3.5 shrink-0" />}
                  <span className="truncate">{e.fact.label}</span>
                </span>
                <Tooltip bare title={e.fact.label} content={<>출처: {e.fact.source}<br />id: <code className="num">{e.factId}</code></>} className="num shrink-0 text-sm font-bold text-white">
                  {e.fact.value.toLocaleString('ko-KR')}
                  <span className="ml-0.5 text-[11px] font-medium text-slate-400">{e.fact.unit}</span>
                </Tooltip>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">{e.claim}</p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
