/** Plain-Korean explanations for terms a beginner is likely to stumble on. */
export interface GlossaryEntry {
  term: string;
  body: string;
}

export const GLOSSARY = {
  TPS: {
    term: 'TPS · 초당 처리량',
    body: 'Transactions Per Second. 1초에 처리한 메시지 수입니다. 높을수록 같은 시간에 더 많은 주문을 소화합니다.',
  },
  AVG_TPS: {
    term: 'Avg TPS · 평균 처리량',
    body: '전체 건수 ÷ 완주까지 걸린 시간. 레이스 동안 평균적으로 1초에 몇 건을 처리했는지 보여줍니다.',
  },
  P95: {
    term: 'p95 지연',
    body: '메시지 100건을 빠른 순으로 세웠을 때 95번째의 지연 시간입니다. "대부분(95%)은 이 시간 안에 끝났다"는 뜻입니다.',
  },
  P99: {
    term: 'p99 지연',
    body: '100건 중 99건이 이 시간 안에 끝났다는 뜻입니다. 가장 느린 1%를 드러내므로 "가끔 튀는 지연"을 볼 때 씁니다.',
  },
  LAG: {
    term: 'Lag · 컨슈머 랙',
    body: 'Kafka에 쌓였지만 컨슈머 그룹이 아직 읽지 못한 메시지 수입니다. 마지막 offset − 커밋된 offset으로 계산합니다.',
  },
  PEL: {
    term: 'PEL · Pending Entries List',
    body: 'Redis Streams에서 컨슈머가 받아 갔지만 아직 XACK(처리 완료 신호)를 보내지 않은 메시지 목록입니다.',
  },
  QUEUE: {
    term: 'Q · 큐 적재량',
    body: 'RabbitMQ 큐에 남아 컨슈머를 기다리는 메시지 수입니다. 소비되고 ACK되면 큐에서 바로 사라집니다.',
  },
  BACKLOG: {
    term: '백로그',
    body: '발행은 됐지만 아직 처리되지 않고 밀려 있는 메시지입니다. Kafka는 Lag, Redis는 PEL, RabbitMQ는 큐 적재량으로 봅니다.',
  },
  OFFSET: {
    term: 'offset',
    body: 'Kafka 로그 안에서 메시지의 순번(0, 1, 2…)입니다. 컨슈머는 이 번호를 기억했다가 원하는 위치부터 다시 읽을 수 있습니다.',
  },
  MAXLEN: {
    term: 'MAXLEN · 최대 길이',
    body: 'Redis Stream이 보관할 최대 메시지 수입니다. 넘치면 가장 오래된 것부터 잘라냅니다(트리밍). 잘린 메시지는 다시 읽을 수 없습니다.',
  },
  ACK: {
    term: 'ACK',
    body: '컨슈머가 "이 메시지 처리 끝났어요"라고 브로커에 알리는 신호입니다. ACK 전에 컨슈머가 죽으면 메시지를 다시 전달받을 수 있습니다.',
  },
  DLQ: {
    term: 'DLQ · Dead Letter Queue',
    body: '여러 번 재시도해도 처리에 실패한 메시지를 따로 모아 두는 격리 공간입니다. 불량 메시지가 정상 흐름을 막지 않게 합니다.',
  },
  DLX: {
    term: 'DLX · Dead Letter Exchange',
    body: 'RabbitMQ에서 거절(reject)된 메시지를 받아 DLQ로 보내 주는 교환기입니다. 큐에 설정만 해 두면 브로커가 알아서 옮깁니다.',
  },
  DLT: {
    term: 'DLT · Dead Letter Topic',
    body: 'Kafka에는 DLQ 기능이 없어, 실패한 메시지를 컨슈머가 직접 별도 토픽(.DLT)으로 보내 격리합니다.',
  },
  RETRYING: {
    term: 'RETRYING · 재시도 중',
    body: '처리에 실패한 메시지를 간격을 두고 다시 시도하는 단계입니다. 일시적 오류(예: PG 타임아웃)는 여기서 살아나기도 합니다.',
  },
  ISOLATED: {
    term: 'ISOLATED · 격리 완료',
    body: '최대 재시도 후에도 실패한 메시지를 정상 흐름에서 빼 DLQ로 옮긴 상태입니다. 덕분에 나머지 주문은 멈추지 않고 처리됩니다.',
  },
  REPLAYING: {
    term: 'REPLAYING · 복구 중',
    body: '격리된 메시지를 원인을 고친 뒤 원래 흐름으로 다시 발행하고 있습니다.',
  },
  RECOVERED: {
    term: 'RECOVERED · 복구 완료',
    body: '격리됐던 메시지를 다시 발행해 정상 처리했습니다. 고칠 수 없는 건은 DLQ에 그대로 남습니다.',
  },
} satisfies Record<string, GlossaryEntry>;

export type GlossaryKey = keyof typeof GLOSSARY;
