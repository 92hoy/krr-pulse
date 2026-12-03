import { siApachekafka, siRabbitmq, siRedis } from 'simple-icons';
import { CodeXml, FlaskConical, Gauge, History, LayoutDashboard, ShieldAlert, Zap, type LucideIcon } from 'lucide-react';
import { BROKER_TONE } from '../lib/brokers';
import type { RouteId, SectionId } from '../lib/routes';
import type { BrokerId } from '../types/brokerArena';

const LOGO_PATH: Record<BrokerId, { path: string; title: string }> = {
  KAFKA: siApachekafka,
  REDIS_STREAMS: siRedis,
  RABBITMQ: siRabbitmq,
};

/** Official broker mark (Simple Icons), tinted with the dashboard's broker color. */
export function BrokerLogo({ broker, className = 'h-4 w-4', mono = false }: { broker: BrokerId; className?: string; mono?: boolean }) {
  const icon = LOGO_PATH[broker];
  return (
    <svg
      role="img"
      viewBox="0 0 24 24"
      className={`${className} shrink-0 ${mono ? '' : BROKER_TONE[broker].text}`}
      fill="currentColor"
      aria-label={icon.title}
    >
      <path d={icon.path} />
    </svg>
  );
}

/** Small rounded tile with the logo — used in lane headers. */
export function BrokerBadge({ broker, size = 'md' }: { broker: BrokerId; size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'h-7 w-7 rounded-lg' : 'h-9 w-9 rounded-xl';
  const logo = size === 'sm' ? 'h-3.5 w-3.5' : 'h-[18px] w-[18px]';
  return (
    <span className={`flex ${box} shrink-0 items-center justify-center border ${BROKER_TONE[broker].border} ${BROKER_TONE[broker].soft}`}>
      <BrokerLogo broker={broker} className={logo} />
    </span>
  );
}

export const ROUTE_ICON: Record<RouteId | SectionId, LucideIcon> = {
  overview: LayoutDashboard,
  lab: FlaskConical,
  code: CodeXml,
  race: Gauge,
  replay: History,
  spike: Zap,
  isolation: ShieldAlert,
};

export function RouteIcon({ route, className = 'h-4 w-4' }: { route: RouteId | SectionId; className?: string }) {
  const Icon = ROUTE_ICON[route];
  return <Icon className={className} strokeWidth={2} aria-hidden />;
}
