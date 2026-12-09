import { ArrowRight, Compass, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  recommendBroker,
  type AdvisorAnswers,
  type OpsCapacity,
  type PriorityGoal,
  type RedisStatus,
  type ReplayNeed,
} from '../../content/guide';
import { BROKER_META, BROKER_TONE } from '../../lib/brokers';
import { routeHash } from '../../lib/routes';
import { BrokerLogo } from '../icons';

interface OptionGroupProps<T extends string> {
  label: string;
  value: T;
  onChange: (next: T) => void;
  options: { value: T; label: string }[];
}

function OptionGroup<T extends string>({ label, value, onChange, options }: OptionGroupProps<T>) {
  return (
    <div>
      <div className="text-xs font-medium text-slate-400">{label}</div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(opt.value)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                active
                  ? 'border-line-focus bg-elevated text-white shadow-sm'
                  : 'border-line bg-canvas/50 text-slate-400 hover:border-line-focus/60 hover:text-slate-200'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function BrokerAdvisorSection() {
  const [answers, setAnswers] = useState<AdvisorAnswers>({
    replay: 'full',
    priority: 'throughput',
    hasRedis: 'no',
    ops: 'dedicated',
  });

  const rec = useMemo(() => recommendBroker(answers), [answers]);
  const primaryMeta = BROKER_META[rec.primary];
  const primaryTone = BROKER_TONE[rec.primary];
  const runnerUpMeta = BROKER_META[rec.runnerUp];

  return (
    <section className="card overflow-hidden p-5 sm:p-6" aria-labelledby="advisor-title">
      <div className="flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-line bg-elevated text-indigo-300">
          <Compass className="h-4 w-4" aria-hidden />
        </span>
        <div>
          <h2 id="advisor-title" className="text-lg font-semibold text-white">
            내 서비스엔 어떤 브로커가 맞을까?
          </h2>
          <p className="text-xs text-slate-400">조건 4가지를 눌러 보면 가장 잘 맞는 브로커와 근거를 바로 추천해 드립니다.</p>
        </div>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-3">
          <OptionGroup<ReplayNeed>
            label="1. 이미 처리한 과거 메시지를 다시 읽어야 하나요?"
            value={answers.replay}
            onChange={(replay) => setAnswers((prev) => ({ ...prev, replay }))}
            options={[
              { value: 'full', label: '필수 (장애 복구 · 신규 서비스 백필)' },
              { value: 'recent', label: '최근 일부만 있으면 됨' },
              { value: 'none', label: '처리 끝나면 삭제돼도 무방' },
            ]}
          />
          <OptionGroup<PriorityGoal>
            label="2. 가장 중요한 설계 목표는?"
            value={answers.priority}
            onChange={(priority) => setAnswers((prev) => ({ ...prev, priority }))}
            options={[
              { value: 'throughput', label: '대용량 처리 · 수평 확장' },
              { value: 'latency', label: '서브 밀리초 초저지연' },
              { value: 'routing', label: '정교한 라우팅 · 기본 DLQ 격리' },
            ]}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <OptionGroup<RedisStatus>
              label="3. 이미 Redis를 운영 중인가요?"
              value={answers.hasRedis}
              onChange={(hasRedis) => setAnswers((prev) => ({ ...prev, hasRedis }))}
              options={[
                { value: 'yes', label: '예, 이미 사용 중' },
                { value: 'no', label: '아니오' },
              ]}
            />
            <OptionGroup<OpsCapacity>
              label="4. 인프라 운영 여유는?"
              value={answers.ops}
              onChange={(ops) => setAnswers((prev) => ({ ...prev, ops }))}
              options={[
                { value: 'dedicated', label: '클러스터 전담/매니지드 가능' },
                { value: 'lean', label: '가볍고 빠르게 시작' },
              ]}
            />
          </div>
        </div>

        <div
          className={`relative flex flex-col justify-between overflow-hidden rounded-2xl border p-5 lg:col-span-2 ${primaryTone.border} bg-canvas/70`}
          aria-live="polite"
        >
          <div className={`absolute inset-x-0 top-0 h-1 ${primaryTone.bar}`} aria-hidden />
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className={`inline-flex items-center gap-1 text-[11px] font-semibold ${primaryTone.text}`}>
                <Sparkles className="h-3 w-3" aria-hidden />
                1순위 추천
              </span>
              <span className="text-[11px] text-slate-500">대안: {runnerUpMeta.short}</span>
            </div>

            <div className="mt-2.5 flex items-center gap-2.5">
              <BrokerLogo broker={rec.primary} className="h-6 w-6" />
              <div>
                <div className="text-lg font-bold text-white">{primaryMeta.name}</div>
                <div className="text-xs text-slate-400">{primaryMeta.tagline}</div>
              </div>
            </div>

            <p className="mt-3 text-sm font-medium leading-relaxed text-slate-200">{rec.headline}</p>

            <ul className="mt-3 space-y-1.5 text-xs leading-relaxed text-slate-300">
              {rec.reasons.map((r) => (
                <li key={r} className="flex gap-2">
                  <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${primaryTone.bg}`} aria-hidden />
                  <span>{r}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 rounded-xl border border-line bg-surface/80 px-3 py-2 text-[11px] leading-relaxed text-slate-400">
              {rec.caveat}
            </p>
          </div>

          <a
            href={routeHash(rec.route)}
            className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl border border-line-focus bg-elevated px-4 py-2.5 text-xs font-semibold text-white transition hover:brightness-110"
          >
            <span>{rec.routeLabel}</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </a>
        </div>
      </div>
    </section>
  );
}
