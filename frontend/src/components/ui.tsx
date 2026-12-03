import type { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'ghost' | 'toggle' | 'danger' | 'kafka' | 'redis' | 'rabbit';

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-gradient-to-r from-kafka via-redis to-rabbit text-white shadow-[0_8px_30px_-10px_rgb(99_102_241/0.7)] hover:brightness-110',
  ghost: 'border border-line bg-elevated text-slate-200 hover:border-line-focus hover:bg-white/5',
  toggle:
    'border border-line bg-elevated text-slate-200 hover:border-line-focus aria-pressed:border-warning/50 aria-pressed:bg-warning/10 aria-pressed:text-warning',
  danger: 'border border-danger/40 bg-danger/10 text-danger hover:bg-danger/20',
  kafka: 'border border-kafka/40 bg-kafka/15 text-indigo-200 hover:bg-kafka/25',
  redis: 'border border-redis/40 bg-redis/15 text-emerald-200 hover:bg-redis/25',
  rabbit: 'border border-rabbit/40 bg-rabbit/15 text-amber-200 hover:bg-rabbit/25',
};

export function Button({
  variant = 'ghost',
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; children: ReactNode }) {
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100 ${VARIANTS[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Chip({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border border-line bg-elevated px-2.5 py-1 text-xs text-slate-300 ${className}`}>
      {children}
    </span>
  );
}

export function Stat({ label, value, tone = '' }: { label: string; value: ReactNode; tone?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">{label}</div>
      <div className={`num mt-0.5 truncate text-sm font-semibold text-slate-100 ${tone}`}>{value}</div>
    </div>
  );
}
