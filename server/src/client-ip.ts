import { isIP } from 'node:net';

/**
 * Client identity for rate limiting.
 *
 * A reverse proxy appends the address it accepted the connection from to the
 * END of X-Forwarded-For. Anything to the left of the right-most entry was
 * supplied by the client and can be rotated on every request, so it is never
 * trusted. With TRUST_PROXY unset, every forwarding header is ignored and the
 * socket address is used. The global endpoint limiter in server.ts is a
 * second layer that does not depend on this identity at all.
 */

const normalizeIp = (value: string): string => {
  const trimmed = value.trim();
  return trimmed.toLowerCase().startsWith('::ffff:') ? trimmed.slice(7) : trimmed;
};

export type ClientIdentityRequest = {
  socket?: { remoteAddress?: string };
  headers: Record<string, string | string[] | undefined>;
};

export function clientIdentity(request: ClientIdentityRequest, trustProxy = process.env.TRUST_PROXY === '1'): string {
  const socket = normalizeIp(request.socket?.remoteAddress ?? '');
  if (!trustProxy) return socket || 'unknown';
  const header = request.headers['x-forwarded-for'];
  const raw = Array.isArray(header) ? header.join(',') : header ?? '';
  const entries = raw.split(',');
  // Scan from the right: the nearest proxy's entry comes last. A client can
  // only prepend entries, so the first valid IP from the right is the one the
  // trusted proxy observed. Cap the scan to the last 20 entries.
  const stop = Math.max(0, entries.length - 20);
  for (let i = entries.length - 1; i >= stop; i--) {
    const candidate = normalizeIp(entries[i] ?? '');
    if (candidate && isIP(candidate)) return candidate;
  }
  return socket || 'unknown';
}
