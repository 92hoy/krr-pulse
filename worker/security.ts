/**
 * Edge WAF (5 custom rules) + security response headers for the public
 * KRR Pulse portfolio site hosted on Cloudflare Workers.
 */

export type WafRuleId =
  | 'WAF-01-METHOD'
  | 'WAF-02-SENSITIVE-PATH'
  | 'WAF-03-SCANNER-UA'
  | 'WAF-04-INJECTION'
  | 'WAF-05-ANOMALOUS-REQUEST';

export interface WafDecision {
  blocked: boolean;
  ruleId?: WafRuleId;
  status?: number;
  reason?: string;
  headers?: Record<string, string>;
}

const ALLOWED_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** The only endpoints that accept a request body (AI advisor, JSON POST). */
export const POST_ALLOWED_PATHS: ReadonlySet<string> = new Set(['/api/ai/recommend', '/api/ai/diagnose', '/api/ai/consult']);

/**
 * WAF-02: Common vulnerability scanner targets & sensitive dotfiles/backups.
 */
const SENSITIVE_PATH_PATTERN =
  /(?:^|\/)(?:\.(?:env|git|svn|hg|htaccess|htpasswd|DS_Store|aws|ssh|dockerignore|npmrc)|wp-admin|wp-login(?:\.php)?|wp-content|wp-includes|xmlrpc\.php|phpmyadmin|pma|adminer|cgi-bin|actuator|server-status|server-info|vendor\/phpunit|boaform|solr)(?:\/|$|\.)|\.(?:php|phtml|asp|aspx|jsp|jspx|cgi|sql|sqlite|db|bak|backup|old|orig|save|swp|swo|tmp|log|ini|conf|tar|tgz|gz|zip|rar|7z)$/i;

/**
 * WAF-03: Known automated vulnerability scanners & offensive recon tools.
 */
const SCANNER_UA_PATTERN =
  /\b(?:sqlmap|nikto|nmap|masscan|zgrab|dirbuster|gobuster|feroxbuster|ffuf|wfuzz|wpscan|acunetix|nessus|openvas|nuclei|hydra|havij|metasploit|burpsuite|netsparker|appscan|w3af|jaeles|dalfox|xsstrike)\b/i;

/**
 * WAF-04: Path traversal, null-byte, XSS, SQLi, and command injection probes.
 * Designed to avoid false positives on valid app queries like `?mode=demo`
 * or `?api=http://localhost:8080`.
 */
const INJECTION_PATTERNS: readonly RegExp[] = [
  // Directory traversal, normalized OS file targets & null-byte injection
  /(?:\.\.[/\\]|%2e%2e(?:%2f|%5c|\/|\\)|%00|\0|(?:^|\/)(?:etc\/(?:passwd|shadow|hosts)|proc\/self|windows\/win\.ini))/i,
  // XSS vectors
  /(?:<\s*\/?\s*(?:script|iframe|object|embed|svg|img|body)\b|javascript\s*:|vbscript\s*:|on(?:error|load|click|mouseover|focus)\s*=)/i,
  // SQL injection probes
  /(?:\bunion\b[\s+]+(?:\ball\b[\s+]+)?\bselect\b|\bselect\b[\s+]+.+\bfrom\b[\s+]+information_schema\b|(?:'|%27)\s*(?:or|and)\s+(?:'|%27)?\d+(?:'|%27)?\s*=\s*(?:'|%27)?\d+|\b(?:sleep|benchmark|waitfor\s+delay|pg_sleep)\s*\()/i,
  // OS command / template injection probes
  /(?:\$\{[^}]{0,64}\}|;\s*(?:cat|ls|id|whoami|uname|wget|curl|sh|bash|nc)\b|\|\s*(?:cat|id|whoami|sh|bash)\b|`[^`]{1,64}`)/i,
];

const MAX_URL_LENGTH = 2048;

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' http://localhost:* http://127.0.0.1:*",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; '),
};

function safeDecode(value: string): string {
  let current = value;
  for (let i = 0; i < 2; i += 1) {
    try {
      const next = decodeURIComponent(current);
      if (next === current) break;
      current = next;
    } catch {
      break;
    }
  }
  return current;
}

/**
 * Evaluates all 5 WAF rules in order and returns the first match.
 */
export function evaluateWaf(request: Request): WafDecision {
  // WAF-01: Block disallowed HTTP methods (static portfolio only needs GET/HEAD/OPTIONS,
  // plus POST on the three AI advisor endpoints)
  const method = request.method.toUpperCase();
  const postAllowed = method === 'POST' && POST_ALLOWED_PATHS.has(new URL(request.url).pathname);
  if (!ALLOWED_METHODS.has(method) && !postAllowed) {
    return {
      blocked: true,
      ruleId: 'WAF-01-METHOD',
      status: 405,
      reason: `HTTP method ${method} is not allowed`,
      headers: { Allow: 'GET, HEAD, OPTIONS' },
    };
  }

  // WAF-05 (pre-parse): Excessive URL length or anomalous HTTP protocol/headers
  if (request.url.length > MAX_URL_LENGTH) {
    return {
      blocked: true,
      ruleId: 'WAF-05-ANOMALOUS-REQUEST',
      status: 414,
      reason: 'Request URL exceeds maximum allowed length',
    };
  }

  const cf = (request as Request & { cf?: { httpProtocol?: string } }).cf;
  if (cf?.httpProtocol === 'HTTP/1.0') {
    return {
      blocked: true,
      ruleId: 'WAF-05-ANOMALOUS-REQUEST',
      status: 403,
      reason: 'Legacy HTTP/1.0 protocol is not permitted',
    };
  }

  const forwardedHost = request.headers.get('x-forwarded-host');
  if (forwardedHost && /[^a-zA-Z0-9.:-]/.test(forwardedHost)) {
    return {
      blocked: true,
      ruleId: 'WAF-05-ANOMALOUS-REQUEST',
      status: 403,
      reason: 'Malformed X-Forwarded-Host header',
    };
  }

  const url = new URL(request.url);
  const rawTarget = `${url.pathname}${url.search}`;
  const decodedPathname = safeDecode(url.pathname);
  const decodedTarget = safeDecode(rawTarget);

  // WAF-02: Block sensitive files & vulnerability scanner paths
  if (SENSITIVE_PATH_PATTERN.test(url.pathname) || SENSITIVE_PATH_PATTERN.test(decodedPathname)) {
    return {
      blocked: true,
      ruleId: 'WAF-02-SENSITIVE-PATH',
      status: 403,
      reason: 'Access to restricted or scanner target path is blocked',
    };
  }

  // WAF-03: Block empty User-Agent or known offensive scanner User-Agents
  const userAgent = request.headers.get('user-agent')?.trim() ?? '';
  if (!userAgent || SCANNER_UA_PATTERN.test(userAgent)) {
    return {
      blocked: true,
      ruleId: 'WAF-03-SCANNER-UA',
      status: 403,
      reason: 'Automated scanner or missing User-Agent is blocked',
    };
  }

  // WAF-04: Block path traversal, XSS, SQLi, and command injection probes
  for (const pattern of INJECTION_PATTERNS) {
    if (pattern.test(rawTarget) || pattern.test(decodedTarget)) {
      return {
        blocked: true,
        ruleId: 'WAF-04-INJECTION',
        status: 403,
        reason: 'Malicious request pattern detected',
      };
    }
  }

  return { blocked: false };
}

export function getClientKey(request: Request): string {
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  const forwardedFor = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwardedFor || 'unknown';
}

export function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(key)) {
      headers.set(key, value);
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function buildBlockedResponse(
  status: number,
  code: string,
  message: string,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
    ...extraHeaders,
  });
  return new Response(JSON.stringify({ error: code, message }), {
    status,
    headers,
  });
}
