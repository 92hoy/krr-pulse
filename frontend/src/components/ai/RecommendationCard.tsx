import { ArrowRight, SlidersHorizontal } from 'lucide-react';
import { BROKER_TONE } from '../../lib/brokers';
import type { BrokerName, EstimatedWorkload, Grounding, LossTolerance, OpsOverhead, Recommendation, Telemetry } from '../../lib/aiClient';
import type { BrokerId } from '../../types/brokerArena';
import { BrokerLogo } from '../icons';
import { InfoTip } from '../Term';
import { EvidenceList, TelemetryStrip } from './AiInsights';

export const BROKER_NAME_TO_ID: Record<BrokerName, BrokerId> = {
  'Apache Kafka': 'KAFKA',
  'Redis Streams': 'REDIS_STREAMS',
  RabbitMQ: 'RABBITMQ',
};

const LOSS_TEXT: Record<LossTolerance, string> = {
  none: '유실 불가',
  low: '극소 허용',
  tolerable: '일부 허용',
};

const OPS_TEXT: Record<OpsOverhead, string> = {
  minimal: '운영 최소',
  moderate: '일반 운영',
  dedicated: '전담팀',
};

export interface RecommendationCardProps {
  recommendation: Recommendation;
  loading?: boolean;
  grounding?: Grounding;
  telemetry?: Telemetry;
  estimatedWorkload?: EstimatedWorkload | null;
  onApplyToForm?: (workload: EstimatedWorkload) => void;
}

export function RecommendationCard({
  recommendation: rec,
  loading = false,
  grounding,
  telemetry,
  estimatedWorkload,
  onApplyToForm,
}: RecommendationCardProps) {
  const recId = BROKER_NAME_TO_ID[rec.recommendedBroker];
  const tone = BROKER_TONE[recId];

  return (
    <article className={`animate-feed-in rounded-xl border ${tone.border} bg-canvas/60 p-4 sm:p-5 ${loading ? 'opacity-60' : ''}`}>
      {estimatedWorkload && (
        <div className="mb-4 rounded-xl border border-indigo-400/25 bg-indigo-500/[0.06] px-3.5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-200">
              <SlidersHorizontal className="h-3 w-3" aria-hidden />
              대화에서 추정한 워크로드
              <InfoTip label="대화 기반 워크로드 추정">
                자연어 설명을 기존 추천 폼의 4가지 엔지니어링 조건으로 변환한 값입니다. 아래 버튼으로 직접 입력 폼에 채워 값을 미세 조정해 볼 수 있습니다.
              </InfoTip>
            </span>
            {onApplyToForm && (
              <button
                type="button"
                onClick={() => onApplyToForm(estimatedWorkload)}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-400/35 bg-elevated px-2.5 py-1 text-[11px] font-medium text-indigo-100 transition hover:border-indigo-300/60 hover:text-white"
              >
                이 조건을 직접 입력 폼에서 미세 조정
                <ArrowRight className="h-3 w-3" aria-hidden />
              </button>
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
            <span className="num rounded-md border border-line bg-canvas/70 px-2 py-0.5 text-slate-200">
              예상 ~{estimatedWorkload.expectedTps.toLocaleString('ko-KR')} TPS
            </span>
            <span className="rounded-md border border-line bg-canvas/70 px-2 py-0.5 text-slate-300">
              순서 {estimatedWorkload.strictOrdering ? '필요' : '불필요'}
            </span>
            <span className="rounded-md border border-line bg-canvas/70 px-2 py-0.5 text-slate-300">
              유실 {LOSS_TEXT[estimatedWorkload.messageLossTolerance]}
            </span>
            <span className="rounded-md border border-line bg-canvas/70 px-2 py-0.5 text-slate-300">
              {OPS_TEXT[estimatedWorkload.opsOverhead]}
            </span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{estimatedWorkload.assumptions}</p>
        </div>
      )}

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className={`flex h-11 w-11 items-center justify-center rounded-xl border ${tone.border} ${tone.soft}`}>
            <BrokerLogo broker={recId} className="h-6 w-6" />
          </span>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">추천 브로커</div>
            <div className={`text-xl font-bold ${tone.text}`}>{rec.recommendedBroker}</div>
          </div>
        </div>
        <div className="w-full sm:w-auto sm:min-w-32 sm:text-right">
          <div className="text-[11px] text-slate-500">신뢰도</div>
          <div className="num text-lg font-bold text-white">{Math.round(rec.confidenceScore)}%</div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-elevated">
            <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${Math.max(0, Math.min(100, rec.confidenceScore))}%` }} />
          </div>
        </div>
      </div>

      <p className="mt-3 text-sm leading-relaxed text-slate-200">{rec.summary}</p>

      <EvidenceList evidence={rec.evidence} />

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div>
          <h3 className="text-xs font-semibold text-slate-400">선택 근거</h3>
          <ul className="mt-2 space-y-1.5 text-sm text-slate-300">
            {rec.reasons.map((r, i) => (
              <li key={i} className="flex gap-2">
                <span className="mt-0.5 text-success" aria-hidden>✓</span>
                <span>{r}</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="text-xs font-semibold text-slate-400">트레이드오프</h3>
          <ul className="mt-2 space-y-1.5 text-sm text-slate-300">
            {rec.tradeOffs.map((r, i) => (
              <li key={i} className="flex gap-2">
                <span className="mt-0.5 text-warning" aria-hidden>△</span>
                <span>{r}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {rec.suggestedConfig.length > 0 && (
        <div className="mt-4">
          <h3 className="text-xs font-semibold text-slate-400">권장 초기 설정</h3>
          <div className="mt-2 overflow-hidden rounded-lg border border-line">
            <table className="w-full text-left text-xs">
              <tbody>
                {rec.suggestedConfig.map((c, i) => (
                  <tr key={i} className="border-t border-line first:border-t-0">
                    <td className="num w-2/5 bg-elevated/50 px-3 py-2 align-top text-indigo-200">{c.key}</td>
                    <td className="px-3 py-2 align-top">
                      <span className="num font-semibold text-white">{c.value}</span>
                      {c.note && <span className="mt-0.5 block text-slate-500">{c.note}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {telemetry && (
        <div className="mt-4 border-t border-line pt-3">
          <TelemetryStrip telemetry={telemetry} grounding={grounding} kind="recommend" />
        </div>
      )}
    </article>
  );
}
