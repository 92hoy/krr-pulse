/**
 * Grounding checks for AI advisor output.
 *
 * The model may only state measured numbers that exist in the data it was
 * given (benchmark facts + the user's own input). This module pulls every
 * "number + unit" claim out of free text and checks it against that allowed
 * set. Config values are expected to be written as inline code (`acks=all`)
 * and are skipped, since they are suggestions rather than measurements.
 */
import { BENCHMARK_FACTS } from '../shared/benchmarkFacts.ts';

export interface NumericClaim {
  /** The matched text, e.g. "513.2ms" or "5만 TPS". */
  text: string;
  value: number;
  unit: string;
}

export interface UngroundedClaim extends NumericClaim {
  field: string;
}

export interface GroundingReport {
  status: 'verified' | 'flagged';
  /** Numeric claims found in free text. */
  checkedClaims: number;
  /** Claims that match no allowed number. */
  ungrounded: UngroundedClaim[];
  /** How many facts / input values the response cites. */
  citedFacts: number;
}

const UNIT_ALIASES: Record<string, string> = {
  tps: 'TPS',
  'msg/s': 'TPS',
  '건/초': 'TPS',
  '건/s': 'TPS',
  ms: 'ms',
  밀리초: 'ms',
  초: '초',
  s: '초',
  sec: '초',
  '%': '%',
  건: '건',
};

// number (with , separators / decimals) + optional 천/만/k + unit. The number must not be glued to a
// preceding letter or digit, so "p99", "x-max-length" or "linger.ms" never match.
const CLAIM_RE =
  /(?<![A-Za-z\d.,_-])(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s?(천|만|[kK])?\s?(TPS|tps|msg\/s|건\/초|건\/s|ms|밀리초|초|sec|s|%|건)(?![A-Za-z])/g;

const MULTIPLIER: Record<string, number> = { 천: 1_000, 만: 10_000, k: 1_000, K: 1_000 };

const BARE_NUMBER = /^\s*[\d.,~\s]+(?:천|만|[kK])?\s*(?:TPS|tps|ms|초|s|%|건)?\s*$/;

/**
 * Removes code so config values (`acks=all`, `linger.ms=5`) aren't treated as measurements.
 * A code span that holds only a number (`513.2` ms) is unwrapped instead, so backticks can't be
 * used to slip a measurement past the check.
 */
function stripCode(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`\n]*)`/g, (_, inner: string) => (BARE_NUMBER.test(inner) ? inner : ' '));
}

export function extractClaims(text: string): NumericClaim[] {
  const out: NumericClaim[] = [];
  for (const m of stripCode(text).matchAll(CLAIM_RE)) {
    const base = Number(m[1].replace(/,/g, ''));
    if (!Number.isFinite(base)) continue;
    const value = base * (m[2] ? MULTIPLIER[m[2]] : 1);
    const unit = UNIT_ALIASES[m[3].toLowerCase()] ?? UNIT_ALIASES[m[3]] ?? m[3];
    out.push({ text: m[0].trim(), value, unit });
  }
  return out;
}

export interface AllowedNumber {
  value: number;
  unit: string;
}

/** Same-unit pairwise differences and ratios, so "472ms 차이" over 513.2 and 40.9 counts as grounded. */
function derived(values: AllowedNumber[]): AllowedNumber[] {
  const out: AllowedNumber[] = [];
  for (let i = 0; i < values.length; i += 1) {
    for (let j = 0; j < values.length; j += 1) {
      if (i === j || values[i].unit !== values[j].unit || values[i].unit === '%') continue;
      const a = values[i].value;
      const b = values[j].value;
      if (a > b) out.push({ value: a - b, unit: values[i].unit });
      if (b > 0 && a > b) out.push({ value: Math.round(((a - b) / b) * 100), unit: '%' });
      // "88% 낮다" / "12% 수준": decrease relative to the larger value and plain share.
      if (a > 0 && a > b) out.push({ value: Math.round(((a - b) / a) * 100), unit: '%' }, { value: Math.round((b / a) * 100), unit: '%' });
    }
  }
  return out;
}

export function factNumbers(): AllowedNumber[] {
  return BENCHMARK_FACTS.map((f) => ({ value: f.value, unit: f.unit === '개' ? '건' : f.unit }));
}

const decimals = (n: number) => (Number.isInteger(n) ? 0 : (String(n).split('.')[1]?.length ?? 0));
const roundTo = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

/** Same value after rounding to the claim's precision (40.9 → "41"), or within 1%. */
function close(claim: number, allowed: number): boolean {
  return roundTo(allowed, decimals(claim)) === claim || Math.abs(claim - allowed) <= Math.abs(allowed) * 0.01;
}

/** Allowed if it matches an allowed number of the same unit. Seconds and ms convert both ways. */
export function isGrounded(claim: NumericClaim, allowed: AllowedNumber[]): boolean {
  return allowed.some((n) => {
    if (n.unit === claim.unit) return close(claim.value, n.value);
    if (claim.unit === '초' && n.unit === 'ms') return close(claim.value, n.value / 1000);
    if (claim.unit === 'ms' && n.unit === '초') return close(claim.value, n.value * 1000);
    return false;
  });
}

export function buildAllowed(base: AllowedNumber[]): AllowedNumber[] {
  return [...base, ...derived(base)];
}

export function checkGrounding(
  fields: { field: string; text: string }[],
  allowed: AllowedNumber[],
  citedFacts: number,
): GroundingReport {
  let checkedClaims = 0;
  const ungrounded: UngroundedClaim[] = [];
  for (const { field, text } of fields) {
    for (const claim of extractClaims(text)) {
      checkedClaims += 1;
      if (!isGrounded(claim, allowed)) ungrounded.push({ ...claim, field });
    }
  }
  return { status: ungrounded.length === 0 ? 'verified' : 'flagged', checkedClaims, ungrounded: ungrounded.slice(0, 10), citedFacts };
}

/** Counts how many of the given input numbers appear (rounded) in the text. */
export function countCitations(text: string, inputs: AllowedNumber[]): number {
  const claims = extractClaims(text);
  return inputs.filter((n) => claims.some((c) => isGrounded(c, [n]))).length;
}
