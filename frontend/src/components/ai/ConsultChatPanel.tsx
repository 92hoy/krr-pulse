import { CheckCircle2, Loader2, MessageSquareText, RotateCcw, Send, ShieldAlert, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { CONSULT_PRESETS, MAX_CONSULT_MESSAGE_CHARS, MAX_CONSULT_USER_TURNS } from '../../content/consultPresets';
import type { AiMeta } from '../../lib/aiClient';

export interface ChatEntry {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  status?: 'off_topic' | 'need_info' | 'recommend';
  blockedByGuard?: boolean;
  followUpQuestions?: string[];
  quickReplies?: string[];
}

export interface ConsultChatPanelProps {
  entries: ChatEntry[];
  loading: boolean;
  error: string | null;
  meta: AiMeta;
  onSend: (text: string) => void;
  onForceRecommend: () => void;
  onReset: () => void;
}

export function ConsultChatPanel({
  entries,
  loading,
  error,
  meta,
  onSend,
  onForceRecommend,
  onReset,
}: ConsultChatPanelProps) {
  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  const userTurns = entries.filter((e) => e.role === 'user').length;
  const turnLimitReached = userTurns >= MAX_CONSULT_USER_TURNS;
  const quotaExhausted = meta.remaining !== null && meta.remaining <= 0;
  const canType = !loading && !turnLimitReached && !quotaExhausted;
  const remaining = meta.remaining;
  const quotaLow = remaining !== null && remaining <= 3;

  useEffect(() => {
    if (entries.length > 0 || loading) {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [entries.length, loading]);

  const submitDraft = () => {
    const trimmed = draft.trim();
    if (!trimmed || !canType) return;
    setDraft('');
    onSend(trimmed);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submitDraft();
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 rounded-xl border border-line bg-canvas/50 px-3 py-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300">
          <MessageSquareText className="h-3.5 w-3.5 text-indigo-300" aria-hidden />
          자연어 아키텍처 상담
        </span>
        {entries.length > 0 ? (
          <button
            type="button"
            onClick={onReset}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-elevated/70 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-line-focus hover:text-white disabled:opacity-50"
          >
            <RotateCcw className="h-3 w-3" aria-hidden /> 새 상담
          </button>
        ) : (
          <span className="text-[11px] text-slate-500">예시 클릭 또는 직접 입력</span>
        )}
      </div>

      {entries.length === 0 ? (
        <div className="space-y-3 rounded-xl border border-line bg-canvas/40 p-3.5">
          <p className="text-xs leading-relaxed text-slate-400">
            개발 중인 서비스와 예상 이용자 수·몰리는 트래픽을 편하게 적어 주세요. 정보가 부족하면 핵심 질문만 드리고, 메시지 큐와 무관한 질문은 즉시 차단합니다.
          </p>
          <div>
            <div className="mb-2 text-[11px] font-semibold text-slate-400">대표 시나리오 예시</div>
            <div className="grid gap-1.5">
              {CONSULT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={loading || quotaExhausted}
                  onClick={() => onSend(preset.prompt)}
                  className="group flex w-full items-start gap-2.5 rounded-xl border border-line bg-elevated/50 px-3 py-2 text-left transition hover:border-line-focus hover:bg-elevated disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="mt-0.5 shrink-0 text-sm" aria-hidden>
                    {preset.emoji}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-slate-100 group-hover:text-white">
                        {preset.title}
                      </span>
                      <span className="shrink-0 rounded-full border border-line bg-canvas/70 px-2 py-0.5 text-[10px] text-slate-400">
                        {preset.badge}
                      </span>
                    </span>
                    <span className="mt-0.5 line-clamp-1 block text-[11px] text-slate-500">{preset.prompt}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div
          className="max-h-[360px] space-y-2.5 overflow-y-auto rounded-xl border border-line bg-canvas/40 p-3 pr-2"
          aria-live="polite"
        >
          {entries.map((entry, idx) => {
            if (entry.role === 'user') {
              return (
                <div
                  key={entry.id}
                  className="ml-auto max-w-[88%] rounded-xl border border-indigo-400/30 bg-indigo-500/15 px-3.5 py-2.5 text-sm leading-relaxed text-slate-100"
                >
                  {entry.content}
                </div>
              );
            }

            const isLatestAssistant = idx === entries.length - 1;
            const isOffTopic = entry.status === 'off_topic';
            const isRecommend = entry.status === 'recommend';

            return (
              <div
                key={entry.id}
                className={`max-w-[95%] rounded-xl border px-3.5 py-2.5 text-sm leading-relaxed ${
                  isOffTopic
                    ? 'border-warning/40 bg-warning/[0.08] text-amber-100'
                    : isRecommend
                      ? 'border-success/35 bg-success/[0.07] text-slate-200'
                      : 'border-line bg-elevated/70 text-slate-200'
                }`}
              >
                {isOffTopic && (
                  <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-200">
                      <ShieldAlert className="h-3.5 w-3.5" aria-hidden /> 상담 범위 안내
                    </span>
                    {entry.blockedByGuard && (
                      <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                        0 토큰 차단 · 한도 미차감
                      </span>
                    )}
                  </div>
                )}

                <p>{entry.content}</p>

                {entry.followUpQuestions && entry.followUpQuestions.length > 0 && (
                  <ul className="mt-2 space-y-1 border-t border-line/70 pt-2 text-xs text-slate-300">
                    {entry.followUpQuestions.map((q, qi) => (
                      <li key={qi} className="flex gap-1.5">
                        <span className="num font-semibold text-indigo-300">Q{qi + 1}.</span>
                        <span>{q}</span>
                      </li>
                    ))}
                  </ul>
                )}

                {entry.status === 'need_info' && isLatestAssistant && !loading && !turnLimitReached && !quotaExhausted && (
                  <div className="mt-2.5 space-y-2 border-t border-line/70 pt-2.5">
                    {entry.quickReplies && entry.quickReplies.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {entry.quickReplies.map((qr) => (
                          <button
                            key={qr}
                            type="button"
                            onClick={() => onSend(qr)}
                            className="rounded-full border border-indigo-400/35 bg-indigo-500/10 px-2.5 py-1 text-xs font-medium text-indigo-100 transition hover:border-indigo-300/60 hover:bg-indigo-500/20"
                          >
                            {qr}
                          </button>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={onForceRecommend}
                      className="inline-flex items-center gap-1 rounded-lg border border-line bg-canvas/70 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-line-focus hover:text-white"
                    >
                      <Sparkles className="h-3 w-3 text-indigo-300" aria-hidden />
                      지금 정보로 바로 추천받기
                    </button>
                  </div>
                )}

                {isRecommend && (
                  <div className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                    <span className="hidden lg:inline">오른쪽 추천 카드에 반영됨</span>
                    <span className="lg:hidden">아래 추천 카드에 반영됨</span>
                  </div>
                )}

                {isOffTopic && isLatestAssistant && (
                  <div className="mt-2">
                    <button
                      type="button"
                      onClick={onReset}
                      className="inline-flex items-center gap-1 rounded-lg border border-line bg-canvas/70 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-line-focus hover:text-white"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden /> 새 상담 시작
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          {loading && (
            <div className="flex max-w-[85%] items-center gap-2 rounded-xl border border-line bg-elevated/60 px-3.5 py-2.5 text-xs text-slate-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-300" aria-hidden />
              질문을 분석하고 워크로드를 계산하는 중…
            </div>
          )}
          <div ref={endRef} />
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submitDraft();
        }}
        className="space-y-1.5"
      >
        <div className="flex items-end gap-2 rounded-xl border border-line bg-canvas/70 p-2 focus-within:border-line-focus">
          <textarea
            rows={2}
            maxLength={MAX_CONSULT_MESSAGE_CHARS}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={!canType}
            aria-label="아키텍처 상담 질문 입력"
            placeholder={
              quotaExhausted
                ? '오늘의 일일 한도를 모두 사용했습니다 (UTC 0시 초기화).'
                : turnLimitReached
                  ? '한 상담의 최대 턴(4턴)에 도달했습니다. 새 상담을 눌러 주세요.'
                  : '예: 티켓팅 사이트를 만드는데 평소 5천 명, 오픈 시 2만 명이 몰립니다…'
            }
            className="min-h-[44px] flex-1 resize-none bg-transparent px-1.5 py-1 text-sm text-white placeholder:text-slate-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!canType || draft.trim().length === 0}
            aria-label="상담 질문 전송"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-gradient-to-r from-kafka via-redis to-rabbit px-3 text-xs font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Send className="h-3.5 w-3.5" aria-hidden />}
            전송
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-500">
          <span className="num">
            턴 {userTurns}/{MAX_CONSULT_USER_TURNS} · {draft.length}/{MAX_CONSULT_MESSAGE_CHARS}자
          </span>
          <span
            className={`num font-medium ${
              quotaExhausted ? 'text-rose-300' : quotaLow ? 'text-amber-300' : 'text-slate-400'
            }`}
          >
            오늘 남은 한도 {remaining ?? meta.limit}/{meta.limit}회
          </span>
        </div>
      </form>
    </div>
  );
}
