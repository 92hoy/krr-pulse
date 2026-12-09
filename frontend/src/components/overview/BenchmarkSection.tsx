import { ExternalLink, Gauge } from 'lucide-react';
import { K6_BENCHMARK_ROWS } from '../../content/guide';
import { BROKER_META, BROKER_TONE } from '../../lib/brokers';
import { fmtInt } from '../../lib/format';
import { BrokerLogo } from '../icons';
import { REPO_URL } from '../layout/SiteHeader';

const MAX_TPS = 1900;

export function BenchmarkSection() {
  return (
    <section className="card p-5 sm:p-6" aria-labelledby="bench-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-elevated text-emerald-300">
            <Gauge className="h-4 w-4" aria-hidden />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="bench-title" className="text-lg font-semibold text-white">
                로컬 Docker k6 실측 벤치마크
              </h2>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                실측값 · 50 VU · 2,000건
              </span>
            </div>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
              DEMO 화면은 시뮬레이션 프로파일이며, 아래 수치는 실제 Kafka · Redis · RabbitMQ Docker 스택에 k6 부하를 인가한 실측 결과입니다.
            </p>
          </div>
        </div>

        <a
          href={`${REPO_URL}/blob/main/load-test/RESULTS.md`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-elevated/70 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-line-focus hover:text-white"
        >
          원본 리포트 보기
          <ExternalLink className="h-3 w-3" aria-hidden />
        </a>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        {K6_BENCHMARK_ROWS.map((row) => {
          const meta = BROKER_META[row.broker];
          const tone = BROKER_TONE[row.broker];
          const barPct = Math.min(100, Math.round((row.avgTps / MAX_TPS) * 100));
          return (
            <div key={row.broker} className="rounded-xl border border-line bg-canvas/60 p-4">
              <div className="flex items-center justify-between">
                <span className={`inline-flex items-center gap-1.5 text-sm font-semibold ${tone.text}`}>
                  <BrokerLogo broker={row.broker} className="h-4 w-4" />
                  {meta.short}
                </span>
                <span className="num text-xs text-slate-400">{row.finishSec.toFixed(2)}s 완주</span>
              </div>

              <div className="mt-3">
                <div className="flex items-baseline justify-between">
                  <span className="text-[11px] text-slate-500">평균 처리량</span>
                  <span className="num text-base font-bold text-white">{fmtInt(row.avgTps)} TPS</span>
                </div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-elevated">
                  <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${barPct}%` }} />
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3 text-xs">
                <div>
                  <div className="text-[11px] text-slate-500">p95 지연 (E2E)</div>
                  <div className="num mt-0.5 font-semibold text-slate-200">{row.p95Ms.toFixed(1)} ms</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">+50ms 지연 시</div>
                  <div className="num mt-0.5 font-semibold text-slate-200">{row.delayedFinishSec.toFixed(2)} s</div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
