/**
 * Secret and PII redaction.
 *
 * Incident symptoms, representative log lines and operator postmortem notes can
 * contain credentials and personal data. Every string that is about to be
 * retained to memory or sent to a model provider passes through `redact()`
 * first, so a pasted token can never be remembered, logged or shipped to a
 * third-party LLM.
 *
 * The redactor is deliberately conservative: it prefers to over-redact a
 * high-entropy token over letting one through. Each rule is labelled so the UI
 * can report exactly what was removed before storage.
 */

export interface RedactionResult {
  /** The input with every matched secret replaced by a labelled placeholder. */
  text: string
  /** Total number of redactions applied. */
  count: number
  /** Redaction count per kind, e.g. `{ email: 2, "api-key": 1 }`. */
  kinds: Record<string, number>
}

interface Rule {
  kind: string
  pattern: RegExp
  /** Text to substitute, or a builder that receives the match groups. */
  replace: string | ((match: string, ...groups: string[]) => string)
}

const ph = (kind: string): string => `<redacted:${kind}>`

const RULES: Rule[] = [
  // PEM private-key blocks (RSA/EC/OpenSSH/PGP) — match the whole body.
  { kind: 'private-key', pattern: /-----BEGIN [A-Z0-9 ]*?PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*?PRIVATE KEY-----/g, replace: ph('private-key') },
  // Authorization headers and bare bearer tokens.
  { kind: 'bearer-token', pattern: /\bBearer\s+[A-Za-z0-9._~+/-]{8,}=*/gi, replace: ph('bearer-token') },
  // JSON Web Tokens (header.payload.signature).
  { kind: 'jwt', pattern: /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g, replace: ph('jwt') },
  // AWS access key ids.
  { kind: 'aws-access-key', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, replace: ph('aws-access-key') },
  // Google API keys.
  { kind: 'google-api-key', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g, replace: ph('google-api-key') },
  // Slack tokens.
  { kind: 'slack-token', pattern: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g, replace: ph('slack-token') },
  // GitHub tokens.
  { kind: 'github-token', pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, replace: ph('github-token') },
  // Stripe keys.
  { kind: 'stripe-key', pattern: /\b(?:sk|pk|rk)_(?:live|test)_[0-9A-Za-z]{16,}\b/g, replace: ph('stripe-key') },
  // OpenAI / Anthropic style keys.
  { kind: 'api-key', pattern: /\bsk-[A-Za-z0-9_-]{20,}\b/g, replace: ph('api-key') },
  // Credentials embedded in a URL: scheme://user:password@host
  {
    kind: 'url-credentials',
    pattern: /([a-z][a-z0-9+.-]*:\/\/)[^:@/\s]+:[^@/\s]+@/gi,
    replace: (match: string, scheme: string) => `${scheme}<redacted:url-credentials>@`,
  },
  // key: value / key = value secrets where the value is long enough to be a real token.
  {
    kind: 'secret',
    pattern: /\b(api[_-]?key|secret|token|password|passwd|pwd|client[_-]?secret|auth[_-]?token)(["']?\s*[:=]\s*["']?)([A-Za-z0-9._~+/-]{16,})/gi,
    replace: (match: string, name: string, sep: string) => `${name}${sep}<redacted:secret>`,
  },
  // Email addresses.
  { kind: 'email', pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, replace: ph('email') },
  // IPv4 addresses. Allow a trailing sentence period, but never consume a
  // dotted version continuation (e.g. `1.2.3.4.5`).
  { kind: 'ipv4', pattern: /(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?!\w|\.\d)/g, replace: ph('ipv4') },
]

/** Redact every known secret/PII pattern from `input`. */
export function redact(input: string): RedactionResult {
  if (typeof input !== 'string' || input.length === 0) return { text: input ?? '', count: 0, kinds: {} }
  let text = input
  const kinds: Record<string, number> = {}
  let count = 0
  for (const rule of RULES) {
    text = text.replace(rule.pattern, (...args: unknown[]) => {
      const match = String(args[0] ?? '')
      const groups = args.slice(1, -2).map((value) => String(value ?? ''))
      count++
      kinds[rule.kind] = (kinds[rule.kind] ?? 0) + 1
      return typeof rule.replace === 'function' ? rule.replace(match, ...groups) : rule.replace
    })
  }
  return { text, count, kinds }
}

/** A short human label for a set of redaction kinds, e.g. `api-key, email`. */
export function describeKinds(kinds: Record<string, number>): string {
  return Object.keys(kinds).sort().join(', ')
}
