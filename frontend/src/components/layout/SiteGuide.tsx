import { Compass, MousePointerClick, Sparkles, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BROKER_META, BROKER_TONE } from '../../lib/brokers';
import type { BrokerId } from '../../types/brokerArena';
import { BrokerLogo, RouteIcon } from '../icons';

const SEEN_KEY = 'krr:guide-seen';
const OPEN_EVENT = 'krr:guide-open';
const BROKERS: BrokerId[] = ['KAFKA', 'REDIS_STREAMS', 'RABBITMQ'];

/** Opens the guide from anywhere (header button, intro link, toast). */
export const openSiteGuide = () => window.dispatchEvent(new Event(OPEN_EVENT));

const MAP: { hash: string; icon: 'overview' | 'lab' | 'code' | 'ai'; title: string; text: string; time: string }[] = [
  { hash: '#/overview', icon: 'overview', title: '개요', text: '세 브로커 요약, 장단점, 4문항 추천, k6 실측표', time: '1분' },
  { hash: '#/lab/race', icon: 'lab', title: '실험 4가지', text: '레이스 · 재처리 · 스파이크 · 장애 격리를 버튼 하나로 실행', time: '각 30초' },
  { hash: '#/code', icon: 'code', title: '코드', text: '실험에 쓰인 브로커별 핵심 코드와 실무 상황 예시', time: '2분' },
  { hash: '#/ai', icon: 'ai', title: 'AI 어드바이저', text: '조건으로 브로커 추천, 측정 수치로 병목 진단 (근거 검증 포함)', time: '1분' },
];

const PATH: { step: string; hash: string; label: string }[] = [
  { step: '1', hash: '#/lab/race', label: '레이스를 눌러 세 브로커가 동시에 달리는 걸 본다' },
  { step: '2', hash: '#/lab/isolation', label: '장애 격리에서 불량 메시지가 어디로 가는지 본다' },
  { step: '3', hash: '#/ai', label: 'AI에게 내 서비스 조건을 넣어 추천과 근거를 받는다' },
];

/**
 * "1분 둘러보기": a site map, how to read the screens, and a suggested 3-step path.
 * A small toast offers it once to first-time visitors; the header button opens it any time.
 */
export function SiteGuide() {
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<HTMLElement | null>(null);

  const markSeen = () => {
    try {
      localStorage.setItem(SEEN_KEY, '1');
    } catch {
      // ignore
    }
  };

  const show = useCallback(() => {
    lastFocus.current = document.activeElement as HTMLElement | null;
    setToast(false);
    setOpen(true);
    markSeen();
  }, []);
  const close = useCallback(() => {
    setOpen(false);
    lastFocus.current?.focus?.();
  }, []);

  useEffect(() => {
    window.addEventListener(OPEN_EVENT, show);
    let seen = false;
    try {
      seen = localStorage.getItem(SEEN_KEY) === '1';
    } catch {
      seen = true;
    }
    const t = seen ? undefined : window.setTimeout(() => setToast(true), 1200);
    return () => {
      window.removeEventListener(OPEN_EVENT, show);
      if (t) window.clearTimeout(t);
    };
  }, [show]);

  // Escape closes; Tab stays inside the dialog.
  useEffect(() => {
    if (!open) return;
    const el = dialogRef.current;
    el?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key !== 'Tab' || !el) return;
      const items = [...el.querySelectorAll<HTMLElement>('a[href], button')];
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, close]);

  return (
    <>
      {toast && !open && (
        <div
          role="status"
          className="fixed bottom-20 right-4 z-50 flex max-w-[calc(100vw-2rem)] animate-feed-in items-center gap-3 rounded-2xl border border-kafka/40 bg-elevated/95 py-2.5 pl-4 pr-2 shadow-2xl shadow-black/50 backdrop-blur md:bottom-6"
        >
          <Compass className="h-4 w-4 shrink-0 text-indigo-300" aria-hidden />
          <span className="text-sm text-slate-200">처음 오셨나요? 어디에 뭐가 있는지 1분 만에 보기</span>
          <button type="button" onClick={show} className="rounded-lg bg-kafka/25 px-2.5 py-1 text-xs font-semibold text-white ring-1 ring-kafka/50 hover:bg-kafka/35">
            둘러보기
          </button>
          <button
            type="button"
            onClick={() => {
              setToast(false);
              markSeen();
            }}
            aria-label="안내 닫기"
            className="rounded-md p-1 text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-6" onClick={close}>
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="guide-title"
            onClick={(e) => e.stopPropagation()}
            className="card max-h-[88vh] w-full max-w-3xl animate-feed-in overflow-y-auto rounded-b-none p-5 sm:rounded-2xl sm:p-7"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-indigo-300">1분 둘러보기</div>
                <h2 id="guide-title" className="mt-1 text-xl font-bold text-white">
                  어디에 뭐가 있고, 어떻게 보면 되나요?
                </h2>
              </div>
              <button type="button" onClick={close} aria-label="안내 닫기" className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white">
                <X className="h-5 w-5" aria-hidden />
              </button>
            </div>

            <section className="mt-5" aria-labelledby="guide-map">
              <h3 id="guide-map" className="text-sm font-semibold text-slate-200">
                사이트 지도 <span className="font-normal text-slate-500">· 눌러서 바로 이동</span>
              </h3>
              <ul className="mt-2.5 grid gap-2 sm:grid-cols-2">
                {MAP.map((m, i) => (
                  <li key={m.hash}>
                    <a
                      href={m.hash}
                      onClick={close}
                      data-autofocus={i === 0 ? true : undefined}
                      className="group flex h-full items-start gap-3 rounded-xl border border-white/10 bg-canvas/50 p-3 transition hover:border-line-focus hover:bg-white/[0.03]"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-elevated text-slate-200">
                        {m.icon === 'ai' ? <Sparkles className="h-4 w-4 text-indigo-300" aria-hidden /> : <RouteIcon route={m.icon} />}
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-2 text-sm font-semibold text-white">
                          {m.title}
                          <span className="num rounded-full bg-white/5 px-1.5 text-[10px] font-medium text-slate-400">{m.time}</span>
                        </span>
                        <span className="mt-0.5 block text-xs leading-relaxed text-slate-400">{m.text}</span>
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>

            <section className="mt-5" aria-labelledby="guide-read">
              <h3 id="guide-read" className="text-sm font-semibold text-slate-200">
                화면 읽는 법
              </h3>
              <div className="mt-2.5 grid gap-2 sm:grid-cols-3">
                <div className="rounded-xl border border-white/10 bg-canvas/50 p-3">
                  <div className="text-xs font-semibold text-slate-300">색 = 브로커</div>
                  <ul className="mt-2 space-y-1">
                    {BROKERS.map((b) => (
                      <li key={b} className={`flex items-center gap-1.5 text-xs font-medium ${BROKER_TONE[b].text}`}>
                        <BrokerLogo broker={b} className="h-3.5 w-3.5" /> {BROKER_META[b].name}
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-xl border border-white/10 bg-canvas/50 p-3">
                  <div className="text-xs font-semibold text-slate-300">설명은 숨겨 두었어요</div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-400">
                    <span className="underline decoration-dotted underline-offset-2">점선 용어</span>나 ⓘ 아이콘에 마우스를 올리거나 탭하면 설명이 열립니다. 헤더의
                    <b className="font-medium text-slate-200"> 쉬운 설명</b>을 켜면 비유도 함께 보입니다.
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-canvas/50 p-3">
                  <div className="text-xs font-semibold text-slate-300">DEMO와 LIVE</div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-400">
                    공개 사이트는 브라우저 내장 <b className="font-medium text-slate-200">DEMO</b> 엔진으로 실험을 재현합니다. 실측 수치는 개요의 k6 표와 AI 근거에서
                    확인할 수 있습니다.
                  </p>
                </div>
              </div>
            </section>

            <section className="mt-5" aria-labelledby="guide-path">
              <h3 id="guide-path" className="flex items-center gap-1.5 text-sm font-semibold text-slate-200">
                <MousePointerClick className="h-4 w-4 text-slate-400" aria-hidden /> 추천 코스 (3분)
              </h3>
              <ol className="mt-2.5 grid gap-2 sm:grid-cols-3">
                {PATH.map((p) => (
                  <li key={p.step}>
                    <a
                      href={p.hash}
                      onClick={close}
                      className="flex h-full items-start gap-2.5 rounded-xl border border-white/10 bg-canvas/50 p-3 text-xs leading-relaxed text-slate-300 transition hover:border-line-focus hover:text-white"
                    >
                      <span className="num flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-kafka to-redis text-[11px] font-bold text-white">
                        {p.step}
                      </span>
                      {p.label}
                    </a>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        </div>
      )}
    </>
  );
}

/** Header trigger for the guide. */
export function GuideButton() {
  return (
    <button
      type="button"
      onClick={openSiteGuide}
      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-elevated/70 px-2.5 text-xs font-medium text-slate-300 transition hover:border-line-focus hover:text-white"
      aria-label="사이트 둘러보기 안내 열기"
    >
      <Compass className="h-3.5 w-3.5" aria-hidden />
      <span className="hidden lg:inline">둘러보기</span>
    </button>
  );
}
