import { defineConfig } from 'vitest/config';

// The whole stack has a deterministic offline mode, so tests never need network
// access or an API key. RELAPSE_OFFLINE pins the runtime to that path.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    env: { RELAPSE_OFFLINE: '1' },
    reporters: 'default',
  },
});
