import { defineConfig } from 'vitest/config';
import { scryptSync } from 'node:crypto';

const passwordSalt = '00112233445566778899aabbccddeeff';
const passwordHash = scryptSync('test-operator-password', Buffer.from(passwordSalt, 'hex'), 64).toString('hex');

// The whole stack has a deterministic offline mode, so tests never need network
// access or an API key. RELAPSE_OFFLINE pins the runtime to that path.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    env: {
      RELAPSE_OFFLINE: '1',
      RELAPSE_ADMIN_EMAIL: 'operator@example.test',
      RELAPSE_ADMIN_PASSWORD_SALT: passwordSalt,
      RELAPSE_ADMIN_PASSWORD_SCRYPT: passwordHash,
      RELAPSE_AUTH_SECRET: 'test-only-secret-with-more-than-32-characters',
    },
    reporters: 'default',
  },
});
