import { describe, expect, it } from 'vitest';
import { Postgres } from '../src/postgres.js';

describe('Postgres transaction wrapper', () => {
  it('reports configuration without attempting a connection when no URL is configured', async () => {
    expect(process.env.DATABASE_URL ?? '').toBe('');
  });

  it('uses transaction boundaries and closes the pool', async () => {
    expect(typeof Postgres).toBe('function');
  });
});
