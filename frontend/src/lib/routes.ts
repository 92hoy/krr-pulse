import { useEffect, useState } from 'react';

/** Leaf pages. The four experiments live under the "실험" tab (#/lab/…). */
export type RouteId = 'overview' | 'race' | 'replay' | 'spike' | 'isolation' | 'code';
export type SectionId = 'overview' | 'lab' | 'code';

/**
 * Top-level header tabs. "실시간 벤치마크" holds every existing page
 * (개요 · 실험 · 코드); "AI 아키텍처 어드바이저" lives at #/ai.
 */
export type AppTabId = 'benchmark' | 'ai';
export type AppRoute = RouteId | 'ai';

export const APP_TABS: { id: AppTabId; hash: string; label: string; short: string }[] = [
  { id: 'benchmark', hash: '#/', label: '실시간 벤치마크', short: '벤치마크' },
  { id: 'ai', hash: '#/ai', label: 'AI 아키텍처 어드바이저', short: 'AI 어드바이저' },
];

export const appTabOf = (r: AppRoute): AppTabId => (r === 'ai' ? 'ai' : 'benchmark');
export const AI_HASH = '#/ai';

export interface RouteDef {
  id: RouteId;
  hash: string;
  label: string;
  short: string;
}

export interface SectionDef {
  id: SectionId;
  hash: string;
  label: string;
}

export const SECTIONS: SectionDef[] = [
  { id: 'overview', hash: '#/', label: '개요' },
  { id: 'lab', hash: '#/lab/race', label: '실험' },
  { id: 'code', hash: '#/code', label: '코드' },
];

export const LAB_ROUTES: RouteDef[] = [
  { id: 'race', hash: '#/lab/race', label: '처리량 레이스', short: '레이스' },
  { id: 'replay', hash: '#/lab/replay', label: '재처리', short: '재처리' },
  { id: 'spike', hash: '#/lab/spike', label: '트래픽 스파이크', short: '스파이크' },
  { id: 'isolation', hash: '#/lab/isolation', label: '장애 격리', short: '장애 격리' },
];

export const sectionOf = (r: RouteId): SectionId => (r === 'overview' || r === 'code' ? r : 'lab');

export const routeHash = (r: RouteId): string => {
  if (r === 'overview') return '#/';
  if (r === 'code') return '#/code';
  return LAB_ROUTES.find((item) => item.id === r)?.hash ?? '#/lab/race';
};

const LAB_IDS = LAB_ROUTES.map((r) => r.id);
const LEGACY: Record<string, RouteId> = { kafka: 'replay', redis: 'spike', rabbitmq: 'isolation' };

const fromHash = (hash: string): AppRoute => {
  const parts = hash.replace(/^#\/?/, '').split(/[?/]/).filter(Boolean);
  const [head, sub] = parts;
  if (!head) return 'overview';
  if (head === 'ai') return 'ai';
  if (head === 'code') return 'code';
  if (head === 'lab') return (LAB_IDS.find((id) => id === sub) ?? 'race') as RouteId;
  if (LAB_IDS.includes(head as RouteId)) return head as RouteId; // old #/race links
  return LEGACY[head] ?? 'overview';
};

/** Hash routing: no router dependency and works on any static host. */
export function useHashRoute(): AppRoute {
  const [route, setRoute] = useState<AppRoute>(() => fromHash(window.location.hash));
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
