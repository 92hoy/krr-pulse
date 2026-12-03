import type { ReactNode } from 'react';

export type ScenarioPhase = 'IDLE' | 'RUNNING' | 'DONE';

const PHASE = {
  IDLE: { label: 'READY', cls: 'border-line text-slate-400' },
  RUNNING: { label: 'RUNNING', cls: 'border-warning/40 text-warning' },
  DONE: { label: 'DONE', cls: 'border-success/40 text-success' },
};

export function ScenarioControl({
  title,
  description,
  phase,
  children,
}: {
  title: string;
  description: ReactNode;
  phase: ScenarioPhase;
  children: ReactNode;
}) {
  return (
    <section className="card relative overflow-hidden p-4 sm:p-6">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 right-0 h-48 w-2/3 bg-[radial-gradient(closest-side,rgb(99_102_241/0.16),transparent),radial-gradient(closest-side,rgb(16_185_129/0.1),transparent)] blur-2xl"
      />
      <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold text-white">{title}</h2>
            <span className={`num rounded-full border px-2 py-0.5 text-[11px] font-semibold ${PHASE[phase].cls}`}>
              {phase === 'RUNNING' && <span className="mr-1 inline-block h-1.5 w-1.5 animate-pulse-dot rounded-full bg-current align-middle" />}
              {PHASE[phase].label}
            </span>
          </div>
          <p className="mt-0.5 text-sm text-slate-400">{description}</p>
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:flex sm:flex-wrap [&>button]:whitespace-nowrap">{children}</div>
      </div>
    </section>
  );
}

export function LaneHeader({ name, mechanism, badge, right }: { name: string; mechanism: string; badge: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      {badge}
      <div className="min-w-0 flex-1">
        <div className="font-semibold text-slate-100">{name}</div>
        <div className="truncate text-xs text-slate-500">{mechanism}</div>
      </div>
      {right}
    </div>
  );
}

export const phaseOf = (statuses: string[]): ScenarioPhase =>
  statuses.some((s) => s === 'RUNNING' || s === 'INJECTING' || s === 'REPLAYING')
    ? 'RUNNING'
    : statuses.some((s) => s !== 'IDLE')
      ? 'DONE'
      : 'IDLE';
