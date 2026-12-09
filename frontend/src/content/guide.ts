import type { BrokerId } from '../types/brokerArena';
import type { RouteId } from '../lib/routes';

export interface BrokerProfile {
  broker: BrokerId;
  analogy: string;
  oneLiner: string;
  pros: string[];
  cons: string[];
  useCases: string[];
  recommendedRoute: RouteId;
  recommendedLabel: string;
}

export const BROKER_PROFILES: BrokerProfile[] = [
  {
    broker: 'KAFKA',
    analogy: '영구 보관되는 주문 장부',
    oneLiner: '모든 이벤트를 순서대로 디스크에 기록하고, 여러 서비스가 원하는 시점부터 다시 읽습니다.',
    pros: [
      '파티션 기반 수평 확장으로 초당 수십만 건 대용량 처리',
      '오프셋(offset) 되감기로 장애·신규 서비스 백필 무제한 재처리',
      '같은 이벤트를 결제·정산·분석 서비스가 독립적으로 동시 소비',
    ],
    cons: [
      '클러스터·파티션·리밸런싱 등 초기 구축과 운영 난이도가 높음',
      '단건 초저지연(1ms 이하)이나 복잡한 개별 메시지 라우팅엔 과함',
    ],
    useCases: ['주문·결제 이벤트 파이프라인', '클릭스트림·로그 수집', 'MSA 이벤트 소싱', '데이터·AI 스트리밍'],
    recommendedRoute: 'replay',
    recommendedLabel: '재처리 실험 보기',
  },
  {
    broker: 'REDIS_STREAMS',
    analogy: '초고속 화이트보드',
    oneLiner: '메모리에서 밀리초 미만으로 이벤트를 주고받으며, 가볍고 빠르게 비동기 처리를 붙입니다.',
    pros: [
      '인메모리 처리로 셋 중 가장 낮은 지연 시간(서브 밀리초)',
      '이미 캐시용 Redis를 쓰고 있다면 별도 브로커 도입 없이 즉시 활용',
      'Consumer Group과 PEL로 기본적인 분산 소비·재처리 지원',
    ],
    cons: [
      '메모리 용량 한계로 MAXLEN을 넘긴 오래된 이벤트는 삭제됨',
      'DLQ 격리·재시도 횟수 관리 로직을 애플리케이션이 직접 구현해야 함',
    ],
    useCases: ['실시간 채팅·알림', '주식·코인 라이브 피드', '게임 매칭·리더보드', '가벼운 비동기 작업 큐'],
    recommendedRoute: 'spike',
    recommendedLabel: '스파이크 실험 보기',
  },
  {
    broker: 'RABBITMQ',
    analogy: '똑똑한 우체국 분류센터',
    oneLiner: 'Exchange 규칙으로 메시지를 정교하게 분배하고, 실패한 작업은 DLX로 안전하게 격리합니다.',
    pros: [
      'Topic·Direct·Headers 등 Exchange 기반의 정교한 라우팅',
      '개별 메시지 ACK, 우선순위 큐, DLX(장애 격리)를 브로커가 기본 제공',
      '적은 코드로 안정적인 재시도·실패 격리 파이프라인 구성 가능',
    ],
    cons: [
      '소비 완료(ACK) 즉시 큐에서 삭제되어 과거 메시지 재처리 불가',
      '대규모 이벤트 로그 장기 보관·멀티 팀 팬아웃 용도에는 한계',
    ],
    useCases: ['이메일·알림톡·푸시 발송', '정산·PDF 생성 작업 큐', '실패 격리가 중요한 주문 처리', 'RPC·워크플로우 분배'],
    recommendedRoute: 'isolation',
    recommendedLabel: '장애 격리 실험 보기',
  },
];

export interface EasyGuideCopy {
  title: string;
  body: string;
  bullets?: string[];
}

export const PAGE_EASY_GUIDES: Record<RouteId, EasyGuideCopy> = {
  overview: {
    title: '메시지 브로커, 한 줄로 이해하기',
    body: '식당에 손님 2,000명이 한꺼번에 몰릴 때 주방(DB)이 터지지 않도록 중간에 두는 "주문서 판(대기열)"입니다. 같은 대기열이라도 장부처럼 보관할지(Kafka), 빠르게 메모할지(Redis), 우체국처럼 분류·격리할지(RabbitMQ)가 다릅니다.',
  },
  race: {
    title: '이 실험은 현실에서 어떤 상황인가요?',
    body: '선착순 타임세일처럼 주문 2,000건이 동시에 몰렸을 때, 각 브로커가 주문을 얼마나 빨리 받아내고 주방(컨슈머)으로 넘기는지 겨루는 실험입니다.',
    bullets: [
      'TPS: 1초에 처리하는 주문 수 (높을수록 빠름)',
      '백로그(Lag/PEL/Queue): 아직 처리 못 하고 줄 서 있는 주문 수',
      '지연 +50ms: 결제 API나 DB가 느려졌을 때 대기열이 얼마나 쌓이는지 재현',
    ],
  },
  replay: {
    title: '비유로 보는 재처리 차이',
    body: '어제 처리한 주문 2,000건을 오늘 다시 확인해야 하는 상황(버그 복구, 신규 정산 서버 추가)을 가정합니다.',
    bullets: [
      'Kafka = CCTV 녹화본: 원하는 시점으로 되감아 전부 다시 재생',
      'Redis Streams = 최근 블랙박스: 메모리 한도(MAXLEN) 안의 최근 기록만 남음',
      'RabbitMQ = 우체국 등기: 배달 완료(ACK) 도장을 찍으면 폐기되어 0건',
    ],
  },
  spike: {
    title: '평소엔 괜찮다가 갑자기 10,000건이 몰리면?',
    body: '티켓 예매 오픈이나 푸시 알림 직후처럼 트래픽이 한순간에 치솟을 때, 응답이 얼마나 밀리는지(p99)와 폭주가 끝난 뒤 데이터가 남는지 확인합니다.',
    bullets: [
      'p99 지연: 가장 운이 나쁜 상위 1% 사용자가 겪는 체감 대기 시간',
      '폭주 후 잔여 데이터: 나중에 감사·분석에 쓸 기록이 브로커에 남아 있는지 여부',
    ],
  },
  isolation: {
    title: '불량 주문 1건이 전체를 멈추지 않게 막기',
    body: '결제 정보가 깨진 주문 50건이 정상 주문 사이에 섞여 들어온 상황입니다. 상한 재료 주문서만 별도 보류함(DLQ)으로 빼두고 정상 주문은 계속 처리한 뒤, 원인을 고쳐 보류함만 일괄 복구합니다.',
  },
  code: {
    title: '시연 코드를 보는 법',
    body: '실제 Spring Boot 백엔드에서 세 브로커를 다루는 핵심 코드만 추려 두었습니다. 각 항목을 펼치면 실제 코드와 함께 "실무에서 이럴 땐 이렇게 응용한다"는 상황별 예시를 바로 볼 수 있습니다.',
  },
};

export interface BenchmarkRow {
  broker: BrokerId;
  avgTps: number;
  p95Ms: number;
  finishSec: number;
  delayedFinishSec: number;
}

/** Measured with k6 (50 VUs, 2,000 HTTP orders, 4 vCPU Linux Docker stack, 2026-12-03). */
export const K6_BENCHMARK_ROWS: BenchmarkRow[] = [
  { broker: 'REDIS_STREAMS', avgTps: 1800, p95Ms: 29.4, finishSec: 1.11, delayedFinishSec: 3.35 },
  { broker: 'KAFKA', avgTps: 1788, p95Ms: 40.9, finishSec: 1.12, delayedFinishSec: 3.46 },
  { broker: 'RABBITMQ', avgTps: 1744, p95Ms: 513.2, finishSec: 1.15, delayedFinishSec: 3.73 },
];

export type ReplayNeed = 'full' | 'recent' | 'none';
export type PriorityGoal = 'throughput' | 'latency' | 'routing';
export type RedisStatus = 'yes' | 'no';
export type OpsCapacity = 'dedicated' | 'lean';

export interface AdvisorAnswers {
  replay: ReplayNeed;
  priority: PriorityGoal;
  hasRedis: RedisStatus;
  ops: OpsCapacity;
}

export interface AdvisorRecommendation {
  primary: BrokerId;
  runnerUp: BrokerId;
  headline: string;
  reasons: string[];
  caveat: string;
  route: RouteId;
  routeLabel: string;
}

export function recommendBroker(a: AdvisorAnswers): AdvisorRecommendation {
  const score: Record<BrokerId, number> = { KAFKA: 0, REDIS_STREAMS: 0, RABBITMQ: 0 };

  if (a.replay === 'full') {
    score.KAFKA += 5;
  } else if (a.replay === 'recent') {
    score.REDIS_STREAMS += 3;
    score.KAFKA += 2;
  } else {
    score.RABBITMQ += 3;
    score.REDIS_STREAMS += 1;
  }

  if (a.priority === 'throughput') {
    score.KAFKA += 4;
    score.REDIS_STREAMS += 1;
  } else if (a.priority === 'latency') {
    score.REDIS_STREAMS += 4;
  } else {
    score.RABBITMQ += 5;
  }

  if (a.hasRedis === 'yes') {
    score.REDIS_STREAMS += 2;
  }

  if (a.ops === 'dedicated') {
    score.KAFKA += 2;
  } else {
    score.REDIS_STREAMS += 2;
    score.RABBITMQ += 2;
  }

  const ranked = (['KAFKA', 'REDIS_STREAMS', 'RABBITMQ'] as BrokerId[]).sort((x, y) => score[y] - score[x]);
  const primary = ranked[0];
  const runnerUp = ranked[1];

  if (primary === 'KAFKA') {
    return {
      primary,
      runnerUp,
      headline: '대용량 이벤트 파이프라인과 재처리에 가장 적합합니다.',
      reasons: [
        a.replay === 'full'
          ? '과거 오프셋으로 되감아 무제한 재처리(Replay)할 수 있는 유일한 선택지입니다.'
          : '모든 이벤트를 디스크 로그로 보존해 장애 복구와 신규 서비스 백필에 강합니다.',
        '파티션 기반 수평 확장으로 트래픽이 커져도 처리량을 안정적으로 늘릴 수 있습니다.',
      ],
      caveat: '단, 브로커 클러스터 운영 비용이 있으므로 초기에는 매니지드 서비스(MSK/Confluent)를 고려하세요.',
      route: 'replay',
      routeLabel: 'Kafka 재처리 실험해 보기',
    };
  }

  if (primary === 'REDIS_STREAMS') {
    return {
      primary,
      runnerUp,
      headline: '초저지연 실시간 이벤트와 가벼운 도입에 가장 적합합니다.',
      reasons: [
        '인메모리 기반으로 p95 지연이 가장 낮아 실시간 피드·알림·채팅에 유리합니다.',
        a.hasRedis === 'yes'
          ? '이미 운영 중인 Redis를 그대로 활용해 신규 인프라 부담 없이 바로 시작할 수 있습니다.'
          : '클러스터 구성이 가볍고 최근 구간(MAXLEN) 내에서는 재읽기도 지원합니다.',
      ],
      caveat: '단, 메모리 한계(MAXLEN) 초과 시 오래된 메시지가 삭제되며 DLQ 로직은 직접 구현해야 합니다.',
      route: 'spike',
      routeLabel: 'Redis 초저지연 스파이크 보기',
    };
  }

  return {
    primary,
    runnerUp,
    headline: '정교한 라우팅과 안전한 실패 격리(DLQ)가 필요한 업무 큐에 최적입니다.',
    reasons: [
      'Exchange 기반 라우팅과 개별 ACK, DLX(Dead Letter Exchange)를 설정만으로 바로 쓸 수 있습니다.',
      '이메일·알림톡 발송, 결제/정산 같은 1회성 작업 큐에서 가장 적은 코드로 장애를 격리합니다.',
    ],
    caveat: '단, ACK 완료 메시지는 큐에서 삭제되므로 과거 이벤트 재처리가 필요하면 별도 저장소가 필요합니다.',
    route: 'isolation',
    routeLabel: 'RabbitMQ 장애 격리·복구 보기',
  };
}
