import {
  Activity,
  AlertTriangle,
  Bot,
  Gauge,
  Loader2,
  MessageSquareText,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Zap,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { BrokerLogo } from '../components/icons';
import { MarkdownLite } from '../components/ai/MarkdownLite';
import { GroundingBadge, TelemetryStrip } from '../components/ai/AiInsights';
import { ConsultChatPanel, type ChatEntry } from '../components/ai/ConsultChatPanel';
import { RecommendationCard } from '../components/ai/RecommendationCard';
import { InfoTip } from '../components/Term';
import { AiPipeline } from '../components/ai/AiPipeline';
import { SectionNav } from '../components/SectionNav';
import { AI_EVAL } from '../content/aiEval';
import { BROKER_META, BROKER_TONE } from '../lib/brokers';
import {
  AI_DAILY_LIMIT,
  AiRequestError,
  fetchQuota,
  requestConsultation,
  requestRecommendation,
  streamDiagnosis,
  type AiMeta,
  type BrokerMetric,
  type ConsultMessage,
  type ConsultResult,
  type EstimatedWorkload,
  type Grounding,
  type Telemetry,
  type LossTolerance,
  type OpsOverhead,
  type RecommendInput,
  type RecommendResult,
} from '../lib/aiClient';
import { DEFAULT_PAYLOAD_BYTES, snapshotToDiagnoseInput, type BenchmarkSnapshot } from '../lib/benchmarkSnapshot';
import { BROKERS, type BrokerId } from '../types/brokerArena';
import { PageIntro } from './ExperimentLayout';

const EMPTY_META: AiMeta = { cached: null, model: null, remaining: null, limit: AI_DAILY_LIMIT };

// ───────────────────────────── Status badges ─────────────────────────────

function StatusBadges({ meta }: { meta: AiMeta }) {
  const cacheBadge =
    meta.cached === true ? (
      <span className="inline-flex items-center gap-1 rounded-full border border-warning/50 bg-warning/15 px-2.5 py-1 text-xs font-semibold text-amber-200 shadow-[0_0_18px_-4px_var(--color-warning)]">
        <Zap className="h-3.5 w-3.5 fill-current" aria-hidden /> Cached
      </span>
    ) : (
      <span className="inline-flex items-center gap-1 rounded-full border border-redis/40 bg-redis/10 px-2.5 py-1 text-xs font-semibold text-emerald-200">
        <span className={`h-1.5 w-1.5 rounded-full bg-redis ${meta.cached === false ? 'animate-pulse-dot' : 'opacity-50'}`} aria-hidden />
        Live
      </span>
    );
  const remaining = meta.remaining;
  const pct = remaining !== null && meta.limit > 0 ? Math.max(0, Math.min(100, Math.round((remaining / meta.limit) * 100))) : 100;
  const exhausted = remaining !== null && remaining <= 0;
  const low = remaining !== null && remaining <= 3;

  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="AI 응답 상태">
      {cacheBadge}
      <span className="inline-flex items-center gap-1 rounded-full border border-line bg-elevated px-2.5 py-1 text-xs text-slate-300">
        <Bot className="h-3.5 w-3.5 text-indigo-300" aria-hidden />
        <span className="text-slate-500">Model:</span>
        <span className="num font-semibold text-slate-100">{meta.model ?? '—'}</span>
      </span>
      <span
        className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs ${
          exhausted
            ? 'border-danger/50 bg-danger/15 text-rose-200'
            : low
              ? 'border-warning/40 bg-warning/10 text-amber-100'
              : 'border-line bg-elevated text-slate-300'
        }`}
      >
        <span className="text-slate-400">일일 AI 한도</span>
        <span className="num font-semibold text-white">
          {remaining ?? '—'}/{meta.limit}회
        </span>
        <span className="hidden h-1.5 w-12 overflow-hidden rounded-full bg-canvas/80 sm:inline-block" aria-hidden>
          <span
            className={`block h-full rounded-full transition-all ${
              exhausted ? 'bg-danger' : low ? 'bg-warning' : 'bg-emerald-400'
            }`}
            style={{ width: `${pct}%` }}
          />
        </span>
        <InfoTip label="일일 AI 쿼터 안내" width={300}>
          <p>
            IP당 하루 최대 <strong className="text-white">{meta.limit}회</strong>까지 LLM을 호출할 수 있으며, 매일 UTC 00:00(한국시간 오전 9시)에 초기화됩니다.
          </p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            <li>조건 추천 · 대화로 상담 · 병목 진단이 한도를 공유합니다.</li>
            <li>동일 입력 24시간 캐시 응답과 무관한 질문 0토큰 사전 차단은 횟수를 차감하지 않습니다.</li>
          </ul>
        </InfoTip>
      </span>
    </div>
  );
}

// ───────────────────────────── Small form bits ─────────────────────────────

function Segmented<T extends string | boolean>({
  label,
  value,
  onChange,
  options,
  info,
}: {
  label: string;
  /** Short explanation shown in an ⓘ tooltip next to the label. */
  info?: ReactNode;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; hint?: string }[];
}) {
  return (
    <fieldset>
      <legend className="flex items-center gap-1 text-xs font-medium text-slate-400">
        {label}
        {info && <InfoTip label={label}>{info}</InfoTip>}
      </legend>
      <div className="mt-2 grid grid-cols-3 gap-1.5">
        {options.map((o) => {
          const active = o.value === value;
          return (
            <button
              key={String(o.value)}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(o.value)}
              className={`rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                active
                  ? 'border-line-focus bg-elevated text-white shadow-sm'
                  : 'border-line bg-canvas/50 text-slate-400 hover:border-line-focus/60 hover:text-slate-200'
              }`}
            >
              <span className="block font-medium">{o.label}</span>
              {o.hint && <span className="mt-0.5 block text-[10px] text-slate-500">{o.hint}</span>}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm text-rose-200">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </div>
  );
}

const TPS_PRESETS = [500, 5_000, 50_000, 500_000];

// ───────────────────────────── Section A: recommender ─────────────────────────────

type RecommenderMode = 'form' | 'chat';

function newMsgId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
}

function RecommenderSection({ meta, onMeta }: { meta: AiMeta; onMeta: (m: AiMeta) => void }) {
  const [mode, setMode] = useState<RecommenderMode>('form');

  // Form mode state
  const [input, setInput] = useState<RecommendInput>({
    expectedTps: 5_000,
    strictOrdering: true,
    messageLossTolerance: 'none',
    opsOverhead: 'moderate',
  });
  const [formLoading, setFormLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formResult, setFormResult] = useState<RecommendResult | null>(null);

  // Chat mode state
  const [chatEntries, setChatEntries] = useState<ChatEntry[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [consultResult, setConsultResult] = useState<ConsultResult | null>(null);

  const resultRef = useRef<HTMLDivElement>(null);
  const quotaExhausted = meta.remaining !== null && meta.remaining <= 0;
  const remaining = meta.remaining;

  const scrollResultIfNarrow = () => {
    if (window.matchMedia('(max-width: 1023px)').matches) {
      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  };

  const runForm = async () => {
    setFormLoading(true);
    setFormError(null);
    try {
      const { result: r, meta: nextMeta } = await requestRecommendation(input);
      setFormResult(r);
      onMeta(nextMeta);
      scrollResultIfNarrow();
    } catch (e) {
      if (e instanceof AiRequestError && e.remaining !== null) onMeta({ ...EMPTY_META, remaining: e.remaining });
      setFormError(e instanceof Error ? e.message : '알 수 없는 오류가 발생했습니다.');
    } finally {
      setFormLoading(false);
    }
  };

  const sendConsult = async (text: string, forceRecommend = false) => {
    const trimmed = text.trim();
    if (!trimmed || chatLoading) return;
    const prevEntries = chatEntries;
    const userEntry: ChatEntry = { id: newMsgId(), role: 'user', content: trimmed };
    const nextEntries = [...prevEntries, userEntry];
    const apiMessages: ConsultMessage[] = nextEntries.map((e) => ({ role: e.role, content: e.content }));

    setChatEntries(nextEntries);
    setChatError(null);
    setChatLoading(true);

    try {
      const { result: r, meta: nextMeta } = await requestConsultation(apiMessages, { forceRecommend });
      onMeta(nextMeta);
      const assistantEntry: ChatEntry = {
        id: newMsgId(),
        role: 'assistant',
        content: r.reply,
        status: r.status,
        blockedByGuard: r.blockedByGuard,
        followUpQuestions: r.followUpQuestions,
        quickReplies: r.quickReplies,
      };
      setChatEntries([...nextEntries, assistantEntry]);
      if (r.status === 'recommend' && r.recommendation) {
        setConsultResult(r);
        scrollResultIfNarrow();
      }
    } catch (e) {
      if (e instanceof AiRequestError && e.remaining !== null) onMeta({ ...EMPTY_META, remaining: e.remaining });
      setChatEntries(prevEntries);
      setChatError(e instanceof Error ? e.message : '상담 요청 중 오류가 발생했습니다.');
    } finally {
      setChatLoading(false);
    }
  };

  const resetChat = () => {
    setChatEntries([]);
    setChatError(null);
    setConsultResult(null);
  };

  const applyWorkloadToForm = (w: EstimatedWorkload) => {
    setInput({
      expectedTps: w.expectedTps,
      strictOrdering: w.strictOrdering,
      messageLossTolerance: w.messageLossTolerance,
      opsOverhead: w.opsOverhead,
    });
    setMode('form');
  };

  const activeLoading = mode === 'form' ? formLoading : chatLoading;
  const activeRec = mode === 'form' ? formResult?.recommendation : consultResult?.recommendation;
  const activeGrounding = mode === 'form' ? formResult?.grounding : consultResult?.grounding;
  const activeTelemetry = mode === 'form' ? formResult?.telemetry : consultResult?.telemetry;
  const activeWorkload = mode === 'chat' ? consultResult?.estimatedWorkload : null;

  return (
    <section id="ai-rec" className="card scroll-mt-32 p-5 sm:p-6" aria-labelledby="ai-rec-title">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-elevated text-indigo-300">
            <Sparkles className="h-4 w-4" aria-hidden />
          </span>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Section A</div>
            <h2 id="ai-rec-title" className="text-lg font-semibold text-white">
              워크로드 맞춤 브로커 추천기
            </h2>
            <div className="mt-0.5 flex flex-wrap items-center gap-1 text-xs leading-relaxed text-slate-400">
              {mode === 'form'
                ? '조건 4가지로 브로커 1개와 실측 근거를 받습니다.'
                : '서비스 규모를 자연어로 말하면 조건을 추정해 브로커를 추천합니다.'}
              <InfoTip label="추천은 이렇게 만들어집니다" width={300}>
                <ol className="list-decimal space-y-1 pl-4">
                  <li>Gemini가 JSON 스키마로 강제된 형식으로 1개 브로커를 고릅니다.</li>
                  <li>판단 근거로 실측 벤치마크 표의 항목 id를 2개 이상 인용해야 하며, 서버가 Zod로 형식을 검증합니다.</li>
                  <li>답변 속 수치가 데이터에 없으면 다른 모델로 한 번 재생성하고, 그래도 남으면 경고와 함께 보여 줍니다.</li>
                  <li>대화 모드에서는 무관한 질문을 0토큰으로 사전 차단하며, 검증을 통과한 답만 24시간 캐시됩니다.</li>
                </ol>
              </InfoTip>
            </div>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="브로커 추천 입력 방식"
          className="inline-grid grid-cols-2 gap-1 self-start rounded-xl border border-line bg-canvas/70 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'form'}
            onClick={() => setMode('form')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              mode === 'form' ? 'bg-elevated text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden />
            조건 직접 입력
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'chat'}
            onClick={() => setMode('chat')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              mode === 'chat' ? 'bg-elevated text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <MessageSquareText className="h-3.5 w-3.5 text-indigo-300" aria-hidden />
            대화로 상담 (AI)
            <span className="rounded-full border border-indigo-400/30 bg-indigo-500/15 px-1.5 py-0.5 text-[10px] leading-none text-indigo-200">
              입문
            </span>
          </button>
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-5">
        <div className="flex flex-col gap-4 lg:col-span-2">
          {mode === 'form' ? (
            <>
              <div>
                <div className="flex items-center gap-1">
                  <label htmlFor="ai-tps" className="text-xs font-medium text-slate-400">
                    예상 TPS (초당 메시지)
                  </label>
                  <InfoTip label="예상 TPS">
                    피크 시간에 1초 동안 들어올 메시지 수입니다. 수만 TPS 이상이면 파티션으로 수평 확장하는 Kafka 쪽으로, 수백~수천 TPS면 운영이 가벼운
                    RabbitMQ · Redis Streams도 후보가 됩니다. 실측 범위(최대 약 5만 TPS)를 넘으면 AI가 그 한계를 함께 알려 줍니다.
                  </InfoTip>
                </div>
                <input
                  id="ai-tps"
                  type="number"
                  min={1}
                  max={10_000_000}
                  inputMode="numeric"
                  value={input.expectedTps}
                  onChange={(e) => setInput((s) => ({ ...s, expectedTps: Math.max(1, Math.min(10_000_000, Math.round(Number(e.target.value) || 1))) }))}
                  className="num mt-2 w-full rounded-lg border border-line bg-canvas/70 px-3 py-2 text-sm text-white outline-none focus:border-line-focus"
                />
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {TPS_PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setInput((s) => ({ ...s, expectedTps: p }))}
                      className={`num rounded-md border px-2 py-0.5 text-[11px] transition ${
                        input.expectedTps === p ? 'border-line-focus bg-elevated text-white' : 'border-line text-slate-500 hover:text-slate-200'
                      }`}
                    >
                      {p.toLocaleString('ko-KR')}
                    </button>
                  ))}
                </div>
              </div>
              <Segmented<boolean>
                label="엄격한 순서 보장"
                info={
                  <>
                    같은 키(예: 주문 번호)의 메시지를 보낸 순서대로 처리해야 하는지입니다. 필요하면 파티션 단위 순서를 보장하는 Kafka가 유리하고, RabbitMQ는
                    단일 컨슈머(Single Active Consumer)처럼 처리량을 줄이는 구성이 필요합니다.
                  </>
                }
                value={input.strictOrdering}
                onChange={(v) => setInput((s) => ({ ...s, strictOrdering: v }))}
                options={[
                  { value: true, label: '필요', hint: '키 단위 순서' },
                  { value: false, label: '불필요', hint: '순서 무관' },
                ]}
              />
              <Segmented<LossTolerance>
                label="메시지 유실 허용치"
                info={
                  <>
                    장애가 나도 메시지를 하나도 잃으면 안 되는지입니다. &lsquo;불가&rsquo;면 복제와 디스크 기록(Kafka <code className="num">acks=all</code>, RabbitMQ
                    quorum 큐)을 권하고, &lsquo;허용&rsquo;이면 최신 값이 중요한 시세 · 로그처럼 인메모리 Redis Streams가 후보가 됩니다.
                  </>
                }
                value={input.messageLossTolerance}
                onChange={(v) => setInput((s) => ({ ...s, messageLossTolerance: v }))}
                options={[
                  { value: 'none', label: '불가', hint: '결제·주문' },
                  { value: 'low', label: '극소', hint: '드물게 허용' },
                  { value: 'tolerable', label: '허용', hint: '로그·시세' },
                ]}
              />
              <Segmented<OpsOverhead>
                label="운영 여력"
                info={
                  <>
                    브로커를 직접 운영 · 튜닝할 사람이 있는지입니다. 여력이 적으면 구성이 단순한 RabbitMQ나 이미 쓰는 Redis를, 전담 팀이 있으면 클러스터 · 파티션 관리가
                    필요한 Kafka도 부담 없이 고를 수 있습니다.
                  </>
                }
                value={input.opsOverhead}
                onChange={(v) => setInput((s) => ({ ...s, opsOverhead: v }))}
                options={[
                  { value: 'minimal', label: '최소', hint: '매니지드 선호' },
                  { value: 'moderate', label: '보통', hint: '일반 운영' },
                  { value: 'dedicated', label: '전담팀', hint: '플랫폼 팀' },
                ]}
              />
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={runForm}
                  disabled={formLoading || quotaExhausted}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-kafka via-redis to-rabbit px-4 py-2.5 text-sm font-semibold text-white shadow-[0_8px_30px_-10px_rgb(99_102_241/0.7)] transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {formLoading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
                  {formLoading ? '분석 중…' : 'AI 추천 받기'}
                </button>
                <div className="flex items-center justify-between px-1 text-[11px] text-slate-500">
                  <span>동일 조건 재요청 시 캐시(미차감)</span>
                  <span className={`num font-medium ${quotaExhausted ? 'text-rose-300' : 'text-slate-400'}`}>
                    남은 한도 {remaining ?? meta.limit}/{meta.limit}회
                  </span>
                </div>
              </div>
            </>
          ) : (
            <ConsultChatPanel
              entries={chatEntries}
              loading={chatLoading}
              error={chatError}
              meta={meta}
              onSend={(t) => void sendConsult(t)}
              onForceRecommend={() => void sendConsult('현재까지 설명한 정보로 바로 추천해 주세요.', true)}
              onReset={resetChat}
            />
          )}
        </div>

        <div ref={resultRef} className="scroll-mt-28 lg:col-span-3" aria-live="polite">
          {mode === 'form' && formError && <ErrorNote>{formError}</ErrorNote>}
          {!activeRec && !activeLoading && !(mode === 'form' && formError) && (
            <div className="flex h-full min-h-48 flex-col items-center justify-center rounded-xl border border-dashed border-line bg-canvas/40 p-6 text-center text-sm text-slate-500">
              {mode === 'form' ? (
                <>
                  <Sparkles className="mb-2 h-5 w-5 text-slate-600" aria-hidden />
                  <p>
                    조건을 고르고 <span className="font-medium text-slate-300">AI 추천 받기</span>를 눌러 보세요.
                  </p>
                  <p className="mt-1 text-xs">TPS나 유실 기준이 낯설다면 위에서 &lsquo;대화로 상담 (AI)&rsquo;을 눌러 시작할 수도 있습니다.</p>
                </>
              ) : (
                <>
                  <MessageSquareText className="mb-2 h-5 w-5 text-slate-600" aria-hidden />
                  <p>
                    왼쪽에서 <span className="font-medium text-slate-300">대표 시나리오 예시</span>를 누르거나 서비스 상황을 입력해 보세요.
                  </p>
                  <p className="mt-1 text-xs">상담이 충분히 모이면 오른쪽에 브로커 추천 결과와 실측 근거 카드가 채워집니다.</p>
                </>
              )}
            </div>
          )}
          {activeLoading && !activeRec && (
            <div className="flex min-h-48 flex-col justify-center gap-3 rounded-xl border border-line bg-canvas/40 p-5" role="status">
              <div className="flex items-center text-sm text-slate-300">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> Gemini가 워크로드를 분석하고, 서버가 근거 수치를 검증하는 중…
              </div>
              <div className="space-y-2" aria-hidden>
                {[80, 95, 60].map((w) => (
                  <div key={w} className="bar-shimmer h-3 rounded bg-elevated" style={{ width: `${w}%` }} />
                ))}
              </div>
            </div>
          )}
          {activeRec && (
            <RecommendationCard
              recommendation={activeRec}
              loading={activeLoading}
              grounding={activeGrounding}
              telemetry={activeTelemetry}
              estimatedWorkload={activeWorkload}
              onApplyToForm={mode === 'chat' ? applyWorkloadToForm : undefined}
            />
          )}
        </div>
      </div>
    </section>
  );
}

// ───────────────────────────── Section B: bottleneck diagnosis ─────────────────────────────

const DEFAULT_METRICS: Record<BrokerId, BrokerMetric> = {
  KAFKA: { throughputTps: 1788, p99LatencyMs: 40.9, payloadBytes: DEFAULT_PAYLOAD_BYTES },
  REDIS_STREAMS: { throughputTps: 1800, p99LatencyMs: 29.4, payloadBytes: DEFAULT_PAYLOAD_BYTES },
  RABBITMQ: { throughputTps: 1744, p99LatencyMs: 513.2, payloadBytes: DEFAULT_PAYLOAD_BYTES },
};

const FIELDS: { key: keyof BrokerMetric; label: string; unit: string; step: number }[] = [
  { key: 'throughputTps', label: '처리량', unit: 'TPS', step: 1 },
  { key: 'p99LatencyMs', label: 'P99 지연', unit: 'ms', step: 0.1 },
  { key: 'payloadBytes', label: 'Payload', unit: 'B', step: 1 },
];

/** Reveals streamed text a few characters per frame so it reads like typing. */
function useTypewriter() {
  const target = useRef('');
  const [shown, setShown] = useState('');
  const raf = useRef<number | null>(null);

  const tick = useCallback(() => {
    setShown((prev) => {
      const behind = target.current.length - prev.length;
      if (behind <= 0) {
        raf.current = null;
        return prev;
      }
      const step = Math.max(2, Math.ceil(behind / 12));
      raf.current = requestAnimationFrame(tick);
      return target.current.slice(0, prev.length + step);
    });
  }, []);

  const push = useCallback(
    (text: string) => {
      target.current += text;
      if (raf.current === null) raf.current = requestAnimationFrame(tick);
    },
    [tick],
  );
  const reset = useCallback(() => {
    target.current = '';
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null;
    setShown('');
  }, []);
  useEffect(() => () => {
    if (raf.current !== null) cancelAnimationFrame(raf.current);
  }, []);

  return { shown, push, reset, done: () => shown.length >= target.current.length };
}

function DiagnoseSection({ snapshot, onMeta }: { snapshot: BenchmarkSnapshot | null; onMeta: (m: AiMeta) => void }) {
  const [metrics, setMetrics] = useState<Record<BrokerId, BrokerMetric>>(snapshot?.metrics ?? DEFAULT_METRICS);
  const [edited, setEdited] = useState(false);
  const [status, setStatus] = useState<'idle' | 'streaming' | 'done' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [grounding, setGrounding] = useState<Grounding | null>(null);
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const typer = useTypewriter();
  const sectionRef = useRef<HTMLElement>(null);

  // A new handoff from the benchmark tab replaces the numbers and brings this section into view.
  useEffect(() => {
    if (!snapshot) return;
    setMetrics(snapshot.metrics);
    setEdited(false);
    sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [snapshot]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const update = (b: BrokerId, key: keyof BrokerMetric, raw: string) => {
    const n = Number(raw);
    setEdited(true);
    setMetrics((m) => ({ ...m, [b]: { ...m[b], [key]: Number.isFinite(n) && n >= 0 ? (key === 'payloadBytes' ? Math.max(1, Math.round(n)) : n) : 0 } }));
  };

  const run = async () => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    typer.reset();
    setError(null);
    setGrounding(null);
    setTelemetry(null);
    setStatus('streaming');
    const base = snapshot ? snapshotToDiagnoseInput({ ...snapshot, metrics }) : { kafka: metrics.KAFKA, redisStreams: metrics.REDIS_STREAMS, rabbitmq: metrics.RABBITMQ, source: 'k6 실측 기본값' };
    const body = edited ? { ...base, source: `${base.source ?? ''} (사용자 수정)`.slice(0, 200) } : base;
    try {
      await streamDiagnosis(body, { onMeta, onDelta: typer.push, onGrounding: setGrounding, onDone: setTelemetry }, ctrl.signal);
      setStatus('done');
    } catch (e) {
      if (ctrl.signal.aborted) {
        setStatus('done');
        return;
      }
      if (e instanceof AiRequestError && e.remaining !== null) onMeta({ ...EMPTY_META, cached: false, remaining: e.remaining });
      setError(e instanceof Error ? e.message : '진단 중 오류가 발생했습니다.');
      setStatus('error');
    }
  };

  const stop = () => abortRef.current?.abort();
  const streaming = status === 'streaming';

  return (
    <section id="ai-diag" ref={sectionRef} className="card scroll-mt-32 p-5 sm:p-6" aria-labelledby="ai-diag-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-elevated text-emerald-300">
            <Activity className="h-4 w-4" aria-hidden />
          </span>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Section B</div>
            <h2 id="ai-diag-title" className="text-lg font-semibold text-white">
              벤치마크 병목 실시간 진단
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
              {snapshot ? (
                <>
                  실시간 벤치마크 탭에서 전달된 수치입니다 · <span className="num">{new Date(snapshot.capturedAt).toLocaleTimeString('ko-KR')}</span> 캡처
                </>
              ) : (
                <>
                  아직 전달된 수치가 없어 k6 실측 기본값을 채웠습니다. <a href="#/lab/race" className="text-indigo-300 hover:text-indigo-200">레이스</a>를 실행한 뒤 결과 하단 버튼으로 넘겨 보세요.
                </>
              )}
            </p>
          </div>
        </div>
        {edited && (
          <button
            type="button"
            onClick={() => {
              setMetrics(snapshot?.metrics ?? DEFAULT_METRICS);
              setEdited(false);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs text-slate-400 hover:border-line-focus hover:text-white"
          >
            <RotateCcw className="h-3 w-3" aria-hidden /> 원래 수치로
          </button>
        )}
      </div>

      {snapshot && <p className="mt-3 rounded-lg bg-canvas/60 px-3 py-2 text-[11px] leading-relaxed text-slate-500">출처 · {snapshot.source}</p>}

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        {BROKERS.map((b) => (
          <div key={b} className="rounded-xl border border-line bg-canvas/60 p-4">
            <div className={`flex items-center gap-1.5 text-sm font-semibold ${BROKER_TONE[b].text}`}>
              <BrokerLogo broker={b} className="h-4 w-4" />
              {BROKER_META[b].short}
            </div>
            <div className="mt-3 space-y-2">
              {FIELDS.map((f) => (
                <label key={f.key} className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-slate-500">{f.label}</span>
                  <span className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      step={f.step}
                      value={metrics[b][f.key]}
                      onChange={(e) => update(b, f.key, e.target.value)}
                      disabled={streaming}
                      aria-label={`${BROKER_META[b].short} ${f.label} (${f.unit})`}
                      className="num w-24 rounded-md border border-line bg-elevated/60 px-2 py-1 text-right text-sm font-semibold text-white outline-none focus:border-line-focus disabled:opacity-60"
                    />
                    <span className="w-6 text-slate-500">{f.unit}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={run}
          disabled={streaming}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-kafka via-redis to-rabbit px-4 py-2.5 text-sm font-semibold text-white shadow-[0_8px_30px_-10px_rgb(99_102_241/0.7)] transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {streaming ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Gauge className="h-4 w-4" aria-hidden />}
          {streaming ? '진단 스트리밍 중…' : status === 'idle' ? 'AI 병목 진단 실행' : '다시 진단'}
        </button>
        {streaming && (
          <button
            type="button"
            onClick={stop}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-elevated px-3.5 py-2.5 text-sm font-medium text-slate-300 hover:border-line-focus hover:text-white"
          >
            <Square className="h-3.5 w-3.5" aria-hidden /> 중지
          </button>
        )}
        <span className="inline-flex items-center gap-1 text-xs text-slate-500">
          생성되는 즉시 표시
          <InfoTip label="스트리밍 · 검증 · 캐시" width={300}>
            SSE(text/event-stream)로 토큰이 생성되는 즉시 표시합니다. 스트림이 끝나면 서버가 리포트 속 수치를 입력값 · 실측 데이터와 대조한 결과(근거 검증)를 보내고,
            검증을 통과한 리포트는 같은 수치 기준 24시간 캐시되어 다시 요청해도 분석 횟수를 쓰지 않습니다.
          </InfoTip>
        </span>
      </div>

      <div className="mt-4" aria-live="polite">
        {error && <ErrorNote>{error}</ErrorNote>}
        {(typer.shown || streaming) && (
          <div className="rounded-xl border border-line bg-canvas/70 p-4 sm:p-5">
            {typer.shown ? (
              <MarkdownLite text={typer.shown} streaming={streaming || !typer.done()} />
            ) : (
              <div className="flex items-center text-sm text-slate-400" role="status">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> 진단 리포트를 생성하고 있습니다…
              </div>
            )}
            {(telemetry || grounding) && !streaming && (
              <div className="mt-4 border-t border-line pt-3">
                {telemetry ? (
                  <TelemetryStrip telemetry={telemetry} grounding={grounding} kind="diagnose" />
                ) : (
                  grounding && <GroundingBadge grounding={grounding} kind="diagnose" />
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

// ───────────────────────────── Page ─────────────────────────────

export function AiAdvisorPage({ snapshot }: { snapshot: BenchmarkSnapshot | null }) {
  const [meta, setMeta] = useState<AiMeta>(EMPTY_META);

  useEffect(() => {
    const ctrl = new AbortController();
    void fetchQuota(ctrl.signal).then((m) => {
      if (m) setMeta((prev) => ({ ...prev, remaining: prev.remaining ?? m.remaining, limit: m.limit }));
    });
    return () => ctrl.abort();
  }, []);

  const onMeta = useCallback((m: AiMeta) => {
    setMeta((prev) => ({
      cached: m.cached ?? prev.cached,
      model: m.model ?? prev.model,
      remaining: m.remaining ?? prev.remaining,
      limit: m.limit,
    }));
  }, []);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <PageIntro
          eyebrow="AI Architecture Advisor · Gemini"
          eyebrowTone="text-indigo-300"
          title="AI 아키텍처 어드바이저"
          description={
            <span className="inline-flex flex-wrap items-center gap-1">
              워크로드 조건으로 브로커를 추천받고, 벤치마크 수치로 병목을 진단받습니다.
              <InfoTip label="어떻게 동작하나요?" width={320}>
                <p>브라우저 → Cloudflare Worker → Gemini 순서로 호출하며, API 키는 Worker 시크릿에만 있습니다.</p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4">
                  <li>IP당 하루 15회, 사이트 전체 하루 50회 호출 상한. 주 모델 실패 시 보조 모델로 자동 재시도</li>
                  <li>답변 속 수치는 실측 벤치마크 · 입력값과 서버에서 대조(근거 검증)</li>
                  <li>응답마다 지연 · 토큰 · 캐시 여부 · 모델을 하단에 표시하고 Workers Logs에 기록</li>
                </ul>
              </InfoTip>
            </span>
          }
        />
        <div className="lg:pt-6">
          <StatusBadges meta={meta} />
        </div>
      </div>

      <SectionNav
        label="AI 어드바이저 섹션"
        links={[
          { id: 'ai-rec', label: '브로커 추천', icon: <Sparkles className="h-3.5 w-3.5 text-indigo-300" aria-hidden /> },
          { id: 'ai-diag', label: '병목 진단', icon: <Activity className="h-3.5 w-3.5 text-emerald-300" aria-hidden /> },
          {
            id: 'ai-how',
            label: '작동 원리 · 평가',
            icon: <Gauge className="h-3.5 w-3.5 text-amber-300" aria-hidden />,
            badge: `${AI_EVAL.latest.passed}/${AI_EVAL.latest.total}`,
          },
        ]}
      />

      <RecommenderSection meta={meta} onMeta={onMeta} />
      <DiagnoseSection snapshot={snapshot} onMeta={onMeta} />

      <section id="ai-how" className="card scroll-mt-32 p-5 sm:p-6" aria-labelledby="ai-how-title">
        <div className="flex items-start gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-elevated text-amber-300">
            <Gauge className="h-4 w-4" aria-hidden />
          </span>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Section C</div>
            <h2 id="ai-how-title" className="text-lg font-semibold text-white">
              작동 원리 · 환각 방지 · 평가
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">요청 한 번이 거치는 6단계와, 배포본에 10문항을 돌린 최신 결과입니다. 단계마다 ⓘ에 자세한 설명이 있습니다.</p>
          </div>
        </div>
        <div className="mt-4">
          <AiPipeline />
        </div>
      </section>

      <p className="px-1 text-xs leading-relaxed text-slate-500">
        ℹ️ AI 응답은 참고용입니다. 추천 결과는 입력값의 SHA-256 해시로 24시간 캐시되며, 캐시 응답은 분석 횟수를 차감하지 않습니다.
      </p>
    </div>
  );
}
