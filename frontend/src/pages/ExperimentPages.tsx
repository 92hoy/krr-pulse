import type { ReactNode } from 'react';
import type { ArenaActions } from '../hooks/useBrokerArena';
import type { ArenaState, BrokerId } from '../types/brokerArena';
import { RaceComparisonSection } from '../components/RaceComparisonSection';
import { TopControlBar } from '../components/TopControlBar';
import { IsolationComparison } from '../components/compare/IsolationComparison';
import { ReplayComparison } from '../components/compare/ReplayComparison';
import { SpikeComparison } from '../components/compare/SpikeComparison';
import { BrokerLogo } from '../components/icons';
import { EasyCallout } from '../components/EasyCallout';
import { DiagnoseHandoff } from '../components/ai/DiagnoseHandoff';
import { Term } from '../components/Term';
import { BROKER_META, BROKER_TONE } from '../lib/brokers';
import { Code, PageIntro } from './ExperimentLayout';

interface PageProps {
  state: ArenaState;
  actions: ArenaActions;
}

function Takeaways({ rows, footnote }: { rows: { broker: BrokerId; text: ReactNode }[]; footnote?: ReactNode }) {
  return (
    <section className="card p-5 sm:p-6" aria-label="정리">
      <h2 className="text-base font-semibold text-white">정리하면</h2>
      <ul className="mt-3 space-y-3">
        {rows.map((r) => (
          <li key={r.broker} className="flex gap-3 text-sm leading-relaxed text-slate-300">
            <BrokerLogo broker={r.broker} className="mt-0.5 h-4 w-4" />
            <span>
              <span className={`font-semibold ${BROKER_TONE[r.broker].text}`}>{BROKER_META[r.broker].short}</span> — {r.text}
            </span>
          </li>
        ))}
      </ul>
      {footnote && <p className="mt-4 border-t border-line pt-3 text-xs leading-relaxed text-slate-500">{footnote}</p>}
    </section>
  );
}

export function RacePage({ state, actions, onDiagnose }: PageProps & { onDiagnose?: () => void }) {
  return (
    <div className="flex flex-col gap-5">
      <PageIntro
        eyebrow="Experiment 01 · Throughput"
        title="동시 주문 2,000건 레이스"
        description={
          <>
            같은 주문 2,000건을 세 브로커에 동시에 발행하고, 컨슈머가 모두 소진할 때까지의 처리량(<Term k="TPS">TPS</Term>)과{' '}
            <Term k="BACKLOG">백로그</Term>를 실시간으로 비교합니다. 컨슈머 지연을 켜면 백로그가 쌓이는 속도의 차이가 드러납니다.
          </>
        }
      />
      <EasyCallout route="race" />
      <TopControlBar
        state={state}
        actions={{
          ...actions,
          // On phones the lanes sit below the controls: bring them into view.
          fireRace: async () => {
            const started = actions.fireRace();
            if (window.matchMedia('(max-width: 767px)').matches) {
              document.getElementById('race-board')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
            await started;
          },
        }}
      />
      <RaceComparisonSection state={state} />
      {onDiagnose && <DiagnoseHandoff onDiagnose={onDiagnose} />}
    </div>
  );
}

export function ReplayPage({ state, actions }: PageProps) {
  return (
    <div className="flex flex-col gap-5">
      <PageIntro
        eyebrow="Experiment 02 · Replay"
        title="이미 처리한 메시지를 다시 읽을 수 있을까?"
        description="장애 후 누락 구간 재처리, 새 서비스의 과거 데이터 백필처럼 ‘지나간 메시지’가 다시 필요할 때 세 브로커가 무엇을 돌려줄 수 있는지 비교합니다."
      />
      <EasyCallout route="replay" />
      <ReplayComparison replay={state.replay} onReplay={actions.replay} />
      <Takeaways
        rows={[
          { broker: 'KAFKA', text: <>로그 자체가 저장소입니다. <Code>seek</Code>만으로 원하는 시점부터 전부 다시 읽고, 다른 컨슈머 그룹의 오프셋은 건드리지 않습니다.</> },
          { broker: 'REDIS_STREAMS', text: <>스트림에 남아 있는 범위만 <Code>XRANGE</Code>로 다시 읽습니다. 메모리를 아끼려고 MAXLEN으로 자른 만큼은 돌아오지 않습니다.</> },
          { broker: 'RABBITMQ', text: <>큐는 전달이 목적이라 ACK된 메시지를 지웁니다. 재처리가 필요하면 별도 저장소나 Streams 플러그인이 있어야 합니다.</> },
        ]}
      />
    </div>
  );
}

export function SpikePage({ state, actions, onDiagnose }: PageProps & { onDiagnose?: () => void }) {
  return (
    <div className="flex flex-col gap-5">
      <PageIntro
        eyebrow="Experiment 03 · Spike"
        title="트래픽이 한순간에 몰리면?"
        description={
          <>
            주문 10,000건 버스트에서 세 브로커의 평균·<Term k="P99">p99</Term> 지연과, 버스트가 지나간 뒤 브로커에 무엇이 남는지(보존
            방식)를 비교합니다.
          </>
        }
      />
      <EasyCallout route="spike" />
      <SpikeComparison spike={state.spike} onSpike={actions.spike} />
      {onDiagnose && <DiagnoseHandoff onDiagnose={onDiagnose} />}
      <Takeaways
        rows={[
          { broker: 'REDIS_STREAMS', text: '메모리 처리로 지연이 가장 낮습니다. 대신 MAXLEN을 넘은 오래된 이벤트는 버려지므로 짧은 보존이면 충분한 이벤트에 맞습니다.' },
          { broker: 'KAFKA', text: '배치 fetch 때문에 지연은 몇 ms 생기지만 모든 메시지를 디스크에 남겨, 처리량과 재처리 가능성이 함께 필요할 때 맞습니다.' },
          { broker: 'RABBITMQ', text: '메시지마다 전달과 ACK를 거쳐 지연이 가장 크지만, 개별 확인과 라우팅이 중요한 업무 메시지에 맞습니다.' },
        ]}
        footnote={<>지연 수치는 DEMO 시뮬레이션 프로파일입니다. 로컬 Docker 환경의 k6 실측 결과는 저장소의 <Code>load-test/RESULTS.md</Code>에 있습니다.</>}
      />
    </div>
  );
}

export function IsolationPage({ state, actions, onOpenDlq }: PageProps & { onOpenDlq: (b: BrokerId) => void }) {
  return (
    <div className="flex flex-col gap-5">
      <PageIntro
        eyebrow="Experiment 04 · Fault isolation"
        title="불량 메시지를 어떻게 격리하고 복구할까?"
        description={
          <>
            처리할 수 없는 주문이 섞여 들어와도 정상 흐름은 막히지 않아야 합니다. 세 브로커가 불량 메시지를 재시도하고{' '}
            <Term k="DLQ">격리</Term>하는 방식과, 격리된 메시지를 복구하는 과정을 비교합니다.
          </>
        }
      />
      <EasyCallout route="isolation" />
      <IsolationComparison dlq={state.dlq} onPoison={actions.poison} onReplay={actions.dlqReplay} onOpen={onOpenDlq} />
      <Takeaways
        rows={[
          { broker: 'RABBITMQ', text: 'DLX가 브로커 기능이라 설정만으로 재시도 횟수 추적과 격리가 됩니다. 셋 중 가장 적은 코드로 끝납니다.' },
          { broker: 'KAFKA', text: '브로커에 DLQ가 없어 컨슈머가 retry 토픽과 DLT로 직접 보냅니다. 대신 격리된 메시지도 로그로 오래 남아 나중에 다시 읽을 수 있습니다.' },
          { broker: 'REDIS_STREAMS', text: 'PEL이 미확인 메시지를 기억해 주지만, 재전달·횟수 판단·격리 스트림 이동은 모두 직접 구현해야 합니다.' },
        ]}
      />
    </div>
  );
}
