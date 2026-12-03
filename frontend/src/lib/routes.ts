import { useEffect, useState } from 'react';

export type RouteId = 'overview' | 'race' | 'kafka' | 'redis' | 'rabbitmq';

export interface RouteDef {
  id: RouteId;
  hash: string;
  label: string;
  short: string;
  icon: string;
  /** Tailwind classes for the active indicator */
  accent: string;
}

export const ROUTES: RouteDef[] = [
  { id: 'overview', hash: '#/', label: '개요', short: '개요', icon: '🏠', accent: 'bg-slate-300' },
  { id: 'race', hash: '#/race', label: '레이스 비교', short: '레이스', icon: '⚡', accent: 'bg-gradient-to-r from-kafka via-redis to-rabbit' },
  { id: 'kafka', hash: '#/kafka', label: 'Kafka 재처리', short: 'Kafka', icon: '⏪', accent: 'bg-kafka' },
  { id: 'redis', hash: '#/redis', label: 'Redis 스파이크', short: 'Redis', icon: '🔥', accent: 'bg-redis' },
  { id: 'rabbitmq', hash: '#/rabbitmq', label: 'RabbitMQ DLQ', short: 'RabbitMQ', icon: '☠️', accent: 'bg-rabbit' },
];

const fromHash = (hash: string): RouteId => {
  const id = hash.replace(/^#\/?/, '').split(/[?/]/)[0];
  return (ROUTES.find((r) => r.id === id)?.id ?? 'overview') as RouteId;
};

/** Hash routing: no router dependency and works on any static host. */
export function useHashRoute(): RouteId {
  const [route, setRoute] = useState<RouteId>(() => fromHash(window.location.hash));
  useEffect(() => {
    const onChange = () => {
      setRoute(fromHash(window.location.hash));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
