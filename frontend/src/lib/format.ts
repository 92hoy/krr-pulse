const intFmt = new Intl.NumberFormat('en-US');

export const fmtInt = (n: number) => intFmt.format(Math.round(n));

export const fmtSec = (ms: number) => `${(ms / 1000).toFixed(2)}s`;

export const fmtElapsed = (ms: number) => {
  const s = Math.max(0, ms) / 1000;
  return `${s < 10 ? '0' : ''}${s.toFixed(2)}s`;
};

export const fmtMs = (ms: number, digits = 2) => `${ms.toFixed(digits)}ms`;

export const fmtTime = (iso: string) => {
  const d = new Date(iso);
  return d.toLocaleTimeString('en-GB', { hour12: false }) + '.' + String(d.getMilliseconds()).padStart(3, '0');
};

export const newId = (prefix: string) => {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}_${rand}`;
};

export const newRunId = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  return `run_${stamp}_${Math.random().toString(16).slice(2, 6)}`;
};
