import type { ArenaActions } from '../hooks/useBrokerArena';
import type { ArenaState } from '../types/brokerArena';
import { RaceComparisonSection } from '../components/RaceComparisonSection';
import { TopControlBar } from '../components/TopControlBar';
import { KafkaReplayCard } from '../components/cards/KafkaReplayCard';
import { RabbitDlqCard } from '../components/cards/RabbitDlqCard';
import { RedisSpikeCard } from '../components/cards/RedisSpikeCard';
import { Code, Explainer, ExperimentLayout, PageIntro } from './ExperimentLayout';

interface PageProps {
  state: ArenaState;
  actions: ArenaActions;
}

export function RacePage({ state, actions }: PageProps) {
  return (
    <div className="flex flex-col gap-5">
      <PageIntro
        eyebrow="Experiment 01 · Throughput"
        eyebrowTone="text-slate-400"
        title="동시 주문 2,000건 레이스"
        description="같은 주문 2,000건을 세 브로커에 동시에 발행하고, 컨슈머가 모두 소진할 때까지의 처리량(TPS)과 백로그를 실시간으로 비교합니다. 컨슈머 지연을 켜면 백로그가 쌓이는 속도의 차이가 드러납니다."
      />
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
    </div>
  );
}

export function KafkaPage({ state, actions }: PageProps) {
  return (
    <ExperimentLayout
      intro={
        <PageIntro
          eyebrow="Experiment 02 · Apache Kafka"
          eyebrowTone="text-kafka"
          title="오프셋 되감기로 재처리"
          description="Kafka는 메시지를 소비한 뒤에도 커밋 로그에 보존합니다. 새 컨슈머 그룹이 오프셋 #1,000으로 되감아 과거 주문을 다시 읽어도, 기존 서비스의 커밋 오프셋은 바뀌지 않습니다."
        />
      }
      main={<KafkaReplayCard kafka={state.kafka} onReplay={actions.kafkaReplay} />}
      explainer={
        <Explainer
          sections={[
            {
              title: '어떻게 동작하나',
              points: [
                <>토픽은 append-only 로그이고, 소비 여부와 상관없이 보존 기간 동안 남습니다.</>,
                <>컨슈머 그룹마다 오프셋을 따로 커밋하므로 그룹끼리 서로 영향을 주지 않습니다.</>,
                <>
                  재처리는 새 그룹에서 <Code>consumer.seek(partition, 1000)</Code>으로 시작 위치를 옮기는 것뿐입니다.
                </>,
              ],
            },
            {
              title: '언제 쓰나',
              points: ['장애 후 누락 구간 재처리', '새 서비스의 과거 데이터 백필', '감사·분석용 이벤트 재생'],
            },
            {
              title: '다른 브로커라면',
              points: [
                'RabbitMQ는 ACK된 메시지가 큐에서 사라져 되감을 수 없습니다.',
                'Redis Streams는 MAXLEN 범위 안에서만 다시 읽을 수 있습니다.',
              ],
            },
          ]}
        />
      }
    />
  );
}

export function RedisPage({ state, actions }: PageProps) {
  return (
    <ExperimentLayout
      intro={
        <PageIntro
          eyebrow="Experiment 03 · Redis Streams"
          eyebrowTone="text-redis"
          title="초저지연 스파이크 & 메모리 상한"
          description="10,000건 버스트를 인메모리 스트림으로 흘려 보내며 평균·p99 지연을 측정합니다. MAXLEN이 스트림 길이를 5,000건으로 고정해, 트래픽이 몰려도 메모리가 무한히 늘지 않습니다."
        />
      }
      main={<RedisSpikeCard redis={state.redis} onSpike={actions.redisSpike} />}
      explainer={
        <Explainer
          sections={[
            {
              title: '어떻게 동작하나',
              points: [
                <>
                  <Code>XADD orders:stream MAXLEN ~ 5000 *</Code>로 추가하면서 오래된 항목을 근사 트리밍합니다.
                </>,
                <>
                  컨슈머 그룹은 <Code>XREADGROUP</Code>으로 읽고 <Code>XACK</Code>으로 확인합니다. 미확인 메시지는 PEL에 남습니다.
                </>,
                '디스크 I/O 없이 메모리에서 처리하므로 서브 밀리초 지연이 나옵니다.',
              ],
            },
            {
              title: '언제 쓰나',
              points: ['실시간 알림·피드', '짧은 보존이면 충분한 이벤트 버퍼', '이미 Redis를 쓰는 서비스의 경량 큐'],
            },
            {
              title: '트레이드오프',
              points: ['MAXLEN을 넘은 오래된 이벤트는 사라집니다.', '긴 보존과 대용량 재처리는 Kafka가 더 적합합니다.'],
            },
          ]}
        />
      }
    />
  );
}

export function RabbitPage({ state, actions, onOpenDlq }: PageProps & { onOpenDlq: () => void }) {
  return (
    <ExperimentLayout
      intro={
        <PageIntro
          eyebrow="Experiment 04 · RabbitMQ"
          eyebrowTone="text-rabbit"
          title="불량 메시지 DLQ 격리 & 일괄 복구"
          description="정상 주문 150건 사이에 불량 주문 50건(음수 수량·PG 타임아웃)을 섞어 보냅니다. 불량 메시지는 3회 재시도 후 Dead Letter Queue로 격리되고, 정상 흐름은 막히지 않습니다. 격리된 메시지는 내용을 확인한 뒤 일괄 복구합니다."
        />
      }
      main={
        <RabbitDlqCard rabbit={state.rabbit} onPoison={actions.rabbitPoison} onReplay={actions.dlqReplay} onOpenDrawer={onOpenDlq} />
      }
      explainer={
        <Explainer
          sections={[
            {
              title: '어떻게 동작하나',
              points: [
                <>
                  처리에 실패하면 컨슈머가 <Code>nack(requeue=false)</Code>를 보내고, 큐에 설정된 DLX가 메시지를{' '}
                  <Code>orders.dlq</Code>로 옮깁니다.
                </>,
                <>
                  재시도 횟수는 <Code>x-death</Code> 헤더로 추적하고, 3회를 넘으면 격리합니다.
                </>,
                '음수 수량은 값을 보정한 뒤, PG 타임아웃은 재승인한 뒤 메인 큐로 재발행합니다.',
              ],
            },
            {
              title: '언제 쓰나',
              points: ['결제·주문처럼 메시지 하나도 잃으면 안 되는 흐름', '불량 데이터가 전체 소비를 막지 않아야 할 때', '라우팅 규칙이 복잡한 업무 메시징'],
            },
            {
              title: '다른 브로커라면',
              points: ['Kafka는 에러 토픽과 복구 파이프라인을 직접 구성해야 합니다.', 'Redis Streams는 PEL과 XCLAIM으로 직접 재시도를 구현해야 합니다.'],
            },
          ]}
        />
      }
    />
  );
}
