import { useEffect, useState } from 'react';

export type RouteId = 'overview' | 'race' | 'replay' | 'spike' | 'isolation';

export interface RouteDef {
  id: RouteId;
  hash: string;
  label: string;
  short: string;
  /** Tailwind classes for the active indicator */
  accent: string;
}

const TRIO = 'bg-gradient-to-r from-kafka via-redis to-rabbit';

export const ROUTES: RouteDef[] = [
  { id: 'overview', hash: '#/', label: '개요', short: '개요', accent: 'bg-slate-300' },
  { id: 'race', hash: '#/race', label: '처리량 레이스', short: '레이스', accent: TRIO },
  { id: 'replay', hash: '#/replay', label: '재처리', short: '재처리', accent: TRIO },
  { id: 'spike', hash: '#/spike', label: '트래픽 스파이크', short: '스파이크', accent: TRIO },
  { id: 'isolation', hash: '#/isolation', label: '장애 격리', short: '장애 격리', accent: TRIO },
];

const LEGACY: Record<string, RouteId> = { kafka: 'replay', redis: 'spike', rabbitmq: 'isolation' };

const fromHash = (hash: string): RouteId => {
  const id = hash.replace(/^#\/?/, '').split(/[?/]/)[0];
  return (ROUTES.find((r) => r.id === id)?.id ?? LEGACY[id] ?? 'overview') as RouteId;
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
