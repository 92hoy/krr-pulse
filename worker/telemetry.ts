/**
 * Per-request observability for the AI advisor: latency, token usage, cache
 * hit, model and fallback attempts. The same object is returned to the UI
 * (compact detail row), written to Workers Logs as one JSON line, and
 * summarised in a `Server-Timing` header for browser devtools.
 */
import type { GroundingReport } from './grounding.ts';

export interface TokenUsage {
  input: number;
  output: number;
  thinking: number;
  total: number;
}

export interface Attempt {
  model: string;
  outcome: 'ok' | 'error' | 'ungrounded';
  ms: number;
  status?: number;
}

export interface Telemetry {
  requestId: string;
  endpoint: 'recommend' | 'diagnose' | 'consult';
  model: string | null;
  cache: 'HIT' | 'MISS';
  /** Total time spent inside the Worker for this request. */
  latencyMs: number;
  /** Time spent waiting on Gemini (sum over attempts). */
  llmMs: number | null;
  /** Diagnose only: time until the first streamed token. */
  ttftMs: number | null;
  tokens: TokenUsage | null;
  attempts: Attempt[];
  fallbackUsed: boolean;
  grounding: Pick<GroundingReport, 'status' | 'checkedClaims' | 'citedFacts'> & { ungrounded: number } | null;
}

interface UsageLike {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  totalTokenCount?: number;
}

export function usageFrom(meta: UsageLike | undefined | null): TokenUsage | null {
  if (!meta) return null;
  const input = meta.promptTokenCount ?? 0;
  const output = meta.candidatesTokenCount ?? 0;
  const thinking = meta.thoughtsTokenCount ?? 0;
  return { input, output, thinking, total: meta.totalTokenCount ?? input + output + thinking };
}

export function addUsage(a: TokenUsage | null, b: TokenUsage | null): TokenUsage | null {
  if (!a) return b;
  if (!b) return a;
  return { input: a.input + b.input, output: a.output + b.output, thinking: a.thinking + b.thinking, total: a.total + b.total };
}

export function newRequestId(): string {
  return crypto.randomUUID().slice(0, 8);
}

export function groundingSummary(g: GroundingReport | null): Telemetry['grounding'] {
  return g ? { status: g.status, checkedClaims: g.checkedClaims, citedFacts: g.citedFacts, ungrounded: g.ungrounded.length } : null;
}

export function serverTiming(t: Telemetry): string {
  const parts = [`total;dur=${t.latencyMs}`];
  if (t.llmMs !== null) parts.push(`llm;dur=${t.llmMs}`);
  if (t.ttftMs !== null) parts.push(`ttft;dur=${t.ttftMs}`);
  parts.push(`cache;desc=${t.cache}`);
  return parts.join(', ');
}

/** One structured line per AI request; searchable in Workers Logs (observability is enabled in wrangler.jsonc). */
export function logTelemetry(t: Telemetry): void {
  console.log(
    JSON.stringify({
      event: 'ai_call',
      requestId: t.requestId,
      endpoint: t.endpoint,
      model: t.model,
      cache: t.cache,
      latencyMs: t.latencyMs,
      llmMs: t.llmMs,
      ttftMs: t.ttftMs,
      tokensIn: t.tokens?.input ?? null,
      tokensOut: t.tokens?.output ?? null,
      tokensThinking: t.tokens?.thinking ?? null,
      fallbackUsed: t.fallbackUsed,
      attempts: t.attempts.map((a) => `${a.model}:${a.outcome}:${a.ms}ms`),
      grounding: t.grounding?.status ?? null,
      ungrounded: t.grounding?.ungrounded ?? null,
    }),
  );
}
