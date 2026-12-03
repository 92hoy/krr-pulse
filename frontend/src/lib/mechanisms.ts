import type { BrokerId } from '../types/brokerArena';

/** How each broker handles each experiment — shown next to the live numbers. */
export const MECHANISM: Record<
  'replay' | 'spike' | 'isolation',
  Record<BrokerId, { label: string; detail: string; steps?: string[]; location?: string }>
> = {
  replay: {
    KAFKA: { label: '오프셋 seek', detail: '로그가 보존 기간 동안 남아 있어 새 컨슈머 그룹이 원하는 오프셋부터 다시 읽습니다.' },
    REDIS_STREAMS: { label: 'XRANGE · 보존 윈도우', detail: 'MAXLEN으로 남겨 둔 최근 항목만 다시 읽을 수 있고, 트리밍된 항목은 사라졌습니다.' },
    RABBITMQ: { label: 'ACK 시 삭제', detail: 'ACK된 메시지는 큐에서 지워져 브로커만으로는 다시 읽을 수 없습니다.' },
  },
  spike: {
    KAFKA: { label: '디스크 로그 · 배치 fetch', detail: '순차 디스크 쓰기와 배치 fetch로 처리량은 높지만 배치 대기만큼 지연이 생깁니다.' },
    REDIS_STREAMS: { label: '인메모리 · MAXLEN', detail: '메모리에서 처리해 서브 밀리초 지연을 내고, MAXLEN으로 메모리 사용량을 묶어 둡니다.' },
    RABBITMQ: { label: '큐 · 메시지별 ACK', detail: '메시지마다 전달·ACK를 거쳐 지연이 가장 크고, 큐가 쌓이면 메모리 압박이 커집니다.' },
  },
  isolation: {
    KAFKA: {
      label: '재시도 토픽 → DLT',
      detail: '브로커에 DLQ 기능이 없어 애플리케이션이 재시도 토픽과 Dead Letter Topic을 구성합니다.',
      steps: ['처리 실패 시 orders-retry-N 토픽으로 넘김', '지연 후 재소비 (3회)', 'orders-dlt 토픽에 발행'],
      location: 'orders-dlt 토픽',
    },
    REDIS_STREAMS: {
      label: 'PEL → XAUTOCLAIM',
      detail: 'ACK되지 않은 메시지는 PEL에 남고, 회수 작업이 전달 횟수를 보고 직접 격리합니다.',
      steps: ['실패한 메시지는 XACK 없이 PEL에 남음', 'XAUTOCLAIM이 유휴 메시지를 재전달', '전달 3회 초과 시 orders:dlq에 XADD + XACK'],
      location: 'orders:dlq 스트림',
    },
    RABBITMQ: {
      label: 'nack → DLX',
      detail: '큐에 Dead Letter Exchange를 설정하면 브로커가 거절된 메시지를 자동으로 옮깁니다.',
      steps: ['nack(requeue=false)로 거절', 'x-death 헤더로 재시도 횟수 추적 (3회)', 'DLX가 orders.dlq 큐로 라우팅'],
      location: 'orders.dlq 큐',
    },
  },
};
