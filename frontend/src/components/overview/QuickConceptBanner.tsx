import { ArrowRight, BookOpen, ChevronDown, Database, Layers, Server } from 'lucide-react';
import { useState } from 'react';
import { useEasyGuide } from '../../hooks/useEasyGuide';

const STEPS = [
  {
    icon: Server,
    step: '01',
    title: '동시 주문 폭주',
    desc: '타임세일·결제 요청 2,000건이 한꺼번에 들어옵니다. DB에 바로 꽂으면 서버가 멈춥니다.',
  },
  {
    icon: Layers,
    step: '02',
    title: '브로커가 완충·보관',
    desc: '중간 대기열(메시지 큐)이 요청을 먼저 받아두고, 각 브로커의 방식대로 저장·분류합니다.',
  },
  {
    icon: Database,
    step: '03',
    title: '워커가 안정 처리',
    desc: '백엔드 워커가 감당 가능한 속도로 꺼내 처리합니다. 장애가 나도 주문을 잃지 않습니다.',
  },
];

export function QuickConceptBanner() {
  const { easyMode, toggleEasyMode } = useEasyGuide();
  const [manualOpen, setManualOpen] = useState(false);
  const open = easyMode || manualOpen;

  return (
    <section className="card overflow-hidden" aria-label="30초 메시지 브로커 개념">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6">
        <button
          type="button"
          onClick={() => setManualOpen((v) => !v)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-kafka/30 bg-kafka/10 text-indigo-300">
            <BookOpen className="h-3.5 w-3.5" aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="text-sm font-semibold text-slate-100">메시지 브로커가 처음이라면?</span>
            <span className="ml-2 hidden text-xs text-slate-400 sm:inline">
              왜 서버 앞에 대기열을 두고, Kafka · Redis · RabbitMQ를 비교하는지 30초 만에 보기
            </span>
          </span>
          <ChevronDown
            className={`ml-auto h-4 w-4 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
            aria-hidden
          />
        </button>

        <button
          type="button"
          onClick={toggleEasyMode}
          aria-pressed={easyMode}
          className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition ${
            easyMode
              ? 'border-kafka/40 bg-kafka/15 text-indigo-200'
              : 'border-line bg-elevated/70 text-slate-400 hover:border-line-focus hover:text-slate-200'
          }`}
        >
          {easyMode ? '쉬운 설명 ON' : '모든 페이지 쉬운 설명 켜기'}
        </button>
      </div>

      {open && (
        <div className="animate-feed-in border-t border-line bg-canvas/40 px-4 py-4 sm:px-6 sm:py-5">
          <div className="grid gap-3 md:grid-cols-3">
            {STEPS.map((item, idx) => {
              const Icon = item.icon;
              return (
                <div key={item.step} className="relative flex flex-col rounded-xl border border-line bg-surface/80 p-4">
                  <div className="flex items-center justify-between">
                    <span className="num text-[11px] font-semibold text-slate-500">STEP {item.step}</span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-elevated text-slate-300">
                      <Icon className="h-3.5 w-3.5" aria-hidden />
                    </span>
                  </div>
                  <h3 className="mt-2.5 text-sm font-semibold text-white">{item.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">{item.desc}</p>
                  {idx < STEPS.length - 1 && (
                    <ArrowRight
                      className="pointer-events-none absolute -right-2.5 top-1/2 hidden h-4 w-4 -translate-y-1/2 text-slate-600 md:block"
                      aria-hidden
                    />
                  )}
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-400">
            비유하자면 손님이 몰리는 식당의 <strong className="font-medium text-slate-200">번호표·주문서 판</strong>입니다.
            같은 주문서 판이라도 <strong className="text-kafka">장부처럼 영구 보관(Kafka)</strong>할지,{' '}
            <strong className="text-redis">초고속 화이트보드(Redis)</strong>로 쓸지,{' '}
            <strong className="text-rabbit">우체국 분류센터(RabbitMQ)</strong>처럼 라우팅·격리할지에 따라 선택이 달라집니다.
          </p>
        </div>
      )}
    </section>
  );
}
