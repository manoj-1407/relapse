import { afterEach, describe, expect, it, vi } from 'vitest';

const original = process.env.DATABASE_URL;

afterEach(() => {
  if (original === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = original;
  vi.resetModules();
});

describe('Postgres connection configuration', () => {
  it('does not create a pool when DATABASE_URL is absent', async () => {
    delete process.env.DATABASE_URL;
    vi.resetModules();
    const { postgres } = await import('../src/postgres.js');
    expect(postgres).toBeNull();
  });

  it('exports the connection manager when a database URL is present', async () => {
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/relapse';
    vi.resetModules();
    const { postgres, Postgres } = await import('../src/postgres.js');
    expect(postgres).toBeInstanceOf(Postgres);
    await postgres?.close();
  });
});
