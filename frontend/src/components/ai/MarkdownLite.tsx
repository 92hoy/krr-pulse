import { Fragment, type ReactNode } from 'react';

/**
 * Tiny, safe Markdown renderer for streamed model output: headings, lists,
 * **bold**, `code` and paragraphs. Builds React nodes only (no innerHTML).
 */
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('**')) out.push(<strong key={i++} className="font-semibold text-white">{tok.slice(2, -2)}</strong>);
    else out.push(<code key={i++} className="num rounded bg-elevated px-1 py-0.5 text-[12px] text-indigo-200">{tok.slice(1, -1)}</code>);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function MarkdownLite({ text, streaming }: { text: string; streaming?: boolean }) {
  const lines = text.split('\n');
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? 'ol' : 'ul';
    blocks.push(
      <Tag key={`l${blocks.length}`} className={`my-2 space-y-1 pl-5 ${list.ordered ? 'list-decimal' : 'list-disc'} marker:text-slate-500`}>
        {list.items.map((it, j) => (
          <li key={j}>{inline(it)}</li>
        ))}
      </Tag>,
    );
    list = null;
  };

  lines.forEach((raw, idx) => {
    const line = raw.trimEnd();
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      const size = heading[1].length <= 2 ? 'text-base' : 'text-sm';
      blocks.push(
        <h4 key={idx} className={`mt-4 first:mt-0 ${size} font-semibold text-white`}>
          {inline(heading[2].replace(/\*\*/g, ''))}
        </h4>,
      );
    } else if (bullet || ordered) {
      const isOrdered = Boolean(ordered);
      if (list && list.ordered !== isOrdered) flush();
      if (!list) list = { ordered: isOrdered, items: [] };
      list.items.push((bullet ?? ordered)![1]);
    } else if (line.trim() === '') {
      flush();
    } else {
      flush();
      blocks.push(
        <p key={idx} className="my-2">
          {inline(line)}
        </p>,
      );
    }
  });
  flush();

  return (
    <div className="text-sm leading-relaxed text-slate-300">
      {blocks.map((b, i) => (
        <Fragment key={i}>{b}</Fragment>
      ))}
      {streaming && <span className="ml-0.5 inline-block h-4 w-1.5 translate-y-0.5 animate-pulse-dot bg-indigo-300" aria-hidden />}
    </div>
  );
}
