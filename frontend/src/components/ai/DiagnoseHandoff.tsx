import { ArrowRight, Sparkles } from 'lucide-react';

/** Sits under a benchmark result area and hands the current numbers to the AI tab. */
export function DiagnoseHandoff({ onDiagnose, hint }: { onDiagnose: () => void; hint?: string }) {
  return (
    <div className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-kafka/25 bg-kafka/[0.06] px-4 py-3.5 sm:flex-row sm:items-center sm:px-5">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-kafka/30 bg-kafka/15 text-indigo-200">
          <Sparkles className="h-4 w-4" aria-hidden />
        </span>
        <div>
          <div className="text-sm font-semibold text-white">이 결과, 병목은 어디일까?</div>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
            {hint ?? '지금 화면의 브로커별 처리량 · P99 지연 · Payload 수치를 AI 아키텍처 어드바이저로 넘겨 병목 진단을 받습니다.'}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={onDiagnose}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-kafka via-redis to-rabbit px-4 py-2.5 text-sm font-semibold text-white shadow-[0_8px_30px_-10px_rgb(99_102_241/0.7)] transition hover:brightness-110 active:scale-[0.98]"
      >
        현재 지표로 AI 병목 진단받기
        <ArrowRight className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}
