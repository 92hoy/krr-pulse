import { AlertTriangle, ArrowRight, CheckCircle2 } from 'lucide-react';
import { BROKER_PROFILES } from '../../content/guide';
import { BROKER_META, BROKER_TONE } from '../../lib/brokers';
import { routeHash } from '../../lib/routes';
import { BrokerLogo } from '../icons';

export function BrokerProfilesSection() {
  return (
    <section aria-labelledby="profiles-title">
      <div className="flex flex-wrap items-end justify-between gap-2 px-1">
        <div>
          <h2 id="profiles-title" className="text-lg font-semibold text-white">
            브로커별 장단점 · 실사용 추천
          </h2>
          <p className="mt-0.5 text-sm text-slate-400">
            속도만 보고 고르기보다, 내 서비스의 보존·지연·장애 복구 성격에 맞춰 선택합니다.
          </p>
        </div>
      </div>

      <div className="mt-3 grid gap-4 lg:grid-cols-3">
        {BROKER_PROFILES.map((p) => {
          const meta = BROKER_META[p.broker];
          const tone = BROKER_TONE[p.broker];
          return (
            <article key={p.broker} className="card relative flex flex-col overflow-hidden p-5">
              <div className={`absolute inset-x-0 top-0 h-0.5 ${tone.bar}`} aria-hidden />

              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${tone.border} ${tone.soft}`}>
                    <BrokerLogo broker={p.broker} className="h-4 w-4" />
                  </span>
                  <div>
                    <h3 className="font-semibold text-white">{meta.name}</h3>
                    <div className="text-[11px] text-slate-500">{meta.tagline}</div>
                  </div>
                </div>
                <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${tone.border} ${tone.soft} ${tone.text}`}>
                  {p.analogy}
                </span>
              </div>

              <p className="mt-3 text-sm leading-relaxed text-slate-300">{p.oneLiner}</p>

              <div className="mt-4 space-y-3 border-t border-line pt-4">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                    강점
                  </div>
                  <ul className="mt-1.5 space-y-1.5 text-xs leading-relaxed text-slate-300">
                    {p.pros.map((item) => (
                      <li key={item} className="flex gap-2">
                        <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-emerald-400/70" aria-hidden />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-400">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                    주의할 점
                  </div>
                  <ul className="mt-1.5 space-y-1.5 text-xs leading-relaxed text-slate-400">
                    {p.cons.map((item) => (
                      <li key={item} className="flex gap-2">
                        <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-amber-400/70" aria-hidden />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="mt-4 flex-1 border-t border-line pt-4">
                <div className="text-xs font-semibold text-slate-400">이런 실무에 잘 맞습니다</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {p.useCases.map((useCase) => (
                    <span
                      key={useCase}
                      className="rounded-lg border border-line bg-elevated/70 px-2.5 py-1 text-[11px] font-medium text-slate-200"
                    >
                      {useCase}
                    </span>
                  ))}
                </div>
              </div>

              <a
                href={routeHash(p.recommendedRoute)}
                className={`mt-4 inline-flex items-center justify-between rounded-xl border border-line bg-canvas/50 px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:border-line-focus hover:text-white`}
              >
                <span>{p.recommendedLabel}</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </a>
            </article>
          );
        })}
      </div>
    </section>
  );
}
