import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:8787',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'npm start',
      url: 'http://127.0.0.1:8787/api/health',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
      env: {
        PORT: '8787',
        RELAPSE_OFFLINE: '1',
        // The suite sends more than 30 POSTs per minute from one IP; the
        // per-IP write limiter is a production shedder, not an e2e behaviour.
        RELAPSE_BENCHMARK: '1',
        TRUST_PROXY: '0',
        RELAPSE_ADMIN_EMAIL: 'operator@example.test',
        RELAPSE_ADMIN_PASSWORD_SALT: '00112233445566778899aabbccddeeff',
        RELAPSE_ADMIN_PASSWORD_SCRYPT: '3cb8e2cd128afbc763920ab27e6f37dfc74ff2f42e21139284be22b04b387a9f6d69b18ed78a0c9f67bf773dd163a951d6733010c4aaf1e1b655aa75b453b3c5',
        RELAPSE_AUTH_SECRET: 'test-only-secret-with-more-than-32-characters',
      },
    },
    // A second, login-free server for the public front door: the judge tour must
    // run for a first-time visitor with no sign-in, which is exactly what
    // RELAPSE_PUBLIC_DEMO gives (see e2e/judge-mode.spec.ts).
    {
      command: 'npm start',
      url: 'http://127.0.0.1:8788/api/health',
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
      env: {
        PORT: '8788',
        RELAPSE_OFFLINE: '1',
        RELAPSE_BENCHMARK: '1',
        RELAPSE_PUBLIC_DEMO: '1',
        TRUST_PROXY: '0',
      },
    },
  ],
});
