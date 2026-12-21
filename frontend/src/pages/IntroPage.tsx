import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Coffee,
  Cpu,
  Database,
  ExternalLink,
  Gauge,
  HardDrive,
  Layers,
  LayoutGrid,
  Lock,
  Radio,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Workflow,
  Zap,
} from 'lucide-react';
import {
  siApachekafka,
  siCloudflareworkers,
  siDocker,
  siGithubactions,
  siGooglegemini,
  siK6,
  siRabbitmq,
  siReact,
  siRedis,
  siSpringboot,
  siTailwindcss,
  siTypescript,
  siVite,
  siZod,
} from 'simple-icons';
import type { ComponentType } from 'react';
import { BrokerLogo } from '../components/icons';
import { REPO_URL } from '../components/layout/SiteHeader';
import { AI_EVAL } from '../content/aiEval';
import { BROKER_META, BROKER_TONE } from '../lib/brokers';
import { AI_HASH, OVERVIEW_HASH } from '../lib/routes';
import type { ArenaState, BrokerId } from '../types/brokerArena';

interface BrandIconData {
  path: string;
  title: string;
}

interface TechChip {
  label: string;
  brand?: BrandIconData;
  icon?: ComponentType<{ className?: string }>;
  color: string;
  featured?: boolean;
}

interface StackRow {
  icon: ComponentType<{ className?: string }>;
  tone: string;
  category: string;
  summary: string;
  chips: TechChip[];
}

const CORE_FEATURES = [
  '⚡ 2,000건 동시 레이스',
  '⏪ 재처리 · 스파이크 · DLQ 격리',
  '🤖 Gemini AI 상담 · 병목 진단',
  '🛡️ 엣지 WAF(5) · Rate Limit(1)',
];

const ARCH_PILLARS = [
  { label: '아키텍처 방식', value: 'Event-Driven Hybrid', sub: 'Dual LIVE/DEMO + Edge BFF' },
  { label: '통신 · 정합성', value: 'REST + SSE 스트리밍', sub: 'runId 필터 · eventId 중복제거' },
  { label: '데이터 · 저장소', value: 'Stateless (No RDB)', sub: '브로커 로그 + Edge 24h 캐시' },
];

const STACK_ROWS: StackRow[] = [
  {
    icon: Sparkles,
    tone: 'border-indigo-400/30 bg-indigo-500/15 text-indigo-300',
    category: '생성형 AI · LLM',
    summary: '자연어 워크로드 상담 · 조건 추천 · SSE 병목 진단',
    chips: [
      { label: 'Google Gemini (@google/genai)', brand: siGooglegemini, color: '#A78BFA', featured: true },
      { label: 'gemini-4-hydrogen / 3.5-flash-lite 폴백', icon: Workflow, color: '#818CF8' },
      { label: 'Structured JSON + Zod', brand: siZod, color: '#60A5FA', featured: true },
      { label: '서버 수치 환각 검증(Grounding)', icon: ShieldCheck, color: '#34D399' },
      { label: '0토큰 오프토픽 가드레일', icon: ShieldAlert, color: '#F59E0B' },
      { label: `평가셋 ${AI_EVAL.latest.passed}/${AI_EVAL.latest.total}`, icon: CheckCircle2, color: '#10B981' },
    ],
  },
  {
    icon: Server,
    tone: 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300',
    category: '백엔드 서버',
    summary: '단일 Spring 서버에서 3종 브로커 병렬 발행 · 소비 및 SSE 중계',
    chips: [
      { label: 'Java 21', icon: Coffee, color: '#F97316', featured: true },
      { label: 'Spring Boot 4.2 (WebMVC · Actuator)', brand: siSpringboot, color: '#6DB33F', featured: true },
      { label: 'kafka-clients · Lettuce · amqp-client 직접 제어', icon: Layers, color: '#94A3B8' },
      { label: 'SSE 실시간 중계', icon: Radio, color: '#34D399' },
    ],
  },
  {
    icon: Database,
    tone: 'border-amber-400/30 bg-amber-500/15 text-amber-300',
    category: '메시지 브로커 · 저장소',
    summary: 'RDB 없이 브로커 자체 저장 모델과 Edge 캐시만으로 상태 유지',
    chips: [
      { label: 'Apache Kafka 3.9 (KRaft)', brand: siApachekafka, color: '#818CF8', featured: true },
      { label: 'Redis 7.4 (Streams)', brand: siRedis, color: '#EF4444', featured: true },
      { label: 'RabbitMQ 4.1 (AMQP · DLX)', brand: siRabbitmq, color: '#FF6600', featured: true },
      { label: 'Workers Cache API (24h SHA-256)', icon: HardDrive, color: '#F59E0B' },
    ],
  },
  {
    icon: LayoutGrid,
    tone: 'border-sky-400/30 bg-sky-500/15 text-sky-300',
    category: '프론트엔드',
    summary: '백엔드 유무에 관계없이 동일 이벤트 스키마로 동작하는 관제 UI',
    chips: [
      { label: 'React 19', brand: siReact, color: '#61DAFB', featured: true },
      { label: 'TypeScript 5.9', brand: siTypescript, color: '#3B82F6', featured: true },
      { label: 'Vite 8', brand: siVite, color: '#818CF8', featured: true },
      { label: 'Tailwind CSS 4', brand: siTailwindcss, color: '#06B6D4', featured: true },
      { label: '반응형 다크 SPA', icon: LayoutGrid, color: '#94A3B8' },
    ],
  },
  {
    icon: ShieldCheck,
    tone: 'border-violet-400/30 bg-violet-500/15 text-violet-300',
    category: '클라우드 · 보안 · CI/CD',
    summary: 'Cloudflare Workers 엣지 게이트웨이 + 자동 테스트/배포 파이프라인',
    chips: [
      { label: 'Cloudflare Workers (Assets + run_worker_first)', brand: siCloudflareworkers, color: '#F38020', featured: true },
      { label: '커스텀 WAF 5규칙 · IP Rate Limit 1규칙', icon: Lock, color: '#A78BFA' },
      { label: 'Docker Compose', brand: siDocker, color: '#2496ED', featured: true },
      { label: 'GitHub Actions CI', brand: siGithubactions, color: '#38BDF8', featured: true },
    ],
  },
  {
    icon: Gauge,
    tone: 'border-rose-400/30 bg-rose-500/15 text-rose-300',
    category: '성능 벤치마크',
    summary: '실제 컨테이너 부하 실측치를 대시보드와 AI 근거 인용에 그대로 연결',
    chips: [
      { label: 'k6 (50 VU · 2,000건 HTTP 실측)', brand: siK6, color: '#A78BFA', featured: true },
      { label: '내장 워커풀 중앙값 측정', icon: Activity, color: '#FB7185' },
      { label: '실측 데이터 AI 근거 인용', icon: Zap, color: '#F472B6' },
    ],
  },
];

function TechChipBadge({ chip }: { chip: TechChip }) {
  const Icon = chip.icon;
  return (
    <span
      className={`num inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] leading-none transition ${
        chip.featured ? 'font-medium shadow-sm' : ''
      }`}
      style={{
        backgroundColor: `${chip.color}${chip.featured ? '24' : '12'}`,
        borderColor: `${chip.color}${chip.featured ? '66' : '38'}`,
        color: chip.featured ? '#F8FAFC' : '#E2E8F0',
      }}
    >
      {chip.brand ? (
        <svg
          role="img"
          viewBox="0 0 24 24"
          className="h-3.5 w-3.5 shrink-0"
          style={{ color: chip.color }}
          fill="currentColor"
          aria-hidden
        >
          <path d={chip.brand.path} />
        </svg>
      ) : Icon ? (
        <span style={{ color: chip.color }} className="inline-flex shrink-0">
          <Icon className="h-3.5 w-3.5" aria-hidden />
        </span>
      ) : null}
      <span>{chip.label}</span>
    </span>
  );
}

const SNAPSHOT_BARS: { broker: BrokerId; latency: string; tps: string; barWidth: number }[] = [
  { broker: 'REDIS_STREAMS', latency: '29.4 ms', tps: '1,800 TPS', barWidth: 96 },
  { broker: 'KAFKA', latency: '40.9 ms', tps: '1,788 TPS', barWidth: 94 },
  { broker: 'RABBITMQ', latency: '513.2 ms', tps: '1,744 TPS', barWidth: 91 },
];

export function IntroPage({ state }: { state: ArenaState }) {
  const isLive = state.connection === 'LIVE';

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-hidden bg-canvas text-slate-200">
      {/* Ambient tricolor glow + faint dot-grid texture */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_80%_45%_at_50%_-10%,rgb(99_102_241/0.18),transparent_65%),radial-gradient(ellipse_55%_40%_at_85%_15%,rgb(16_185_129/0.10),transparent_60%),radial-gradient(ellipse_50%_35%_at_15%_20%,rgb(245_158_11/0.08),transparent_60%)]"
      />
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 opacity-30 [background-image:radial-gradient(rgb(255_255_255/0.12)_1px,transparent_1px)] [background-size:24px_24px] [mask-image:radial-gradient(ellipse_75%_65%_at_50%_20%,black,transparent)]"
      />

      {/* Minimal Cover Header */}
      <header className="relative z-10 border-b border-white/[0.07] bg-canvas/70 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:h-16 sm:px-6">
          <div className="flex items-center gap-2.5">
            <img src="/favicon.svg" alt="" className="h-8 w-8 rounded-lg ring-1 ring-line" />
            <span className="text-[15px] font-bold tracking-tight text-white">KRR Pulse</span>
            <span className="rounded-full border border-indigo-400/30 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-indigo-200">
              PORTFOLIO
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border border-line bg-surface/80 px-2.5 py-1 text-[11px] font-medium text-slate-300 sm:inline-flex">
              <span
                className={`h-1.5 w-1.5 rounded-full animate-pulse-dot ${isLive ? 'bg-success' : 'bg-redis'}`}
                aria-hidden
              />
              {isLive ? 'LIVE 연결' : 'DEMO 즉시 실행'}
            </span>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface/80 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-line-focus hover:text-white"
            >
              <span>GitHub</span>
              <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
            <a
              href={OVERVIEW_HASH}
              className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-kafka via-redis to-rabbit px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:brightness-110 lg:hidden"
            >
              <span>접속하기</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </a>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-4 py-8 sm:px-6 sm:py-10 lg:py-12">
        {/* Center Top: Page Title + Core Features */}
        <section className="mx-auto max-w-3xl text-center" aria-labelledby="cover-title">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-surface/80 px-3 py-1 text-[11px] font-semibold tracking-wider text-slate-300">
            <span className="h-1.5 w-1.5 rounded-full bg-kafka" aria-hidden />
            PORTFOLIO · MESSAGE BROKER BENCHMARK &amp; AI ADVISOR
          </div>

          <h1 id="cover-title" className="mt-4 text-4xl font-extrabold tracking-tight text-white sm:text-5xl lg:text-[54px] lg:leading-[1.08]">
            KRR{' '}
            <span className="bg-gradient-to-r from-kafka via-redis to-rabbit bg-clip-text text-transparent">
              Pulse
            </span>
          </h1>

          <p className="mx-auto mt-3.5 max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">
            Apache Kafka · Redis Streams · RabbitMQ의 처리량·지연·재처리·장애 격리를 실시간 비교하고,{' '}
            Gemini AI로 워크로드 맞춤 브로커 추천과 병목 진단을 제공하는 풀스택 관제 대시보드
          </p>

          <ul className="mt-5 flex flex-wrap items-center justify-center gap-2" aria-label="핵심 기능">
            {CORE_FEATURES.map((feat) => (
              <li
                key={feat}
                className="rounded-full border border-line bg-surface/85 px-3 py-1 text-xs font-medium text-slate-200 shadow-sm"
              >
                {feat}
              </li>
            ))}
          </ul>
        </section>

        {/* Center 2-Column Area: Left (Architecture & Tech Stack) + Right (Launch Portal) */}
        <section className="mt-8 grid items-start gap-6 lg:mt-10 lg:grid-cols-12" aria-label="구축 방식 및 접속 포털">
          {/* Left: How it was built & Tech Stack */}
          <div className="card p-5 sm:p-6 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-line bg-elevated text-indigo-300">
                  <Cpu className="h-4 w-4" aria-hidden />
                </span>
                <div>
                  <h2 className="text-base font-bold text-white sm:text-lg">아키텍처 &amp; 기술 스택</h2>
                  <p className="text-xs text-slate-400">어떻게 설계하고 무엇으로 구현했는지 한눈에 확인합니다.</p>
                </div>
              </div>
              <span className="rounded-full border border-line bg-canvas/70 px-2.5 py-1 text-[11px] font-medium text-slate-300">
                Full-Stack · Edge · GenAI
              </span>
            </div>

            {/* Architecture summary */}
            <div className="mt-4 rounded-xl border border-line bg-canvas/60 p-4">
              <div className="grid gap-2.5 sm:grid-cols-3">
                {ARCH_PILLARS.map((p) => (
                  <div key={p.label} className="rounded-lg border border-white/[0.06] bg-surface/75 px-3 py-2.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{p.label}</div>
                    <div className="mt-0.5 text-xs font-bold text-white sm:text-[13px]">{p.value}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">{p.sub}</div>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs leading-relaxed text-slate-300">
                단일 Spring Boot 4 서버가 Docker로 격리된 3종 브로커로 동일 주문을 팬아웃·소비해 SSE로 중계합니다. 공개 사이트는{' '}
                Cloudflare Workers 엣지에서 정적 SPA·보안 미들웨어·Gemini AI API를 서빙하며, 백엔드 없이도 브라우저 내장{' '}
                DEMO 엔진이 동일한 이벤트 스키마로 모든 실험을 재현합니다.
              </p>
            </div>

            {/* 6 Tech Stack categories */}
            <div className="mt-4 divide-y divide-white/[0.06]">
              {STACK_ROWS.map((row) => {
                const Icon = row.icon;
                return (
                  <div key={row.category} className="py-3 first:pt-1 last:pb-1">
                    <div className="flex items-start gap-2.5">
                      <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${row.tone}`}>
                        <Icon className="h-3.5 w-3.5" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                          <h3 className="text-xs font-bold text-white sm:text-[13px]">{row.category}</h3>
                          <span className="text-[11px] text-slate-400">{row.summary}</span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {row.chips.map((chip) => (
                            <TechChipBadge key={chip.label} chip={chip} />
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right: Launch Portal Card */}
          <aside className="card relative overflow-hidden p-5 sm:p-6 lg:sticky lg:top-6 lg:col-span-5" aria-label="대시보드 접속 포털">
            <div aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-kafka via-redis to-rabbit" />
            <div
              aria-hidden
              className="pointer-events-none -right-12 -top-12 absolute h-48 w-48 rounded-full bg-[radial-gradient(closest-side,rgb(99_102_241/0.22),transparent)] blur-xl"
            />

            <div className="relative space-y-5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-200">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse-dot" aria-hidden />
                  LIVE DEMO READY · 로그인 없이 바로 체험
                </span>
                <span className="num text-[11px] text-slate-500">v0.1 · Edge</span>
              </div>

              {/* Mini mission-control snapshot */}
              <div className="rounded-xl border border-line bg-canvas/70 p-4">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-300">k6 50 VU · E2E p95 실측 스냅샷</span>
                  <span className="num text-slate-500">2,000 orders</span>
                </div>
                <div className="mt-3 space-y-2.5">
                  {SNAPSHOT_BARS.map((item) => {
                    const meta = BROKER_META[item.broker];
                    const tone = BROKER_TONE[item.broker];
                    return (
                      <div key={item.broker}>
                        <div className="flex items-center justify-between text-xs">
                          <span className={`inline-flex items-center gap-1.5 font-semibold ${tone.text}`}>
                            <BrokerLogo broker={item.broker} className="h-3.5 w-3.5" />
                            {meta.short}
                          </span>
                          <span className="num text-[11px] text-slate-300">
                            <strong className="text-white">{item.latency}</strong>
                            <span className="mx-1 text-slate-600">·</span>
                            <span className="text-slate-400">{item.tps}</span>
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-elevated">
                          <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${item.barWidth}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Proof counters */}
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl border border-line bg-canvas/50 px-2 py-2.5">
                  <div className="num text-base font-bold text-white">4종</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">비교 실험</div>
                </div>
                <div className="rounded-xl border border-line bg-canvas/50 px-2 py-2.5">
                  <div className="num text-base font-bold text-emerald-300">
                    {AI_EVAL.latest.passed}/{AI_EVAL.latest.total}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400">AI 환각 평가</div>
                </div>
                <div className="rounded-xl border border-line bg-canvas/50 px-2 py-2.5">
                  <div className="num text-base font-bold text-indigo-200">5+1</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">WAF · Rate Limit</div>
                </div>
              </div>

              {/* Primary CTA */}
              <div className="space-y-2.5">
                <a
                  href={OVERVIEW_HASH}
                  className="group flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-kafka via-redis to-rabbit px-5 py-3.5 text-sm font-bold text-white shadow-[0_12px_32px_-10px_rgb(99_102_241/0.75)] transition hover:brightness-110 active:scale-[0.99] sm:text-base"
                >
                  <span>접속하기</span>
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </a>

                <div className="grid grid-cols-2 gap-2">
                  <a
                    href="#/lab/race"
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-elevated/70 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-line-focus hover:text-white"
                  >
                    <span aria-hidden>⚡</span> 레이스 바로 보기
                  </a>
                  <a
                    href={AI_HASH}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-kafka/35 bg-kafka/10 px-3 py-2 text-xs font-medium text-indigo-100 transition hover:border-kafka/60 hover:bg-kafka/20"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-indigo-300" aria-hidden />
                    AI 어드바이저
                  </a>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-[11px] text-slate-400">
                <span>별도 백엔드 없이 모든 실험과 AI 상담 체험 가능</span>
                <a
                  href={REPO_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-slate-300 hover:text-white"
                >
                  GitHub 코드 <ExternalLink className="h-3 w-3" aria-hidden />
                </a>
              </div>
            </div>
          </aside>
        </section>
      </main>

      <footer className="relative z-10 border-t border-white/[0.06] py-4 text-center text-[11px] text-slate-500">
        KRR Pulse Portfolio · Cloudflare Workers · Spring Boot 4 · Kafka · Redis Streams · RabbitMQ
      </footer>
    </div>
  );
}
