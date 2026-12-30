import { isIP } from 'node:net';

/**
 * Client identity for rate limiting.
 *
 * Verified production X-Forwarded-For chain on Render (2026-12-30, no client
 * header): "<client IP>, <Cloudflare edge IP>, <Render internal 10.x IP>".
 * A client header is preserved at the left:
 * "<client-supplied...>, <client IP>, <Cloudflare edge IP>, <Render internal IP>".
 *
 * The trusted platform therefore appends two hops: a Cloudflare edge address
 * and a Render internal address that can change on every connection. The real
 * client is the entry just before those trailing hops. Client-supplied entries
 * to its left are ignored. Without TRUST_PROXY, every forwarding header is
 * ignored and the socket address is used. The global endpoint limiter in
 * server.ts is a second layer that does not depend on this identity.
 */

const normalizeIp = (value: string): string => {
  const trimmed = value.trim();
  return trimmed.toLowerCase().startsWith('::ffff:') ? trimmed.slice(7) : trimmed;
};

const v4ToBytes = (ip: string): number[] | null => {
  if (isIP(ip) !== 4) return null;
  return ip.split('.').map(Number);
};

const v6ToBytes = (ip: string): number[] | null => {
  if (isIP(ip) !== 6) return null;
  let text = ip;
  const lastColon = text.lastIndexOf(':');
  const tail = text.slice(lastColon + 1);
  if (tail.includes('.')) {
    const v4 = v4ToBytes(tail);
    if (!v4) return null;
    text = `${text.slice(0, lastColon + 1)}${((v4[0]! << 8) | v4[1]!).toString(16)}:${((v4[2]! << 8) | v4[3]!).toString(16)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - left.length - right.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return null;
  const groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  if (groups.length !== 8) return null;
  const bytes: number[] = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    const n = Number.parseInt(group, 16);
    bytes.push(n >> 8, n & 0xff);
  }
  return bytes;
};

const toBytes = (ip: string): number[] | null => v4ToBytes(ip) ?? v6ToBytes(ip);

const inPrefix = (bytes: number[], cidr: string): boolean => {
  const [base, bitsText] = cidr.split('/');
  const baseBytes = toBytes(base ?? '');
  const bits = Number(bitsText);
  if (!baseBytes || !Number.isInteger(bits) || baseBytes.length !== bytes.length) return false;
  const full = Math.floor(bits / 8);
  const rem = bits % 8;
  for (let i = 0; i < full; i++) if (bytes[i] !== baseBytes[i]) return false;
  if (rem) {
    const mask = (0xff << (8 - rem)) & 0xff;
    if ((bytes[full]! & mask) !== (baseBytes[full]! & mask)) return false;
  }
  return true;
};

// Hops that Render and its internal network append: private, loopback,
// link-local and unique-local addresses.
const INTERNAL_RANGES = [
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '0.0.0.0/8',
  '::1/128',
  'fc00::/7',
  'fe80::/10',
];

// Published Cloudflare edge ranges (https://www.cloudflare.com/ips-v4 and ips-v6).
// Cloudflare appends the client IP before its own edge address, so one trailing
// edge address is skipped to reach the real client.
const CLOUDFLARE_RANGES = [
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32',
];

const inAnyRange = (ip: string, ranges: string[]): boolean => {
  const bytes = toBytes(ip);
  return bytes !== null && ranges.some((cidr) => inPrefix(bytes, cidr));
};

export type ClientIdentityRequest = {
  socket?: { remoteAddress?: string };
  headers: Record<string, string | string[] | undefined>;
};

export function clientIdentity(request: ClientIdentityRequest, trustProxy = process.env.TRUST_PROXY === '1'): string {
  const socket = normalizeIp(request.socket?.remoteAddress ?? '');
  const fallback = socket || 'unknown';
  if (!trustProxy) return fallback;
  // The directly connected peer must be the local platform proxy. A public
  // peer (a direct connection that bypassed the proxy) can never supply a
  // trusted chain, so its headers are ignored.
  if (!socket || !inAnyRange(socket, INTERNAL_RANGES)) return fallback;
  const header = request.headers['x-forwarded-for'];
  const raw = Array.isArray(header) ? header.join(',') : header ?? '';
  // Only the last 20 entries matter: the platform hops are at the right.
  const entries = raw
    .split(',')
    .map(normalizeIp)
    .filter((entry) => entry !== '' && isIP(entry) !== 0)
    .slice(-20);
  if (entries.length === 0) return fallback;
  let index = entries.length - 1;
  // Skip the Render internal hop(s). Exactly one Cloudflare edge hop must come
  // next; if it does not, the chain is malformed and we fail closed to the
  // shared socket identity (plus the independent global endpoint limit).
  while (index >= 0 && inAnyRange(entries[index]!, INTERNAL_RANGES)) index--;
  if (index < 0 || !inAnyRange(entries[index]!, CLOUDFLARE_RANGES)) return fallback;
  index--;
  // The entry before the edge hop is the client. It must be a public address;
  // a private or Cloudflare address there is not a real client.
  if (index < 0) return fallback;
  const candidate = entries[index]!;
  if (inAnyRange(candidate, INTERNAL_RANGES) || inAnyRange(candidate, CLOUDFLARE_RANGES)) return fallback;
  return candidate;
}
