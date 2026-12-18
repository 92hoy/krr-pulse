export const MAX_CONSULT_USER_TURNS = 4;
export const MAX_CONSULT_MESSAGE_CHARS = 400;

export interface ConsultPreset {
  id: string;
  emoji: string;
  title: string;
  badge: string;
  prompt: string;
}

export const CONSULT_PRESETS: ConsultPreset[] = [
  {
    id: 'ticketing',
    emoji: '🎟️',
    title: '티켓팅 오픈 (5천→2만 스파이크)',
    badge: '순서·유실 불가',
    prompt:
      '티켓팅 사이트를 개발 중입니다. 평소 동시 접속 5천 명, 오픈 시 2만 명이 한꺼번에 몰립니다. 좌석 선점 순서가 꼬이면 안 되고 결제 유실은 불가합니다. 백엔드 개발자는 3명입니다.',
  },
  {
    id: 'ecommerce',
    emoji: '🛒',
    title: '쇼핑몰 주문·결제 MSA',
    badge: '재처리·대용량',
    prompt:
      '하루 주문 5만 건 규모 쇼핑몰에서 주문·결제·재고·정산 서비스를 이벤트로 연동하려 합니다. 결제 누락은 불가하고 장애 시 과거 주문 재처리가 필요합니다. 인프라 담당자가 있습니다.',
  },
  {
    id: 'erp',
    emoji: '🏢',
    title: '사내 ERP 전자결재·알림',
    badge: '라우팅·DLQ',
    prompt:
      '임직원 3,000명 규모 사내 ERP를 개발 중입니다. 결재 승인 시 메일·슬랙·PDF 생성·회계 연동을 비동기로 처리하고, 실패 작업만 격리(DLQ)해 재시도하려 합니다. 운영 인력이 적습니다.',
  },
  {
    id: 'chat',
    emoji: '💬',
    title: '실시간 채팅·알림 솔루션',
    badge: '초저지연·Redis',
    prompt:
      '동시 접속 1만 명 규모의 실시간 채팅 및 라이브 알림 솔루션을 개발 중입니다. 지연 시간이 가장 중요하고 이미 캐시용 Redis를 운영 중입니다. 오래된 메시지는 DB에 저장합니다.',
  },
  {
    id: 'short',
    emoji: '❓',
    title: '짧은 질문 (역질문 체험)',
    badge: '추가 질문 유도',
    prompt: '신규 쇼핑몰 백엔드에 메시지 큐를 도입하려는데 뭘 쓰면 좋을까요?',
  },
];
