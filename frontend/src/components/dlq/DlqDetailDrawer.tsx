import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { fmtInt, fmtTime } from '../../lib/format';
import { BROKER_META, BROKER_TONE } from '../../lib/brokers';
import { MECHANISM } from '../../lib/mechanisms';
import { BROKERS, type BrokerId, type DlqItem, type DlqLaneState, type DlqReasonCode, type ScenarioState } from '../../types/brokerArena';
import { BrokerLogo } from '../icons';
import { Button } from '../ui';

type Filter = 'ALL' | DlqReasonCode;

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'ALL', label: '전체' },
  { id: 'NEGATIVE_QUANTITY', label: '음수 수량' },
  { id: 'PG_TIMEOUT', label: 'PG 타임아웃' },
];

const REASON_TONE: Record<DlqReasonCode, string> = {
  NEGATIVE_QUANTITY: 'border-danger/40 bg-danger/10 text-rose-300',
  PG_TIMEOUT: 'border-rabbit/40 bg-rabbit/10 text-amber-300',
};

/** Tiny JSON syntax highlighter — no dependency needed. */
function JsonView({ value }: { value: unknown }) {
  const json = JSON.stringify(value, null, 2);
  const parts: ReactNode[] = [];
  const re = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\b\d+(?:\.\d+)?\b)|\b(true|false|null)\b/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(json))) {
    if (m.index > last) parts.push(json.slice(last, m.index));
    if (m[1]) {
      const isKey = !!m[2];
      parts.push(
        <span key={i++} className={isKey ? 'text-sky-300' : 'text-emerald-300'}>
          {m[1]}
        </span>,
      );
      if (m[2]) parts.push(m[2]);
    } else if (m[3]) {
      const neg = m[3].startsWith('-');
      parts.push(
        <span key={i++} className={neg ? 'font-semibold text-rose-400' : 'text-amber-300'}>
          {m[3]}
        </span>,
      );
    } else if (m[4]) {
      parts.push(
        <span key={i++} className="text-violet-300">
          {m[4]}
        </span>,
      );
    }
    last = re.lastIndex;
  }
  parts.push(json.slice(last));
  return (
    <pre className="num max-h-72 overflow-auto rounded-lg border border-line bg-canvas p-3 text-xs leading-relaxed text-slate-400">
      {parts.map((p, idx) => (
        <Fragment key={idx}>{p}</Fragment>
      ))}
    </pre>
  );
}

function ItemDetail({ item }: { item: DlqItem }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="num text-base font-semibold text-white">{item.orderId}</span>
        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${REASON_TONE[item.reasonCode]}`}>
          {item.reasonLabel} · {item.reasonCode}
        </span>
      </div>
      <div className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-rose-200">
        <span className="num">{item.errorMessage}</span>
      </div>
      <dl className="num grid grid-cols-3 gap-2 text-xs">
        <div className="rounded-lg bg-elevated px-3 py-2">
          <dt className="text-slate-500">재시도</dt>
          <dd className="mt-0.5 font-semibold text-slate-100">
            {item.retryCount} / {item.maxRetry}
          </dd>
        </div>
        <div className="col-span-2 rounded-lg bg-elevated px-3 py-2">
          <dt className="text-slate-500">격리 시각</dt>
          <dd className="mt-0.5 font-semibold text-slate-100">{item.quarantinedAt ? fmtTime(item.quarantinedAt) : '—'}</dd>
        </div>
      </dl>
      <div>
        <div className="mb-1.5 text-xs font-medium text-slate-400">rawPayload</div>
        <JsonView value={item.rawPayload} />
      </div>
      {item.headers && (
        <div>
          <div className="mb-1.5 text-xs font-medium text-slate-400">headers · 브로커 메타데이터</div>
          <JsonView value={item.headers} />
        </div>
      )}
    </div>
  );
}

export function DlqDetailDrawer({
  open,
  onClose,
  dlq,
  broker,
  onBrokerChange,
  onReplay,
}: {
  open: boolean;
  onClose: () => void;
  dlq: ScenarioState<DlqLaneState>;
  broker: BrokerId;
  onBrokerChange: (b: BrokerId) => void;
  onReplay: () => void;
}) {
  const lane = dlq.lanes[broker];
  const [filter, setFilter] = useState<Filter>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const items = useMemo(
    () => (filter === 'ALL' ? lane.items : lane.items.filter((i) => i.reasonCode === filter)),
    [lane.items, filter],
  );
  const selected = items.find((i) => i.dlqId === selectedId) ?? items[0] ?? null;
  const replaying = BROKERS.some((b) => dlq.lanes[b].status === 'REPLAYING');

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  return (
    <div className={`fixed inset-0 z-50 ${open ? '' : 'pointer-events-none'}`} inert={!open}>
      <div
        className={`absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity duration-300 ${open ? 'opacity-100' : 'opacity-0'}`}
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="dlq-title"
        className={`absolute inset-y-0 right-0 flex w-full max-w-xl flex-col border-l border-line bg-surface shadow-2xl transition-transform duration-300 ease-out ${
          open ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <div className={`flex items-center gap-2 text-xs font-semibold tracking-wider ${BROKER_TONE[broker].text}`}>
              <BrokerLogo broker={broker} className="h-3.5 w-3.5" /> {BROKER_META[broker].short} · {MECHANISM.isolation[broker].location}
            </div>
            <h2 id="dlq-title" className="mt-1 text-lg font-semibold text-white">
              격리 내역
            </h2>
            <p className="num mt-0.5 text-xs text-slate-400">
              정상 {fmtInt(lane.summary.successCount)} · 격리 {fmtInt(lane.summary.dlqCount)} · 음수 수량{' '}
              {lane.summary.reasonBreakdown.NEGATIVE_QUANTITY} · PG 타임아웃 {lane.summary.reasonBreakdown.PG_TIMEOUT}
            </p>
          </div>
          <button
            ref={closeRef}
            onClick={onClose}
            className="rounded-lg border border-line px-2.5 py-1 text-slate-300 hover:border-line-focus hover:text-white"
            aria-label="닫기"
          >
            ✕
          </button>
        </header>

        <div className="grid grid-cols-3 gap-1.5 border-b border-line px-5 py-3" role="tablist" aria-label="브로커 선택">
          {BROKERS.map((b) => (
            <button
              key={b}
              role="tab"
              aria-selected={b === broker}
              onClick={() => {
                onBrokerChange(b);
                setSelectedId(null);
              }}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-line px-2 py-1.5 text-xs text-slate-400 hover:text-slate-200 aria-selected:border-line-focus aria-selected:bg-elevated aria-selected:text-white"
            >
              <BrokerLogo broker={b} className="h-3.5 w-3.5" />
              <span className="truncate">{BROKER_META[b].short}</span>
              <span className="num opacity-60">{dlq.lanes[b].items.length}</span>
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {lane.lastReplay && (
            <div className="mb-4 rounded-xl border border-success/30 bg-success/5 p-3">
              <div className="text-sm font-semibold text-success">
                최근 일괄 복구 · {fmtInt(lane.lastReplay.recoveredCount)} / {fmtInt(lane.lastReplay.totalCount)}건 복구
              </div>
              <ul className="num mt-2 max-h-40 space-y-1 overflow-y-auto text-xs">
                {[...lane.lastReplay.results].sort((a, b) => (a.status === b.status ? 0 : a.status === 'STILL_FAILED' ? -1 : 1)).map((r) => (
                  <li key={r.dlqId} className="flex gap-2">
                    <span className={r.status === 'RECOVERED' ? 'text-success' : 'text-warning'}>
                      {r.status === 'RECOVERED' ? '✓' : '!'}
                    </span>
                    <span className="w-20 shrink-0 text-slate-200">{r.orderId}</span>
                    <span className="truncate text-slate-400">{r.note}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {lane.items.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">격리된 메시지가 없습니다.</p>
          ) : (
            <>
              <div className="mb-3 flex gap-1.5" role="tablist">
                {FILTERS.map((f) => {
                  const count =
                    f.id === 'ALL' ? lane.items.length : lane.items.filter((i) => i.reasonCode === f.id).length;
                  return (
                    <button
                      key={f.id}
                      role="tab"
                      aria-selected={filter === f.id}
                      onClick={() => setFilter(f.id)}
                      className="rounded-full border border-line px-3 py-1 text-xs text-slate-400 hover:text-slate-200 aria-selected:border-line-focus aria-selected:bg-elevated aria-selected:text-white"
                    >
                      {f.label} <span className="num opacity-70">{count}</span>
                    </button>
                  );
                })}
              </div>

              <ul className="max-h-56 divide-y divide-line overflow-y-auto rounded-xl border border-line">
                {items.map((item) => {
                  const active = selected?.dlqId === item.dlqId;
                  return (
                    <li key={item.dlqId}>
                      <button
                        onClick={() => setSelectedId(item.dlqId)}
                        className={`flex w-full items-center gap-3 px-3 py-2 text-left text-sm transition ${
                          active ? 'bg-elevated' : 'hover:bg-white/[0.03]'
                        }`}
                      >
                        <span className="num w-20 shrink-0 font-semibold text-slate-100">{item.orderId}</span>
                        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] ${REASON_TONE[item.reasonCode]}`}>
                          {item.reasonLabel}
                        </span>
                        <span className="num ml-auto shrink-0 text-xs text-slate-500">
                          retry {item.retryCount}/{item.maxRetry}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>

              {selected && (
                <div className="mt-4">
                  <ItemDetail item={selected} />
                </div>
              )}
            </>
          )}
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-line px-5 py-4">
          <p className="text-xs text-slate-500">
            세 브로커의 격리분을 함께 복구합니다. 음수 수량은 보정 후, PG 타임아웃은 재승인 후 재발행합니다.
          </p>
          <Button variant="rabbit" onClick={onReplay} disabled={replaying || BROKERS.every((b) => dlq.lanes[b].items.length === 0)} className="shrink-0">
            {replaying ? '복구 중…' : `🔁 ${fmtInt(BROKERS.reduce((n, b) => n + dlq.lanes[b].items.length, 0))}건 일괄 복구`}
          </Button>
        </footer>
      </aside>
    </div>
  );
}
