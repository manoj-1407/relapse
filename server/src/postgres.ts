import { Pool, type PoolClient } from 'pg';
import { config } from './config.js';

export interface DatabaseHealth {
  configured: boolean;
  connected: boolean;
}

export class Postgres {
  private readonly pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      max: 5,
      min: 0,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 10_000,
      query_timeout: 12_000,
      ssl: config.database.ssl ? { rejectUnauthorized: true } : undefined,
      application_name: 'relapse',
    });
    this.pool.on('error', (error) => {
      console.error('[postgres] idle client error', error.message);
    });
  }

  async health(): Promise<DatabaseHealth> {
    try {
      await this.pool.query('SELECT 1');
      return { configured: true, connected: true };
    } catch {
      return { configured: true, connected: false };
    }
  }

  async query<T extends Record<string, unknown> = Record<string, unknown>>(sql: string, values: unknown[] = []) {
    return this.pool.query<T>(sql, values);
  }

  async transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export const postgres = config.database.url ? new Postgres(config.database.url) : null;
