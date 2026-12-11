import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';
import { GLOSSARY, type GlossaryKey } from '../content/glossary';

const OPEN_EVENT = 'krr:term-open';
const WIDTH = 264;
const canHover = () => typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

/**
 * A jargon label with a plain-language tooltip (glossary entry).
 */
export function Term({ k, children, className = '' }: { k: GlossaryKey; children?: ReactNode; className?: string }) {
  const entry = GLOSSARY[k];
  return (
    <Tooltip title={entry.term} content={entry.body} className={className}>
      {children ?? entry.term}
    </Tooltip>
  );
}

/**
 * A small ⓘ button that keeps long explanations out of the layout.
 * `label` is read by screen readers and shown as the tooltip title.
 */
export function InfoTip({ label, children, className = '', width }: { label: string; children: ReactNode; className?: string; width?: number }) {
  return (
    <Tooltip
      title={label}
      content={children}
      width={width}
      ariaLabel={`${label} 설명 보기`}
      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full align-middle text-slate-500 no-underline transition hover:bg-white/5 hover:text-slate-200 ${className}`}
      bare
    >
      <Info className="h-3.5 w-3.5" aria-hidden />
    </Tooltip>
  );
}

/**
 * Accessible tooltip. Hover or keyboard focus shows it on desktop; click / tap
 * pins it (works on touch). Outside tap or Escape closes it.
 */
export function Tooltip({
  title,
  content,
  children,
  className = '',
  width: maxWidth = WIDTH,
  ariaLabel,
  bare = false,
}: {
  title?: ReactNode;
  content: ReactNode;
  children: ReactNode;
  className?: string;
  width?: number;
  ariaLabel?: string;
  /** No dotted underline (icon triggers). */
  bare?: boolean;
}) {
  const id = useId();
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; arrow: number; above: boolean } | null>(null);

  const close = useCallback(() => {
    setOpen(false);
    setPinned(false);
  }, []);

  const show = useCallback(() => {
    window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: id }));
    setOpen(true);
  }, [id]);

  const place = useCallback(() => {
    const btn = btnRef.current;
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const width = Math.min(maxWidth, vw - 16);
    const center = r.left + r.width / 2;
    const left = Math.max(8, Math.min(vw - width - 8, center - width / 2));
    const popH = popRef.current?.offsetHeight ?? 110;
    const above = r.bottom + popH + 12 > window.innerHeight && r.top - popH - 12 > 0;
    setPos({ top: above ? r.top - popH - 8 : r.bottom + 8, left, arrow: center - left, above });
  }, [maxWidth]);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onOther = (e: Event) => (e as CustomEvent<string>).detail !== id && close();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!btnRef.current?.contains(t) && !popRef.current?.contains(t)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close();
        btnRef.current?.focus();
      }
    };
    window.addEventListener(OPEN_EVENT, onOther);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener(OPEN_EVENT, onOther);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, id, close, place]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-expanded={open}
        aria-label={ariaLabel}
        aria-describedby={open ? id : undefined}
        onMouseEnter={() => canHover() && show()}
        onMouseLeave={() => canHover() && !pinned && setOpen(false)}
        onFocus={() => canHover() && show()}
        onBlur={() => !pinned && setOpen(false)}
        onClick={(e) => {
          e.stopPropagation();
          if (pinned) return close();
          setPinned(true);
          show();
        }}
        className={`cursor-help focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-kafka/60 ${
          bare ? '' : 'underline decoration-slate-500 decoration-dotted underline-offset-[3px] hover:decoration-slate-300'
        } ${className}`}
      >
        {children}
      </button>
      {open &&
        createPortal(
          <div
            ref={popRef}
            id={id}
            role="tooltip"
            style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: Math.min(maxWidth, window.innerWidth - 16) }}
            className="fixed z-[60] animate-feed-in rounded-xl border border-line-focus bg-elevated px-3.5 py-3 text-left font-sans text-xs normal-case leading-relaxed tracking-normal text-slate-300 shadow-2xl shadow-black/50"
          >
            {pos && (
              <span
                aria-hidden
                className={`absolute h-2.5 w-2.5 rotate-45 border-line-focus bg-elevated ${pos.above ? '-bottom-[6px] border-b border-r' : '-top-[6px] border-l border-t'}`}
                style={{ left: Math.max(10, Math.min(pos.arrow - 5, maxWidth - 20)) }}
              />
            )}
            {title && <div className="mb-1 text-[13px] font-semibold text-white">{title}</div>}
            {content}
          </div>,
          document.body,
        )}
    </>
  );
}
