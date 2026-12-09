import { Check, ChevronDown, Copy, ExternalLink } from 'lucide-react';
import { Fragment, useState, type ReactNode } from 'react';
import { BrokerBadge, BrokerLogo } from '../components/icons';
import { EasyCallout } from '../components/EasyCallout';
import { REPO_URL } from '../components/layout/SiteHeader';
import { EXAMPLES } from '../content/examples';
import { SNIPPETS, type Snippet } from '../content/snippets';
import { BROKER_META, BROKER_TONE } from '../lib/brokers';
import type { BrokerId } from '../types/brokerArena';
import { PageIntro } from './ExperimentLayout';

const KEYWORDS = new Set(
  'new for while if else return switch case try void int long boolean final static public private class true false null var continue break'.split(' '),
);

/** Minimal Java highlighter: comments, strings, numbers, keywords, types. */
function highlight(code: string): ReactNode[] {
  const re = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*")|\b(\d[\d_]*L?)\b|\b([A-Za-z_]\w*)\b/g;
  const out: ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(code))) {
    if (m.index > last) out.push(code.slice(last, m.index));
    const [tok, comment, str, num, word] = m;
    if (comment) out.push(<span key={k++} className="text-slate-500 italic">{tok}</span>);
    else if (str) out.push(<span key={k++} className="text-emerald-300">{tok}</span>);
    else if (num) out.push(<span key={k++} className="text-amber-300">{tok}</span>);
    else if (word && KEYWORDS.has(word)) out.push(<span key={k++} className="text-violet-300">{tok}</span>);
    else if (word && /^[A-Z]/.test(word)) out.push(<span key={k++} className="text-sky-300">{tok}</span>);
    else out.push(tok);
    last = re.lastIndex;
  }
  out.push(code.slice(last));
  return out.map((n, i) => <Fragment key={i}>{n}</Fragment>);
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
      className="flex items-center gap-1 rounded-md border border-line bg-surface/80 px-2 py-1 text-[11px] text-slate-400 hover:text-white"
      aria-label="코드 복사"
    >
      {done ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      {done ? '복사됨' : '복사'}
    </button>
  );
}

function SnippetItem({ s, broker, open, onToggle }: { s: Snippet; broker: BrokerId; open: boolean; onToggle: () => void }) {
  return (
    <div className={`overflow-hidden rounded-xl border transition ${open ? 'border-line-focus bg-elevated/40' : 'border-line bg-surface'}`}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-start gap-3 px-4 py-3.5 text-left">
        <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${BROKER_TONE[broker].bg}`} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-slate-100">{s.title}</span>
          <span className="mt-0.5 block text-sm leading-relaxed text-slate-400">{s.summary}</span>
        </span>
        <ChevronDown className={`mt-1 h-4 w-4 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <div className="border-t border-line">
          <div className="flex items-center justify-between gap-2 px-4 py-2">
            <a
              href={`${REPO_URL}/blob/main/${s.file}`}
              target="_blank"
              rel="noreferrer"
              className="num flex min-w-0 items-center gap-1 truncate text-[11px] text-slate-500 hover:text-slate-200"
            >
              <span className="truncate">{s.file.replace('backend/src/main/java/com/krrpulse/', '')}</span>
              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
            </a>
            <CopyButton text={s.code} />
          </div>
          <pre className="num [font-variant-ligatures:none] max-h-[28rem] overflow-auto bg-canvas px-4 py-3 text-[12px] leading-relaxed text-slate-300">
            <code>{highlight(s.code)}</code>
          </pre>
          {EXAMPLES[s.id]?.length ? (
            <div className="border-t border-line px-4 py-4">
              <div className="text-xs font-semibold text-slate-300">💡 이럴 땐 이렇게</div>
              <ul className="mt-3 space-y-3">
                {EXAMPLES[s.id].map((ex) => (
                  <li key={ex.situation}>
                    <p className="text-sm leading-relaxed text-slate-300">{ex.situation}</p>
                    <div className="relative mt-1.5">
                      <pre className="num [font-variant-ligatures:none] overflow-x-auto rounded-lg border border-line bg-canvas px-3 py-2.5 pr-16 text-[12px] leading-relaxed text-slate-300">
                        <code>{highlight(ex.code)}</code>
                      </pre>
                      <div className="absolute right-1.5 top-1.5">
                        <CopyButton text={ex.code} />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

export function CodePage() {
  const [broker, setBroker] = useState<BrokerId>('KAFKA');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const group = SNIPPETS.find((g) => g.broker === broker)!;
  const allOpen = group.snippets.every((s) => open.has(s.id));

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="flex flex-col gap-5">
      <PageIntro
        eyebrow="Code · How it works"
        title="브로커별 시연 코드"
        description="실험에서 쓰는 기능이 실제로 어떤 API 호출로 구현되는지, 백엔드 코드에서 핵심만 추려 보여 줍니다. 항목을 누르면 코드가 펼쳐집니다."
      />

      <EasyCallout route="code" />

      <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="브로커 선택">
        {SNIPPETS.map((g) => {
          const active = g.broker === broker;
          return (
            <button
              key={g.broker}
              role="tab"
              aria-selected={active}
              onClick={() => setBroker(g.broker)}
              className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold transition ${
                active ? `${BROKER_TONE[g.broker].border} ${BROKER_TONE[g.broker].soft} text-white` : 'border-line bg-surface text-slate-400 hover:text-slate-200'
              }`}
            >
              <BrokerLogo broker={g.broker} className="h-4 w-4" />
              <span className="truncate">{BROKER_META[g.broker].short}</span>
            </button>
          );
        })}
      </div>

      <section className="card p-4 sm:p-6" aria-label={`${BROKER_META[broker].name} 코드`}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <BrokerBadge broker={broker} />
            <div>
              <div className="font-semibold text-white">{BROKER_META[broker].name}</div>
              <div className="num text-xs text-slate-500">{group.client}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              setOpen((prev) => {
                const next = new Set(prev);
                group.snippets.forEach((s) => (allOpen ? next.delete(s.id) : next.add(s.id)));
                return next;
              })
            }
            className="self-start rounded-lg border border-line px-3 py-1.5 text-xs text-slate-400 hover:border-line-focus hover:text-white sm:self-auto"
          >
            {allOpen ? '모두 접기' : '모두 펼치기'}
          </button>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-slate-400">{group.intro}</p>
        <div className="mt-4 space-y-2.5">
          {group.snippets.map((s) => (
            <SnippetItem key={s.id} s={s} broker={broker} open={open.has(s.id)} onToggle={() => toggle(s.id)} />
          ))}
        </div>
      </section>

      <p className="px-1 text-xs leading-relaxed text-slate-500">
        ℹ️ 위쪽 코드는 이 프로젝트 백엔드에서 예외 처리·로깅·지표 수집을 빼고 브로커 API 호출 위주로 줄인 것이고, 전체 코드는 파일 링크에서 볼 수 있습니다.
        ‘이럴 땐 이렇게’는 같은 API를 다른 상황에서 쓰는 일반적인 예시입니다.
      </p>
    </div>
  );
}
