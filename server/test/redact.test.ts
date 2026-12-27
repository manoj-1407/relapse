import { describe, expect, it } from 'vitest';
import { redact } from '../src/redact.js';

/**
 * A corpus of realistic-looking fake secrets that must never survive into
 * retained content. The values are assembled at runtime so the source file
 * itself contains no contiguous token for a secret scanner to trip on.
 */
const SECRETS: { kind: string; value: string }[] = [
  { kind: 'aws-access-key', value: ['AKIA', 'IOSFODNN7EXAMPLE'].join('') },
  { kind: 'google-api-key', value: ['AIza', 'SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q'].join('') },
  { kind: 'github-token', value: ['ghp_', '0123456789abcdefghijklmnopqrstuvwxyz'].join('') },
  { kind: 'slack-token', value: ['xoxb', '1234567890', 'abcdefghijklmno'].join('-') },
  { kind: 'stripe-key', value: ['sk', 'live', '0123456789abcdefghijklmn'].join('_') },
  { kind: 'api-key', value: ['sk', 'proj', '0123456789abcdefghijklmnopqrstuvwxyzABCD'].join('-') },
  { kind: 'jwt', value: ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'].join('.') },
  { kind: 'bearer-token', value: ['Bearer', 'eyJhbGciOiJIUzI1NiJ9.abcdefghijklmnop'].join(' ') },
  { kind: 'email', value: 'oncall.engineer@example.com' },
  { kind: 'ipv4', value: '10.42.7.19' },
  { kind: 'url-credentials', value: ['https://admin:', 's3cr3tpassw0rd', '@db.internal'].join('') },
  { kind: 'secret', value: ['password="', 'hunter2hunter2hunter2', '"'].join('') },
  { kind: 'private-key', value: ['-----BEGIN RSA PRIVATE KEY-----\n', 'MIIEowIBAAKCAQEA1234567890abcdef\n', '-----END RSA PRIVATE KEY-----'].join('') },
];

describe('redact', () => {
  it('removes every secret in the corpus from a realistic log line', () => {
    for (const { kind, value } of SECRETS) {
      const text = `Incident on checkout-api v2: request failed with ${value} and retried.`;
      const result = redact(text);
      expect(result.count, `expected ${kind} to be redacted`).toBeGreaterThan(0);
      // The literal secret must not survive anywhere in the redacted output.
      const probe = kind === 'bearer-token' ? value.replace('Bearer ', '') : value.split('\n')[0]!;
      expect(result.text).not.toContain(probe);
      expect(result.text).toContain('<redacted:');
    }
  });

  it('counts each redaction and reports the kinds', () => {
    const text = 'Contact oncall@example.com or ops@example.com about 10.1.2.3 and 10.1.2.4.';
    const result = redact(text);
    expect(result.count).toBe(4);
    expect(result.kinds.email).toBe(2);
    expect(result.kinds.ipv4).toBe(2);
  });

  it('leaves ordinary incident text untouched', () => {
    const text = "On checkout-api v2, for 'db-pool-exhaustion' (pool timed out after 5s), the action raise_pool_size failed.";
    const result = redact(text);
    expect(result.count).toBe(0);
    expect(result.text).toBe(text);
  });

  it('is idempotent — a second pass changes nothing', () => {
    const once = redact('token=abcdefghijklmnopqrstuvwx for user@example.com');
    const twice = redact(once.text);
    expect(twice.count).toBe(0);
    expect(twice.text).toBe(once.text);
  });

  it('handles empty input safely', () => {
    const result = redact('');
    expect(result).toEqual({ text: '', count: 0, kinds: {} });
  });
});
