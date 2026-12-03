import type { ReactNode } from 'react';
import { BROKER_META, BROKER_TONE } from '../../lib/brokers';
import type { BrokerId } from '../../types/brokerArena';

export function CardShell({
  broker,
  title,
  description,
  status,
  children,
}: {
  broker: BrokerId;
  title: string;
  description: string;
  status?: ReactNode;
  children: ReactNode;
}) {
  const tone = BROKER_TONE[broker];
  return (
    <article className={`card relative flex flex-col overflow-hidden p-5`}>
      <div className={`absolute inset-x-0 top-0 h-0.5 ${tone.bar}`} aria-hidden />
      <div className="flex items-center justify-between gap-2">
        <div className={`flex items-center gap-2 text-xs font-semibold uppercase tracking-wider ${tone.text}`}>
          <span className={`h-2 w-2 rounded-full ${tone.dot}`} aria-hidden />
          {BROKER_META[broker].short}
        </div>
        {status}
      </div>
      <h3 className="mt-2 text-base font-semibold text-white">{title}</h3>
      <p className="mt-1 text-sm leading-relaxed text-slate-400">{description}</p>
      <div className="mt-4 flex flex-1 flex-col gap-4">{children}</div>
    </article>
  );
}

export function StatusPill({ label, tone }: { label: string; tone: 'idle' | 'run' | 'done' | 'warn' }) {
  const cls = {
    idle: 'border-line text-slate-400',
    run: 'border-warning/40 text-warning',
    done: 'border-success/40 text-success',
    warn: 'border-danger/40 text-danger',
  }[tone];
  return (
    <span className={`num rounded-full border px-2 py-0.5 text-[11px] font-semibold ${cls}`}>
      {tone === 'run' && <span className="mr-1 inline-block h-1.5 w-1.5 animate-pulse-dot rounded-full bg-current align-middle" />}
      {label}
    </span>
  );
}
