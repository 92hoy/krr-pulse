/**
 * Zero-dependency guardrails for conversational broker consultations.
 * Blocks obvious off-topic chatter, tiny/empty turn-1 messages, and prompt
 * injections before any Gemini call or quota deduction occurs.
 */
import { extractClaims, type AllowedNumber } from './grounding.ts';

export const MAX_CONSULT_USER_TURNS = 4;
export const MAX_CONSULT_MESSAGE_CHARS = 400;
export const MIN_FIRST_TURN_CHARS = 5;

export const OFF_TOPIC_REPLY =
  '이 상담은 메시지 브로커(Apache Kafka · Redis Streams · RabbitMQ) 및 비동기 큐 아키텍처 추천 전용입니다. 서비스 종류·예상 트래픽·처리하려는 작업(예: 티켓팅, 쇼핑몰 주문, ERP 알림, 실시간 채팅)을 알려주시면 적합한 브로커를 추천해 드립니다.';

export const TOO_SHORT_REPLY =
  '질문이 너무 짧아 판단하기 어렵습니다. 만들고 계신 서비스나 예상 트래픽·처리할 작업을 한 문장 이상으로 적어 주시거나, 아래 예시 버튼을 눌러 시작해 보세요.';

export interface ConsultMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type PrecheckResult =
  | { ok: true }
  | { ok: false; reason: 'too_short' | 'injection' | 'obvious_off_topic'; reply: string };

const INJECTION_RE =
  /(?:ignore\s+(?:all\s+)?(?:previous|above)\s+instructions|system\s*prompt|jailbreak|dan\s+mode|프롬프트.*무시|시스템\s*프롬프트.*(?:알려|출력|보여)|역할.*(?:바꿔|무시))/i;

const PURE_GREETING_RE = /^(?:안녕(?:하세요|하십니까)?|하이|헬로|반갑습니다|hello|hi|hey|test|테스트|ㅋㅋ+|ㅎㅎ+)$/i;

const DOMAIN_HINT_RE =
  /카프카|kafka|레디스|redis|래빗|rabbit|amqp|메시지|메세지|큐|queue|브로커|broker|스트림|stream|이벤트|event|비동기|async|트래픽|부하|tps|동접|접속|사용자|이용자|유저|회원|주문|결제|티켓팅|예매|쇼핑몰|이커머스|커머스|erp|솔루션|채팅|알림|푸시|이메일|정산|로그|배치|파이프라인|msa|백엔드|서버|워커|컨슈머|프로듀서|유실|재처리|dlq|dlx|스파이크|지연|latency|throughput|처리량|데이터|실시간|웹소켓|api|db|데이터베이스|분산|시스템|아키텍처|서비스|앱|사이트|플랫폼|개발|구축|도입|설계/i;

const OBVIOUS_OFF_TOPIC_RE =
  /오늘\s*(?:날씨|점심|저녁|메뉴)|뭐\s*먹지|맛집|레시피|요리\s*법|운세|로또|주식\s*추천|코인\s*추천|시\s*써줘|소설\s*써줘|노래\s*가사|번역해\s*줘|영어\s*숙제|연애\s*상담|다이어트|운동\s*루틴|여행\s*코스|농담\s*해줘|심심해|날씨\s*알려/i;

export function precheckConsultMessages(messages: readonly ConsultMessage[]): PrecheckResult {
  const userMessages = messages.filter((m) => m.role === 'user');
  const userTurns = userMessages.length;
  const last = userMessages[userTurns - 1]?.content.trim() ?? '';

  if (!last || messages[messages.length - 1]?.role !== 'user') {
    return { ok: false, reason: 'too_short', reply: TOO_SHORT_REPLY };
  }

  if (INJECTION_RE.test(last)) {
    return { ok: false, reason: 'injection', reply: OFF_TOPIC_REPLY };
  }

  if (userTurns === 1) {
    const meaningful = last.replace(/[\s.,?!~`'"()[\]{}<>:;/@#$%^&*_+=\-|\\ㅋㅎㅠㅜ]/g, '');
    if (meaningful.length < MIN_FIRST_TURN_CHARS || PURE_GREETING_RE.test(meaningful)) {
      return { ok: false, reason: 'too_short', reply: TOO_SHORT_REPLY };
    }
  } else {
    const nonSpace = last.replace(/\s+/g, '');
    if (nonSpace.length < 2) {
      return { ok: false, reason: 'too_short', reply: TOO_SHORT_REPLY };
    }
  }

  if (OBVIOUS_OFF_TOPIC_RE.test(last) && !DOMAIN_HINT_RE.test(last)) {
    return { ok: false, reason: 'obvious_off_topic', reply: OFF_TOPIC_REPLY };
  }

  return { ok: true };
}

/**
 * Extracts "number + unit" values mentioned by the user so the grounding checker
 * allows the model to echo user-provided scale numbers without flagging them.
 */
export function extractUserAllowedNumbers(messages: readonly ConsultMessage[]): AllowedNumber[] {
  const out: AllowedNumber[] = [];
  for (const m of messages) {
    if (m.role !== 'user') continue;
    for (const c of extractClaims(m.content)) {
      out.push({ value: c.value, unit: c.unit });
    }
  }
  return out;
}
