import {
  buildBlockedResponse,
  evaluateWaf,
  getClientKey,
  withSecurityHeaders,
} from './security.ts';
import type { AiBudgetNamespace } from './aiBudget.ts';

export interface RateLimitBinding {
  limit(options: { key: string; delta?: number }): Promise<{ success: boolean }>;
}

export interface AssetsBinding {
  fetch(request: Request | string | URL): Promise<Response>;
}

export interface Env {
  ASSETS: AssetsBinding;
  RATE_LIMITER: RateLimitBinding;
  /** Set with `npx wrangler secret put GEMINI_API_KEY` (never committed). */
  GEMINI_API_KEY: string;
  /** Daily AI usage counters. The AI endpoints refuse to call Gemini without it. */
  AI_BUDGET?: AiBudgetNamespace;
}

export interface WorkerContext {
  waitUntil(promise: Promise<unknown>): void;
}

const NOOP_CONTEXT: WorkerContext = { waitUntil: () => {} };

const RATE_LIMIT_MAX_REQUESTS = 120;
const RATE_LIMIT_WINDOW_SECONDS = 60;

export default {
  async fetch(request: Request, env: Env, ctx: WorkerContext = NOOP_CONTEXT): Promise<Response> {
    const clientIp = getClientKey(request);
    const url = new URL(request.url);

    // 1. Evaluate 5 WAF rules
    const waf = evaluateWaf(request);
    if (waf.blocked) {
      console.warn(
        JSON.stringify({
          event: 'waf_block',
          ruleId: waf.ruleId,
          method: request.method,
          path: url.pathname,
          clientIp,
        }),
      );
      return buildBlockedResponse(
        waf.status ?? 403,
        waf.ruleId ?? 'WAF_BLOCKED',
        waf.reason ?? 'Request blocked by WAF',
        waf.headers,
      );
    }

    // 2. Evaluate 1 Rate Limiting rule (120 requests / 60s per client IP)
    if (env.RATE_LIMITER) {
      const { success } = await env.RATE_LIMITER.limit({ key: `ip:${clientIp}` });
      if (!success) {
        console.warn(
          JSON.stringify({
            event: 'rate_limit_exceeded',
            ruleId: 'RATE-01-IP-LIMIT',
            method: request.method,
            path: url.pathname,
            clientIp,
          }),
        );
        return buildBlockedResponse(
          429,
          'RATE-01-IP-LIMIT',
          'Too many requests. Please try again shortly.',
          {
            'Retry-After': String(RATE_LIMIT_WINDOW_SECONDS),
            'X-RateLimit-Limit': String(RATE_LIMIT_MAX_REQUESTS),
            'X-RateLimit-Window': String(RATE_LIMIT_WINDOW_SECONDS),
          },
        );
      }
    }

    // 3. AI Architecture Advisor API (/api/ai/*). Loaded lazily so static traffic
    //    and the WAF unit tests never pull in the Gemini SDK.
    if (url.pathname.startsWith('/api/ai/')) {
      const { handleAiRequest } = await import('./ai.ts');
      const aiResponse = await handleAiRequest(request, env, ctx, clientIp);
      if (aiResponse) return withSecurityHeaders(aiResponse);
    }

    // 4. Serve static SPA assets and attach security headers
    const assetResponse = await env.ASSETS.fetch(request);
    return withSecurityHeaders(assetResponse);
  },
};
