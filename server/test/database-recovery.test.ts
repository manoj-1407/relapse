import { describe, expect, it } from 'vitest';
import { Context } from '../src/context.js';
import { classifyDatabaseError, type Database } from '../src/database.js';

/** A minimal database double whose initialization can fail on demand. */
function flakyDatabase() {
  const db = {
    ready: false,
    error: null as string | null,
    attempts: 0,
    failNext: 0,
    async initialize() {
      db.attempts += 1;
      if (db.failNext > 0) {
        db.failNext -= 1;
        db.ready = false;
        db.error = 'connect ECONNREFUSED 127.0.0.1:5432';
        throw new Error(db.error);
      }
      db.ready = true;
      db.error = null;
    },
    async loadSession() {
      return null;
    },
  };
  return db;
}

describe('PostgreSQL error classification', () => {
  it('maps errors to safe, non-sensitive categories', () => {
    expect(classifyDatabaseError('PostgreSQL schema is not initialized. Run the migration command with a migration-role connection.')).toBe('schema');
    expect(classifyDatabaseError('DATABASE_URL must use a non-owner, non-superuser role without BYPASSRLS.')).toBe('role');
    expect(classifyDatabaseError('The relapse_app role must exist, be NOLOGIN, and have NOBYPASSRLS.')).toBe('role');
    expect(classifyDatabaseError('Relapse demo workspace is missing. Apply all database migrations.')).toBe('workspace');
    expect(classifyDatabaseError('password authentication failed for user "relapse_runtime"')).toBe('authentication');
    expect(classifyDatabaseError('permission denied for table incidents')).toBe('permission');
    expect(classifyDatabaseError('connect ECONNREFUSED 10.0.0.5:5432')).toBe('connection-refused');
    expect(classifyDatabaseError('connect ETIMEDOUT while connecting')).toBe('timeout');
    expect(classifyDatabaseError('getaddrinfo ENOTFOUND db.example.invalid')).toBe('dns');
    expect(classifyDatabaseError('self-signed certificate in certificate chain')).toBe('tls');
    expect(classifyDatabaseError('something else entirely')).toBe('other');
  });
});

describe('PostgreSQL initialization recovery', () => {
  it('retries after a transient startup failure and recovers without a restart', async () => {
    const db = flakyDatabase();
    db.failNext = 1;
    const ctx = new Context({ database: db as unknown as Database });
    expect(await ctx.retryDatabase()).toBe(false);
    expect(db.attempts).toBe(1);
    expect(db.ready).toBe(false);
    expect(await ctx.retryDatabase()).toBe(true);
    expect(db.attempts).toBe(2);
    expect(db.ready).toBe(true);
    // Once ready, further calls do not touch the database again.
    expect(await ctx.retryDatabase()).toBe(true);
    expect(db.attempts).toBe(2);
  });

  it('shares one in-flight attempt and honours the retry cooldown', async () => {
    const db = flakyDatabase();
    db.failNext = 1;
    const ctx = new Context({ database: db as unknown as Database });
    const [a, b] = await Promise.all([ctx.retryDatabase(15_000), ctx.retryDatabase(15_000)]);
    expect(a).toBe(false);
    expect(b).toBe(false);
    expect(db.attempts).toBe(1);
    // Still inside the cooldown: no new attempt.
    expect(await ctx.retryDatabase(15_000)).toBe(false);
    expect(db.attempts).toBe(1);
    // Cooldown of zero allows the next attempt, which succeeds.
    expect(await ctx.retryDatabase()).toBe(true);
    expect(db.attempts).toBe(2);
  });
});
