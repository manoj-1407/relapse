/**
 * Relapse integration for the checkout demo.
 *
 * Uses the shipped SDK (@relapse/guard) for the two guard calls every agent
 * makes (guard before an action, record the verified outcome after it), and the
 * HTTP API for incident ingestion and for reading the operator views.
 *
 * Sign-in is optional: in operator-auth mode pass email and password; on the
 * public demo a visitor sandbox is used and its cookie is carried across calls.
 */
import { createHmac } from 'node:crypto';
import { RelapseClient } from '../../packages/sdk/src/index.ts';

function absorbCookies(res, jar) {
  const lines = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const line of lines) {
    const pair = line.split(';')[0] ?? '';
    const index = pair.indexOf('=');
    if (index <= 0) continue;
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    if (!name) continue;
    if (value === '') jar.delete(name);
    else jar.set(name, value);
  }
}

export class RelapseDemoClient {
  constructor({ baseUrl, ingestSecret, cookies }) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.ingestSecret = ingestSecret ?? '';
    this.jar = new Map(Object.entries(cookies ?? {}));
    this.sdk = null;
  }

  /** Cookies to carry into another client (used to keep one public-demo sandbox). */
  get cookies() {
    return Object.fromEntries(this.jar);
  }

  async #request(path, { method = 'GET', rawBody, headers = {} } = {}) {
    const cookie = [...this.jar].map(([name, value]) => `${name}=${value}`).join('; ');
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        ...(rawBody ? { 'content-type': 'application/json' } : {}),
        ...(cookie ? { cookie } : {}),
        ...headers,
      },
      body: rawBody,
    });
    absorbCookies(res, this.jar);
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }
    if (!res.ok) {
      const message = data?.error ?? data?.message ?? text.slice(0, 200);
      const error = new Error(`${method} ${path} failed with ${res.status}: ${message}`);
      error.status = res.status;
      throw error;
    }
    return data;
  }

  /**
   * Read the deployment config (which also issues the visitor cookie on the
   * public demo), optionally sign in as the operator, then create the SDK
   * client with the same cookies.
   */
  async connect({ email, password } = {}) {
    const config = await this.#request('/api/config');
    if (email && password) {
      await this.#request('/api/auth/login', { method: 'POST', rawBody: JSON.stringify({ email, password }) });
    }
    this.sdk = new RelapseClient({ baseUrl: this.baseUrl, cookies: this.cookies });
    return config;
  }

  /** Submit operational evidence through the generic alert-ingest webhook. */
  async ingestIncident(payload) {
    const rawBody = JSON.stringify(payload);
    const headers = {};
    if (this.ingestSecret) {
      headers['x-relapse-signature'] = `sha256=${createHmac('sha256', this.ingestSecret).update(rawBody).digest('hex')}`;
    }
    return this.#request('/api/ingest/generic', { method: 'POST', rawBody, headers });
  }

  guard(request) {
    return this.sdk.guard(request);
  }

  record(outcome) {
    return this.sdk.record(outcome);
  }

  session() {
    return this.#request('/api/session');
  }

  memory() {
    return this.#request('/api/memory');
  }

  lifecycle() {
    return this.#request('/api/lifecycle');
  }
}
