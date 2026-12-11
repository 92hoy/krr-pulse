import { ArrowRight, ChevronDown, ChevronUp, Compass, FlaskConical, Gauge, Layers, Sparkles } from 'lucide-react';
import { useEffect, useState, type ComponentType } from 'react';
import { InfoTip } from '../components/Term';
import { openSiteGuide } from '../components/layout/SiteGuide';
import { BROKER_META, BROKER_TONE } from '../lib/brokers';
import type { BrokerId } from '../types/brokerArena';
import type { RouteId } from '../lib/routes';
import { BrokerLogo, RouteIcon } from '../components/icons';
import { BenchmarkSection } from '../components/overview/BenchmarkSection';
import { BrokerAdvisorSection } from '../components/overview/BrokerAdvisorSection';
import { BrokerProfilesSection } from '../components/overview/BrokerProfilesSection';
import { QuickConceptBanner } from '../components/overview/QuickConceptBanner';
import { DiagnoseHandoff } from '../components/ai/DiagnoseHandoff';

type OverviewTabId = 'experiments' | 'profiles' | 'advisor' | 'benchmark';

const OVERVIEW_TABS: {
  id: OverviewTabId;
  label: string;
  badge: string;
  desc: string;
  icon: ComponentType<{ className?: string }>;
}[] = [
  { id: 'experiments', label: '실험 4가지', badge: '4종', desc: '동시 레이스 · 재처리 · 스파이크 · 격리', icon: FlaskConical },
  { id: 'profiles', label: '장단점 · 실사용', badge: '3종', desc: 'Kafka · Redis · RabbitMQ 선택 기준', icon: Layers },
  { id: 'advisor', label: '브로커 추천 진단', badge: '4문항', desc: '내 서비스 조건으로 1순위 찾기', icon: Compass },
  { id: 'benchmark', label: 'k6 실측 · 비교표', badge: '실측', desc: '로컬 Docker 50 VU 결과 & 스펙표', icon: Gauge },
];

const EXPERIMENTS: { hash: string; route: RouteId; eyebrow: string; title: string; text: string }[] = [
  {
    hash: '#/lab/race',
    route: 'race',
    eyebrow: '01 · 처리량',
    title: '동시 주문 2,000건 레이스',
    text: '같은 부하에서 처리량·백로그·완주 시간을 비교하고, 컨슈머 지연을 걸어 차이를 키워 봅니다.',
  },
  {
    hash: '#/lab/replay',
    route: 'replay',
    eyebrow: '02 · 재처리',
    title: '지나간 메시지 다시 읽기',
    text: 'Kafka는 전부, Redis는 남겨 둔 만큼, RabbitMQ는 0건. 소비가 끝난 2,000건을 다시 요청해 봅니다.',
  },
  {
    hash: '#/lab/spike',
    route: 'spike',
    eyebrow: '03 · 스파이크',
    title: '10,000건 버스트',
    text: '한꺼번에 몰린 트래픽에서 평균·p99 지연과 버스트 이후 각 브로커에 남는 데이터를 비교합니다.',
  },
  {
    hash: '#/lab/isolation',
    route: 'isolation',
    eyebrow: '04 · 장애 격리',
    title: '불량 메시지 격리 & 복구',
    text: 'DLX(RabbitMQ) · 재시도 토픽/DLT(Kafka) · PEL/XCLAIM(Redis)으로 불량 50건을 격리하고 복구합니다.',
  },
];

const COMPARE: { label: string; values: Record<BrokerId, string> }[] = [
  {
    label: '코어 구조',
    values: { KAFKA: '분산 커밋 로그 (append-only)', REDIS_STREAMS: '인메모리 스트림', RABBITMQ: 'AMQP Exchange → Queue' },
  },
  {
    label: '강점',
    values: { KAFKA: '대용량 처리 · 수평 확장', REDIS_STREAMS: '서브 밀리초 지연', RABBITMQ: '정교한 라우팅 · 개별 ACK' },
  },
  {
    label: '소비 후 재처리',
    values: { KAFKA: '오프셋 재설정으로 무제한', REDIS_STREAMS: 'MAXLEN 범위 안에서', RABBITMQ: 'ACK 후 큐에서 삭제' },
  },
  {
    label: '장애 격리',
    values: { KAFKA: '에러 토픽 직접 구성', REDIS_STREAMS: 'PEL · XCLAIM 직접 구현', RABBITMQ: 'DLX 기본 지원' },
  },
];

const BROKER_ORDER: BrokerId[] = ['KAFKA', 'REDIS_STREAMS', 'RABBITMQ'];

/** Three measured takeaways shown in the intro; details live in the tooltip. */
const TAKEAWAYS: { title: string; value: string; detail: string; tip: string; href: string }[] = [
  {
    title: '꼬리 지연',
    value: 'Redis 29.4 · Kafka 40.9 · RabbitMQ 513.2ms',
    detail: 'k6 50 VU p95 실측',
    tip: '주문 2,000건을 50 VU가 HTTP로 넣은 E2E p95 지연입니다. 처리량은 세 브로커 모두 약 1,750~1,800 TPS로 비슷했고, 차이는 지연에서 드러났습니다. (load-test/RESULTS.md)',
    href: '#/lab/race',
  },
  {
    title: '지난 메시지 재처리',
    value: 'Kafka 전부 · Redis 1,500건 · RabbitMQ 0건',
    detail: '소비 완료 후 다시 읽기',
    tip: 'Kafka는 오프셋을 되돌려 전부, Redis Streams는 MAXLEN 1,500으로 남겨 둔 만큼만, RabbitMQ는 ACK 후 큐에서 삭제되어 0건을 다시 읽습니다.',
    href: '#/lab/replay',
  },
  {
    title: '장애 격리 · 복구',
    value: 'RabbitMQ DLX 기본 지원',
    detail: 'Kafka DLT · Redis PEL 직접 구성',
    tip: '불량 메시지 50건을 RabbitMQ는 DLX(기본 기능), Kafka는 재시도 토픽/DLT, Redis Streams는 PEL · XCLAIM으로 격리한 뒤 일괄 복구합니다.',
    href: '#/lab/isolation',
  },
];

const INTRO_KEY = 'krr:intro-collapsed';

/**
 * Dashboard intro. Expanded: value prop, 3 measured takeaways and CTAs (incl. the AI advisor).
 * Collapsed: one compact line, remembered per browser, so returning visitors get straight to the data.
 */
function IntroHero() {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(INTRO_KEY) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(INTRO_KEY, collapsed ? '1' : '0');
    } catch {
      // private mode: keep it in memory only
    }
  }, [collapsed]);

  const toggle = (
    <button
      type="button"
      onClick={() => setCollapsed((c) => !c)}
      aria-expanded={!collapsed}
      aria-controls="intro-body"
      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-canvas/50 px-2.5 text-xs text-slate-300 transition hover:border-line-focus hover:text-white"
    >
      {collapsed ? <ChevronDown className="h-3.5 w-3.5" aria-hidden /> : <ChevronUp className="h-3.5 w-3.5" aria-hidden />}
      {collapsed ? '소개 펼치기' : '접기'}
    </button>
  );

  if (collapsed) {
    return (
      <section className="card flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:px-5" aria-label="프로젝트 소개 (접힘)">
        <p className="min-w-0 flex-1 text-sm text-slate-300">
          <span className="font-semibold text-white">KRR Pulse</span> · 같은 부하에서 Kafka · Redis Streams · RabbitMQ의 처리량 · 지연 · 재처리 · 장애 격리를 비교하는 관제 대시보드
        </p>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <a href="#/lab/race" className="inline-flex h-8 items-center rounded-lg bg-gradient-to-r from-kafka via-redis to-rabbit px-3 text-xs font-semibold text-white hover:brightness-110">
            ⚡ 레이스
          </a>
          <a href="#/ai" className="inline-flex h-8 items-center gap-1 rounded-lg border border-kafka/40 bg-kafka/15 px-3 text-xs font-semibold text-indigo-100 hover:bg-kafka/25">
            <Sparkles className="h-3.5 w-3.5" aria-hidden /> AI 어드바이저
          </a>
          {toggle}
        </div>
      </section>
    );
  }

  return (
    <section className="card relative overflow-hidden px-5 py-7 sm:px-9 sm:py-9" aria-label="프로젝트 소개">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-32 right-[-10%] h-80 w-[70%] bg-[radial-gradient(closest-side,rgb(99_102_241/0.22),transparent),radial-gradient(closest-side,rgb(16_185_129/0.14),transparent)] blur-2xl"
      />
      <div className="absolute right-4 top-4 sm:right-6 sm:top-6">{toggle}</div>
      <div id="intro-body" className="relative">
        <div className="max-w-3xl pr-24">
          <div className="flex flex-wrap gap-2 text-xs font-semibold">
            {BROKER_ORDER.map((b) => (
              <span
                key={b}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${BROKER_TONE[b].border} ${BROKER_TONE[b].soft} ${BROKER_TONE[b].text}`}
              >
                <BrokerLogo broker={b} className="h-3.5 w-3.5" />
                {BROKER_META[b].name}
              </span>
            ))}
          </div>
        </div>
        <div className="max-w-3xl">
          <h1 className="mt-4 text-2xl font-bold leading-tight tracking-tight text-white sm:text-4xl">
            동시 주문 2,000건이 몰리면,{' '}
            <span className="bg-gradient-to-r from-kafka via-redis to-rabbit bg-clip-text text-transparent">세 브로커는 어떻게 다를까?</span>
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-400 sm:text-[15px]">
            같은 부하에서 처리량과 대기열을 실시간으로 비교하고, 속도만으로는 보이지 않는 각 브로커의 설계상 강점(로그 재처리 · 초저지연 · DLQ
            격리/복구)을 버튼 한 번으로 직접 실행해 보는 관제 대시보드입니다.
          </p>
        </div>

        {/* Mobile: swipeable row so the three takeaways don't push the CTAs below the fold. */}
        <ul
          className="-mx-5 mt-5 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-5 pb-1 [scrollbar-width:none] sm:-mx-9 sm:px-9 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0 [&::-webkit-scrollbar]:hidden"
          aria-label="핵심 결과 3가지"
        >
          {TAKEAWAYS.map((t, i) => (
            <li key={t.title} className="flex min-w-[80%] snap-start items-start gap-3 rounded-xl border border-white/10 bg-canvas/50 px-3.5 py-3 sm:min-w-[45%] md:min-w-0">
              <span className="num mt-0.5 text-[11px] font-semibold text-slate-500">0{i + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1 text-xs font-semibold text-slate-300">
                  {t.title}
                  <InfoTip label={t.title}>{t.tip}</InfoTip>
                </div>
                <a href={t.href} className="mt-0.5 block text-sm font-semibold text-white hover:text-indigo-200">
                  {t.value}
                </a>
                <div className="text-[11px] text-slate-500">{t.detail}</div>
              </div>
            </li>
          ))}
        </ul>

        <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
          <a
            href="#/lab/race"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-kafka via-redis to-rabbit px-5 py-2.5 text-sm font-semibold text-white shadow-[0_8px_30px_-10px_rgb(99_102_241/0.7)] hover:brightness-110"
          >
            ⚡ 레이스 시작하기
          </a>
          <a
            href="#/ai"
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-kafka/40 bg-kafka/15 px-5 py-2.5 text-sm font-semibold text-indigo-100 hover:bg-kafka/25"
          >
            <Sparkles className="h-4 w-4" aria-hidden /> 내 서비스엔 뭐가 맞을까? AI에게 묻기
          </a>
          <a
            href="#/lab/isolation"
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-elevated px-5 py-2.5 text-sm font-semibold text-slate-200 hover:border-line-focus"
          >
            장애 복구 시연 보기 →
          </a>
          <button
            type="button"
            onClick={openSiteGuide}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-400 underline-offset-4 hover:text-white hover:underline"
          >
            처음이라면 1분 둘러보기
          </button>
        </div>
      </div>
    </section>
  );
}

export function OverviewPage({ onDiagnose }: { onDiagnose?: () => void }) {
  const [activeTab, setActiveTab] = useState<OverviewTabId>('experiments');
  const activeIdx = OVERVIEW_TABS.findIndex((t) => t.id === activeTab);
  const nextTab = OVERVIEW_TABS[(activeIdx + 1) % OVERVIEW_TABS.length];

  return (
    <div className="flex flex-col gap-5">
      <IntroHero />

      <QuickConceptBanner />

      {/* Overview section switcher: makes all 4 contents immediately visible without scrolling */}
      <div
        role="tablist"
        aria-label="개요 콘텐츠 탐색"
        className="grid grid-cols-2 gap-2 rounded-2xl border border-line bg-surface/90 p-1.5 lg:grid-cols-4"
      >
        {OVERVIEW_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`relative flex flex-col items-start rounded-xl border px-3.5 py-2.5 text-left transition ${
                active
                  ? 'border-line-focus bg-elevated text-white shadow-sm'
                  : 'border-transparent bg-transparent text-slate-400 hover:bg-white/[0.03] hover:text-slate-200'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold sm:text-sm">
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-indigo-300' : 'text-slate-500'}`} aria-hidden />
                  <span>{tab.label}</span>
                </span>
                <span
                  className={`num rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                    active ? 'bg-kafka/20 text-indigo-200' : 'bg-canvas/70 text-slate-500'
                  }`}
                >
                  {tab.badge}
                </span>
              </div>
              <span className="mt-1 hidden truncate text-[11px] text-slate-500 sm:block">{tab.desc}</span>
              {active && (
                <span
                  aria-hidden
                  className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-gradient-to-r from-kafka via-redis to-rabbit"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Active tab panel */}
      <div key={activeTab} role="tabpanel" className="animate-feed-in flex flex-col gap-5">
        {activeTab === 'experiments' && (
          <section aria-labelledby="exp-title">
            <h2 id="exp-title" className="sr-only">
              실험 4가지 · 모두 세 브로커 동시 비교
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {EXPERIMENTS.map((e) => (
                <a key={e.hash} href={e.hash} className="card group flex flex-col p-5 transition hover:border-line-focus">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-400">{e.eyebrow}</span>
                    <span
                      className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-elevated text-slate-200 group-hover:text-white"
                      aria-hidden
                    >
                      <RouteIcon route={e.route} className="h-[18px] w-[18px]" />
                    </span>
                  </div>
                  <h3 className="mt-3 font-semibold text-white">{e.title}</h3>
                  <p className="mt-1.5 flex-1 text-sm leading-relaxed text-slate-400">{e.text}</p>
                  <div className="mt-4 flex items-center justify-between">
                    <span className="text-sm font-medium text-slate-300 group-hover:text-white">실행해 보기 →</span>
                    <span className="flex gap-1.5" aria-label="세 브로커 비교">
                      {BROKER_ORDER.map((b) => (
                        <BrokerLogo key={b} broker={b} className="h-3.5 w-3.5" />
                      ))}
                    </span>
                  </div>
                </a>
              ))}
            </div>
          </section>
        )}

        {activeTab === 'profiles' && <BrokerProfilesSection />}

        {activeTab === 'advisor' && <BrokerAdvisorSection />}

        {activeTab === 'benchmark' && (
          <>
            <BenchmarkSection />
            {onDiagnose && (
              <DiagnoseHandoff
                onDiagnose={onDiagnose}
                hint="위 k6 실측값(또는 방금 실행한 레이스 · 스파이크 결과)을 AI 아키텍처 어드바이저로 넘겨 브로커별 병목 진단을 받습니다."
              />
            )}
            <section className="card p-5 sm:p-6" aria-labelledby="cmp-title">
              <h2 id="cmp-title" className="text-lg font-semibold text-white">
                한눈에 보는 스펙 비교
              </h2>
              {/* Desktop: table · Mobile: stacked cards */}
              <table className="mt-4 hidden w-full text-sm md:table">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wider text-slate-500">
                    <th className="w-36 pb-3 font-medium" />
                    {BROKER_ORDER.map((b) => (
                      <th key={b} className={`pb-3 font-semibold normal-case tracking-normal ${BROKER_TONE[b].text}`}>
                        <span className="inline-flex items-center gap-1.5">
                          <BrokerLogo broker={b} className="h-4 w-4" />
                          {BROKER_META[b].name}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {COMPARE.map((row) => (
                    <tr key={row.label} className="border-t border-line">
                      <th className="py-3 text-left font-medium text-slate-400">{row.label}</th>
                      {BROKER_ORDER.map((b) => (
                        <td key={b} className="py-3 pr-4 text-slate-200">
                          {row.values[b]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-4 grid gap-3 md:hidden">
                {BROKER_ORDER.map((b) => (
                  <div key={b} className="rounded-xl border border-line bg-elevated/60 p-4">
                    <div className={`flex items-center gap-2 font-semibold ${BROKER_TONE[b].text}`}>
                      <BrokerLogo broker={b} className="h-4 w-4" />
                      {BROKER_META[b].name}
                    </div>
                    <dl className="mt-2 space-y-1.5 text-sm">
                      {COMPARE.map((row) => (
                        <div key={row.label} className="flex justify-between gap-3">
                          <dt className="shrink-0 text-slate-500">{row.label}</dt>
                          <dd className="text-right text-slate-200">{row.values[b]}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <p className="max-w-2xl text-xs leading-relaxed text-slate-500">
            ℹ️ 공개 사이트는 브라우저 내장 DEMO 엔진으로 동작하며, 로컬 Docker 백엔드를 띄우면 LIVE 모드로 자동 전환됩니다.
          </p>
          <button
            type="button"
            onClick={() => setActiveTab(nextTab.id)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-line bg-elevated/70 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-line-focus hover:text-white"
          >
            <span>다음: {nextTab.label}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}

