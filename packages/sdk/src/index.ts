/**
 * Relapse Agent Guard — a tiny, dependency-free client.
 *
 * Relapse turns incident memory into an enforced rule: "this failed here, do
 * not run it again", and the rule expires when the version changes. Any agent —
 * SRE, coding or CI — calls `guard()` before it acts, and `record()` afterwards
 * so the next call can block or promote the action.
 *
 * Zero runtime dependencies; uses global fetch (Node 18+ or a browser).
 */

export type GuardDomain = 'sre' | 'coding' | 'ci';
export type GuardVerdict = 'allow' | 'block' | 'stale' | 'escalate';
export type EvidenceClass = 'verified' | 'observation' | 'assertion';

export interface GuardContext {
  version: string;
  signature: string;
}

export interface GuardRequest {
  domain: GuardDomain;
  subject: string;
  context: GuardContext;
  proposedAction: string;
}

export interface GuardEvidence {
  id: string;
  class: EvidenceClass;
  text: string;
  version?: string;
  at?: string;
}

export interface GuardResult {
  verdict: GuardVerdict;
  action: string;
  subject: string;
  version: string;
  reason: string;
  evidence: GuardEvidence[];
  /** Actions verified to work on this version, best-first. Never the proposed action. */
  alternatives: string[];
  memoryMode: 'hindsight' | 'offline';
  requestId: string;
}

export interface GuardOutcome {
  domain: GuardDomain;
  subject: string;
  context: GuardContext;
  action: string;
  outcome: 'worked' | 'failed';
  /** Optional operator note. Redacted and stored as an assertion, never as evidence. */
  note?: string;
}

export interface RelapseClientOptions {
  /** Base URL of the Relapse server, e.g. https://relapse.onrender.com */
  baseUrl: string;
  /** Operator session cookie value, for deployments that are not in public demo mode. */
  session?: string;
  /** Extra cookies to send with every call (for example a visitor cookie issued by a proxy). */
  cookies?: Record<string, string>;
  /** Override the fetch implementation (for tests or a Node < 18 polyfill). */
  fetch?: typeof globalThis.fetch;
}

export class RelapseError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'RelapseError';
    this.status = status;
  }
}

/** Thrown by `guardOrThrow` when the guard refuses an action (verdict block or escalate). */
export class GuardBlockedError extends RelapseError {
  readonly result: GuardResult;
  constructor(result: GuardResult) {
    super(409, `Guard ${result.verdict}: ${result.reason}`);
    this.name = 'GuardBlockedError';
    this.result = result;
  }
}

export class RelapseClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly jar = new Map<string, string>();

  constructor(options: RelapseClientOptions) {
    if (!options?.baseUrl) throw new RelapseError(0, 'baseUrl is required');
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    const impl = options.fetch ?? globalThis.fetch;
    if (typeof impl !== 'function') throw new RelapseError(0, 'global fetch is unavailable; pass options.fetch');
    this.fetchImpl = impl;
    if (options.session) this.jar.set('relapse_session', options.session);
    for (const [name, value] of Object.entries(options.cookies ?? {})) this.jar.set(name, value);
  }

  /** Sign in as the operator. Not needed when the server runs in public demo mode. */
  async login(email: string, password: string): Promise<{ authenticated: boolean; email?: string }> {
    return this.post('/api/auth/login', { email, password });
  }

  /** Ask whether an action may run, here, on this version. */
  async guard(request: GuardRequest): Promise<GuardResult> {
    return this.post('/api/guard', request);
  }

  /** Like `guard()`, but throws `GuardBlockedError` on a `block` or `escalate` verdict. */
  async guardOrThrow(request: GuardRequest): Promise<GuardResult> {
    const result = await this.guard(request);
    if (result.verdict === 'block' || result.verdict === 'escalate') throw new GuardBlockedError(result);
    return result;
  }

  /** Record what actually happened after a guarded action ran. */
  async record(outcome: GuardOutcome): Promise<{ ok: boolean; redacted: number }> {
    return this.post('/api/outcome', outcome);
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    const cookie = this.cookieHeader();
    if (cookie) headers.cookie = cookie;
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
    this.absorb(res);
    const text = await res.text();
    const data = (text ? JSON.parse(text) : {}) as unknown;
    if (!res.ok) {
      const message = data && typeof data === 'object' && 'error' in data ? String((data as { error: unknown }).error) : res.statusText;
      throw new RelapseError(res.status, message || `request failed with status ${res.status}`);
    }
    return data as T;
  }

  private cookieHeader(): string | undefined {
    if (!this.jar.size) return undefined;
    return [...this.jar].map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join('; ');
  }

  /** Keep visitor/session cookies so a public-demo sandbox stays the same across calls. */
  private absorb(res: { headers: unknown }): void {
    const headers = res.headers as { getSetCookie?: () => string[]; get?: (name: string) => string | null };
    let lines: string[] = [];
    if (typeof headers.getSetCookie === 'function') lines = headers.getSetCookie();
    else if (typeof headers.get === 'function') {
      const single = headers.get('set-cookie');
      if (single) lines = [single];
    }
    for (const line of lines) {
      const pair = line.split(';')[0] ?? '';
      const index = pair.indexOf('=');
      if (index < 0) continue;
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      if (!name) continue;
      if (value === '') this.jar.delete(name);
      else this.jar.set(name, decodeURIComponent(value));
    }
  }
}
