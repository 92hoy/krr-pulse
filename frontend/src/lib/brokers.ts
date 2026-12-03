import type { BacklogLabel, BrokerId } from '../types/brokerArena';

export interface BrokerMeta {
  id: BrokerId;
  name: string;
  short: string;
  tagline: string;
  /** Tailwind token name, e.g. `kafka` → bg-kafka / text-kafka */
  token: 'kafka' | 'redis' | 'rabbit';
  hex: string;
  backlogLabel: BacklogLabel;
  backlogShort: string;
}

export const BROKER_META: Record<BrokerId, BrokerMeta> = {
  KAFKA: {
    id: 'KAFKA',
    name: 'Apache Kafka',
    short: 'Kafka',
    tagline: '분산 커밋 로그',
    token: 'kafka',
    hex: '#6366F1',
    backlogLabel: 'LAG',
    backlogShort: 'Lag',
  },
  REDIS_STREAMS: {
    id: 'REDIS_STREAMS',
    name: 'Redis Streams',
    short: 'Redis Streams',
    tagline: '인메모리 스트림',
    token: 'redis',
    hex: '#10B981',
    backlogLabel: 'PENDING',
    backlogShort: 'PEL',
  },
  RABBITMQ: {
    id: 'RABBITMQ',
    name: 'RabbitMQ',
    short: 'RabbitMQ',
    tagline: 'AMQP 라우팅 · ACK',
    token: 'rabbit',
    hex: '#F59E0B',
    backlogLabel: 'QUEUE',
    backlogShort: 'Q',
  },
};

/** Static class names per broker (Tailwind can't see dynamically built ones). */
export const BROKER_TONE: Record<
  BrokerId,
  { text: string; bg: string; soft: string; border: string; bar: string; dot: string }
> = {
  KAFKA: {
    text: 'text-kafka',
    bg: 'bg-kafka',
    soft: 'bg-kafka/10',
    border: 'border-kafka/30',
    bar: 'bg-gradient-to-r from-kafka/70 to-kafka',
    dot: 'bg-kafka shadow-[0_0_10px_var(--color-kafka)]',
  },
  REDIS_STREAMS: {
    text: 'text-redis',
    bg: 'bg-redis',
    soft: 'bg-redis/10',
    border: 'border-redis/30',
    bar: 'bg-gradient-to-r from-redis/70 to-redis',
    dot: 'bg-redis shadow-[0_0_10px_var(--color-redis)]',
  },
  RABBITMQ: {
    text: 'text-rabbit',
    bg: 'bg-rabbit',
    soft: 'bg-rabbit/10',
    border: 'border-rabbit/30',
    bar: 'bg-gradient-to-r from-rabbit/70 to-rabbit',
    dot: 'bg-rabbit shadow-[0_0_10px_var(--color-rabbit)]',
  },
};
