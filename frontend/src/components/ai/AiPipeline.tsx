import { Activity, ChevronDown, Database, FileCheck2, Gauge, KeyRound, ListChecks, ShieldCheck, Sparkles } from 'lucide-react';
import { useState, type ComponentType } from 'react';
import { AI_EVAL } from '../../content/aiEval';
import { InfoTip } from '../Term';

const STEPS: { icon: ComponentType<{ className?: string }>; title: string; short: string; detail: string }[] = [
  { icon: KeyRound, title: '입력 검증', short: 'Zod · 8KB · 일일 한도', detail: '요청 본문을 Zod로 검증하고, 대화 상담은 최대 4턴 제한 및 무관한 질문 0토큰 사전 차단을 먼저 수행합니다. IP당 하루 15회와 사이트 전체 하루 50회 호출 한도를 확인하며 API 키는 Worker 시크릿에만 있습니다.' },
  { icon: Database, title: '캐시', short: 'SHA-256 · 24시간', detail: '입력을 정규화해 SHA-256으로 키를 만들고, 프롬프트 버전을 붙여 24시간 캐시합니다. 캐시 응답은 한도를 쓰지 않습니다.' },
  { icon: Sparkles, title: 'Gemini 호출', short: '실측 표 + 판단 기준', detail: '실측 벤치마크 표(id 포함)와 판단 기준을 함께 보냅니다. 진단은 서버가 이상치를 먼저 계산해 넘깁니다. 주 모델이 실패하면 보조 모델로 넘어갑니다.' },
  { icon: FileCheck2, title: '형식 강제', short: 'JSON 스키마 + Zod', detail: '추천은 JSON 스키마로 형식을 강제하고 Zod로 다시 검증합니다. 근거는 id로만 고르게 하고 숫자는 서버가 표에서 채웁니다.' },
  { icon: ShieldCheck, title: '근거 검증', short: '숫자+단위 대조 · 재생성', detail: '답변 속 TPS · ms · 초 · % 수치를 실측 표와 입력값에 대조합니다. 없는 수치가 있으면 한 번 재생성하고, 남으면 경고와 함께 보여 주며 캐시하지 않습니다.' },
  { icon: Activity, title: '관측성', short: '지연 · 토큰 · 캐시 · 모델', detail: '요청마다 지연, 첫 토큰, 토큰 수, 캐시 여부, 모델과 시도 내역을 응답 · Server-Timing 헤더 · Workers Logs에 남깁니다.' },
];

/**
 * "작동 원리": the request pipeline as six steps plus the latest eval score.
 * Steps show a one-line summary; the full explanation is one tap away (tooltip), so the section stays short.
 */
export function AiPipeline() {
  const [showHistory, setShowHistory] = useState(false);
  const { latest, history } = AI_EVAL;
  const pct = Math.round((latest.passed / latest.total) * 100);
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <ol className="grid content-start grid-cols-2 gap-2 lg:col-span-2 lg:grid-cols-3">
        {STEPS.map((s, i) => {
          const Icon = s.icon;
          return (
            <li key={s.title} className="relative flex flex-col items-start gap-2 rounded-xl border border-white/10 bg-canvas/50 p-3 sm:flex-row sm:gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-elevated text-indigo-300">
                <Icon className="h-4 w-4" aria-hidden />
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-1 text-sm font-semibold text-white">
                  <span className="num text-[11px] text-slate-500">{i + 1}</span>
                  {s.title}
                  <InfoTip label={s.title}>{s.detail}</InfoTip>
                </div>
                <div className="text-xs text-slate-400">{s.short}</div>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="rounded-xl border border-success/30 bg-success/[0.06] p-4">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-200">
          <ListChecks className="h-4 w-4" aria-hidden /> 평가셋 결과 (배포본 대상)
        </div>
        <div className="mt-2 flex items-end gap-2">
          <span className="num text-3xl font-bold text-white">
            {latest.passed}/{latest.total}
          </span>
          <span className="num pb-1 text-sm font-semibold text-emerald-200">{pct}%</span>
          <span className="pb-1 text-[11px] text-slate-500">{latest.date}</span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-elevated">
          <div className="h-full rounded-full bg-success" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-2 flex items-center gap-1 text-xs text-slate-400">
          추천 6 · 진단 4문항, 속성 기반 채점
          <InfoTip label="무엇을 채점하나요?">{AI_EVAL.properties.join(' · ')}. 한 문항은 모든 속성을 통과해야 합격입니다.</InfoTip>
        </p>
        <button
          type="button"
          onClick={() => setShowHistory((v) => !v)}
          aria-expanded={showHistory}
          className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-slate-300 hover:text-white"
        >
          <Gauge className="h-3.5 w-3.5" aria-hidden /> 개선 과정 {showHistory ? '접기' : '보기'}
          <ChevronDown className={`h-3.5 w-3.5 transition ${showHistory ? 'rotate-180' : ''}`} aria-hidden />
        </button>
        {showHistory && (
          <ol className="mt-2 space-y-1.5 animate-feed-in">
            {history.map((h) => (
              <li key={h.run} className="flex items-center gap-2 text-[11px]">
                <span className="num w-8 text-slate-500">#{h.run}</span>
                <span className="h-1.5 w-16 overflow-hidden rounded-full bg-elevated">
                  <span className={`block h-full rounded-full ${h.score >= 9 ? 'bg-success' : h.score >= 7 ? 'bg-warning' : 'bg-danger'}`} style={{ width: `${h.score * 10}%` }} />
                </span>
                <span className="num w-8 font-semibold text-slate-200">{h.score}/10</span>
                <span className="min-w-0 leading-snug text-slate-400">
                  {h.note}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
