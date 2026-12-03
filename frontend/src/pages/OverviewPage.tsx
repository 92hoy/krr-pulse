import { BROKER_META, BROKER_TONE } from '../lib/brokers';
import type { BrokerId } from '../types/brokerArena';

const EXPERIMENTS: { hash: string; icon: string; tone: string; border: string; eyebrow: string; title: string; text: string }[] = [
  {
    hash: '#/race',
    icon: '⚡',
    tone: 'text-slate-300',
    border: 'hover:border-line-focus',
    eyebrow: '01 · 세 브로커 공통',
    title: '동시 주문 2,000건 레이스',
    text: '같은 부하에서 처리량·백로그·완주 시간을 비교하고, 컨슈머 지연을 걸어 차이를 키워 봅니다.',
  },
  {
    hash: '#/kafka',
    icon: '⏪',
    tone: 'text-kafka',
    border: 'hover:border-kafka/50',
    eyebrow: '02 · Apache Kafka',
    title: '오프셋 되감기 재처리',
    text: '소비가 끝난 로그를 새 컨슈머 그룹이 다시 읽어도 기존 서비스의 오프셋은 그대로입니다.',
  },
  {
    hash: '#/redis',
    icon: '🔥',
    tone: 'text-redis',
    border: 'hover:border-redis/50',
    eyebrow: '03 · Redis Streams',
    title: '초저지연 스파이크',
    text: '10,000건 버스트의 서브 밀리초 지연과 MAXLEN 트리밍으로 메모리 상한을 확인합니다.',
  },
  {
    hash: '#/rabbitmq',
    icon: '☠️',
    tone: 'text-rabbit',
    border: 'hover:border-rabbit/50',
    eyebrow: '04 · RabbitMQ',
    title: 'DLQ 격리 & 일괄 복구',
    text: '불량 주문 50건이 재시도 후 DLQ로 격리되고, 페이로드를 검사한 뒤 일괄 복구됩니다.',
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

export function OverviewPage() {
  return (
    <div className="flex flex-col gap-8">
      <section className="card relative overflow-hidden px-5 py-10 sm:px-10 sm:py-14">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-32 right-[-10%] h-80 w-[70%] bg-[radial-gradient(closest-side,rgb(99_102_241/0.22),transparent),radial-gradient(closest-side,rgb(16_185_129/0.14),transparent)] blur-2xl"
        />
        <div className="relative max-w-3xl">
          <div className="flex flex-wrap gap-2 text-xs font-semibold">
            {BROKER_ORDER.map((b) => (
              <span key={b} className={`rounded-full border px-2.5 py-1 ${BROKER_TONE[b].border} ${BROKER_TONE[b].soft} ${BROKER_TONE[b].text}`}>
                {BROKER_META[b].name}
              </span>
            ))}
          </div>
          <h1 className="mt-5 text-3xl font-bold leading-tight tracking-tight text-white sm:text-5xl">
            동시 주문 2,000건이 몰리면,
            <br />
            <span className="bg-gradient-to-r from-kafka via-redis to-rabbit bg-clip-text text-transparent">세 브로커는 어떻게 다를까?</span>
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-slate-400 sm:text-base">
            같은 부하에서 처리량과 대기열을 실시간으로 비교하고, 속도만으로는 보이지 않는 각 브로커의 설계상 강점(로그 재처리 · 초저지연 · DLQ
            격리/복구)을 버튼 한 번으로 직접 실행해 보는 관제 대시보드입니다.
          </p>
          <div className="mt-7 flex flex-col gap-2.5 sm:flex-row">
            <a
              href="#/race"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-kafka via-redis to-rabbit px-5 py-3 text-sm font-semibold text-white shadow-[0_8px_30px_-10px_rgb(99_102_241/0.7)] hover:brightness-110"
            >
              ⚡ 레이스 시작하기
            </a>
            <a
              href="#/rabbitmq"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-elevated px-5 py-3 text-sm font-semibold text-slate-200 hover:border-line-focus"
            >
              장애 복구 시연 보기 →
            </a>
          </div>
        </div>
      </section>

      <section aria-labelledby="exp-title">
        <h2 id="exp-title" className="px-1 text-lg font-semibold text-white">
          실험 4가지
        </h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {EXPERIMENTS.map((e) => (
            <a key={e.hash} href={e.hash} className={`card group flex flex-col p-5 transition ${e.border}`}>
              <div className="flex items-center justify-between">
                <span className={`text-xs font-semibold ${e.tone}`}>{e.eyebrow}</span>
                <span className="text-xl" aria-hidden>
                  {e.icon}
                </span>
              </div>
              <h3 className="mt-3 font-semibold text-white">{e.title}</h3>
              <p className="mt-1.5 flex-1 text-sm leading-relaxed text-slate-400">{e.text}</p>
              <span className="mt-4 text-sm font-medium text-slate-300 group-hover:text-white">실행해 보기 →</span>
            </a>
          ))}
        </div>
      </section>

      <section className="card p-5 sm:p-6" aria-labelledby="cmp-title">
        <h2 id="cmp-title" className="text-lg font-semibold text-white">
          한눈에 보는 비교
        </h2>
        {/* Desktop: table · Mobile: stacked cards */}
        <table className="mt-4 hidden w-full text-sm md:table">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wider text-slate-500">
              <th className="w-36 pb-3 font-medium" />
              {BROKER_ORDER.map((b) => (
                <th key={b} className={`pb-3 font-semibold normal-case tracking-normal ${BROKER_TONE[b].text}`}>
                  {BROKER_META[b].name}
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
              <div className={`font-semibold ${BROKER_TONE[b].text}`}>{BROKER_META[b].name}</div>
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

      <p className="px-1 text-xs leading-relaxed text-slate-500">
        ℹ️ 공개 사이트는 백엔드 없이 브라우저 내장 DEMO 엔진으로 동작하며, 화면의 수치는 브로커별 특성을 표현한 시뮬레이션 값입니다. 로컬 Docker로 백엔드를
        띄우면 같은 화면이 실제 브로커에 연결된 LIVE 모드로 전환됩니다.
      </p>
    </div>
  );
}
