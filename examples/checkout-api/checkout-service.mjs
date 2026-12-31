#!/usr/bin/env node
/**
 * checkout-api — an isolated checkout service with a real PostgreSQL connection leak.
 *
 * This is a CONTROLLED REPRODUCTION for the Relapse real-world demo. It is not
 * production software and it must never be deployed facing real customers.
 *
 * The bug is realistic: a checkout reserves a database connection, runs a
 * transaction, and returns early on the "expired discount code" error path
 * without releasing the connection. During a sale, repeated expired promo codes
 * hold every connection in the pool. Normal checkouts then wait for a free
 * connection and time out.
 *
 * Everything here is real inside the isolated environment:
 *   - real PostgreSQL (embedded by default, or DEMO_DATABASE_URL)
 *   - a real connection pool
 *   - a real reserved connection that is not released
 *   - a real restart (pool recreated) and a real fixed build (release in finally)
 *
 * The two remediation actions the demo drives are:
 *   restart_service    restart the service (recreates the pool; bug remains)
 *   fix_connection_leak deploy the fixed checkout handler (releases in finally)
 */
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import postgres from 'postgres';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class PoolExhaustedError extends Error {
  constructor(max, waitedMs) {
    super(`connection pool exhausted (${max}/${max} connections in use; no connection became free within ${waitedMs} ms)`);
    this.name = 'PoolExhaustedError';
    this.code = 'POOL_EXHAUSTED';
  }
}

export class CheckoutService {
  /**
   * @param {object} options
   * @param {string} options.databaseUrl
   * @param {number} [options.poolMax] connection pool size
   * @param {number} [options.acquireTimeoutMs] how long a checkout waits for a free connection
   * @param {string} [options.version] release version reported to Relapse
   */
  constructor({ databaseUrl, poolMax = 5, acquireTimeoutMs = 900, version = 'v2', applicationName = 'checkout-api-demo' }) {
    this.databaseUrl = databaseUrl;
    this.poolMax = poolMax;
    this.acquireTimeoutMs = acquireTimeoutMs;
    this.version = version;
    this.applicationName = applicationName;
    this.mode = 'leaky';
    this.inUse = 0;
    this.leaked = 0;
    this.totals = { ok: 0, failed: 0 };
    this.sql = null;
    this.admin = null;
  }

  #makePool() {
    return postgres(this.databaseUrl, {
      max: this.poolMax,
      idle_timeout: 20,
      connect_timeout: 10,
      connection: { application_name: this.applicationName },
    });
  }

  #makeAdmin() {
    // A separate one-connection pool, so diagnostics still work when the
    // application pool is fully exhausted.
    return postgres(this.databaseUrl, {
      max: 1,
      idle_timeout: 20,
      connect_timeout: 10,
      connection: { application_name: `${this.applicationName}-inspector` },
    });
  }

  async start() {
    this.admin = this.#makeAdmin();
    await this.#setupSchema();
    this.sql = this.#makePool();
    this.inUse = 0;
    this.leaked = 0;
  }

  async #setupSchema() {
    await this.admin`
      create table if not exists products (
        id integer primary key,
        name text not null,
        price_cents integer not null
      )
    `;
    await this.admin`
      insert into products (id, name, price_cents)
      values (1, 'Sale sneakers', 4999)
      on conflict (id) do nothing
    `;
    await this.admin`
      create table if not exists discount_codes (
        code text primary key,
        expires_at timestamptz not null
      )
    `;
    await this.admin`
      insert into discount_codes (code, expires_at)
      values ('EXPIRED', '2020-01-01T00:00:00Z')
      on conflict (code) do nothing
    `;
    await this.admin`
      create table if not exists orders (
        id serial primary key,
        product_id integer not null references products(id),
        quantity integer not null,
        total_cents integer not null,
        discount_code text,
        created_at timestamptz not null default now()
      )
    `;
  }

  /** Wait for a free pool slot, then reserve a real PostgreSQL connection. */
  async acquire() {
    const started = Date.now();
    while (this.inUse >= this.poolMax) {
      if (Date.now() - started >= this.acquireTimeoutMs) {
        throw new PoolExhaustedError(this.poolMax, Date.now() - started);
      }
      await sleep(25);
    }
    this.inUse += 1;
    try {
      return await this.sql.reserve();
    } catch (error) {
      this.inUse -= 1;
      throw error;
    }
  }

  async #transaction(conn, discountCode, rollbackOnExpired) {
    await conn.unsafe('BEGIN');
    try {
      const [product] = await conn`select id, price_cents from products where id = 1`;
      if (!product) throw new Error('product catalog is empty');
      if (discountCode) {
        const [code] = await conn`select code, expires_at from discount_codes where code = ${discountCode}`;
        if (!code || new Date(code.expires_at).getTime() < Date.now()) {
          if (rollbackOnExpired) await conn.unsafe('ROLLBACK');
          return { expiredDiscount: true };
        }
      }
      const [order] = await conn`
        insert into orders (product_id, quantity, total_cents, discount_code)
        values (1, 1, ${product.price_cents}, ${discountCode ?? null})
        returning id
      `;
      await conn.unsafe('COMMIT');
      return { status: 200, orderId: order.id };
    } catch (error) {
      try {
        await conn.unsafe('ROLLBACK');
      } catch {
        /* the transaction is already gone */
      }
      return { error };
    }
  }

  /**
   * The buggy handler. On the expired-discount error path it returns before
   * releasing the reserved connection, so each such request leaks one pool slot.
   */
  async #checkoutLeaky(discountCode) {
    const conn = await this.acquire();
    const result = await this.#transaction(conn, discountCode, false);
    if (result.expiredDiscount) {
      // BUG: the error path returns before rollback and before conn.release().
      // The connection stays open and idle in transaction, holding a pool slot.
      this.leaked += 1;
      this.totals.failed += 1;
      return { status: 409, error: 'discount code expired or unknown' };
    }
    conn.release();
    this.inUse -= 1;
    if (result.error) {
      this.totals.failed += 1;
      throw result.error;
    }
    this.totals.ok += 1;
    return { status: 200, orderId: result.orderId };
  }

  /** The fixed handler: every path, including the error path, releases in finally. */
  async #checkoutFixed(discountCode) {
    const conn = await this.acquire();
    try {
      const result = await this.#transaction(conn, discountCode, true);
      if (result.expiredDiscount) {
        this.totals.failed += 1;
        return { status: 409, error: 'discount code expired or unknown' };
      }
      if (result.error) {
        this.totals.failed += 1;
        throw result.error;
      }
      this.totals.ok += 1;
      return { status: 200, orderId: result.orderId };
    } finally {
      conn.release();
      this.inUse -= 1;
    }
  }

  /** Run one checkout. Throws PoolExhaustedError when no connection is free. */
  async checkout({ discountCode } = {}) {
    try {
      return this.mode === 'fixed' ? await this.#checkoutFixed(discountCode) : await this.#checkoutLeaky(discountCode);
    } catch (error) {
      if (error instanceof PoolExhaustedError) this.totals.failed += 1;
      throw error;
    }
  }

  health() {
    return {
      service: 'checkout-api',
      version: this.version,
      mode: this.mode,
      pool: {
        max: this.poolMax,
        inUse: this.inUse,
        available: Math.max(0, this.poolMax - this.inUse),
        leaked: this.leaked,
      },
      totals: { ...this.totals },
    };
  }

  /**
   * Real database evidence: connections this service currently holds in
   * PostgreSQL, grouped by state, with a sample query.
   */
  async inspectConnections() {
    const rows = await this.admin`
      select
        coalesce(state, 'unknown') as state,
        count(*)::int as connections,
        string_agg(distinct left(coalesce(query, ''), 120), ' | ') as sample_query
      from pg_stat_activity
      where datname = current_database()
        and application_name = ${this.applicationName}
      group by state
      order by connections desc
    `;
    const total = rows.reduce((sum, row) => sum + Number(row.connections), 0);
    return {
      total,
      rows: rows.map((row) => ({
        state: row.state,
        connections: Number(row.connections),
        sampleQuery: String(row.sample_query ?? '').trim(),
      })),
    };
  }

  /**
   * Deploy a build. Closing the old pool with a short timeout closes every
   * connection it holds, including leaked ones, like restarting the process.
   * mode 'leaky' is the buggy release; mode 'fixed' releases in finally.
   */
  async deploy({ mode }) {
    if (mode !== 'leaky' && mode !== 'fixed') throw new Error('deploy mode must be "leaky" or "fixed"');
    if (this.sql) await this.sql.end({ timeout: 1 }).catch(() => {});
    this.mode = mode;
    this.sql = this.#makePool();
    this.inUse = 0;
    this.leaked = 0;
    return this.health();
  }

  /** Restart the service without changing the deployed code. */
  async restart() {
    return this.deploy({ mode: this.mode });
  }

  async close() {
    if (this.sql) await this.sql.end({ timeout: 1 }).catch(() => {});
    if (this.admin) await this.admin.end({ timeout: 1 }).catch(() => {});
  }
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 64 * 1024) reject(new Error('request body too large'));
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

/** A tiny local HTTP face for the demo service. Bind to 127.0.0.1 only. */
export function createHttpServer(service) {
  return createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/health') return send(200, service.health());
      if (req.method === 'GET' && url.pathname === '/diagnostics') return send(200, await service.inspectConnections());
      if (req.method === 'POST' && url.pathname === '/checkout') {
        const body = await readJson(req);
        try {
          const result = await service.checkout(body);
          return send(result.status, result);
        } catch (error) {
          const status = error instanceof PoolExhaustedError ? 503 : 500;
          return send(status, { error: error instanceof Error ? error.message : String(error), code: error?.code ?? 'CHECKOUT_FAILED' });
        }
      }
      if (req.method === 'POST' && url.pathname === '/admin/restart') return send(200, await service.restart());
      if (req.method === 'POST' && url.pathname === '/admin/deploy') {
        const body = await readJson(req);
        return send(200, await service.deploy({ mode: body.mode }));
      }
      return send(404, { error: 'not found' });
    } catch (error) {
      return send(500, { error: error instanceof Error ? error.message : String(error) });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { startPostgres } = await import('./postgres-env.mjs');
  const port = Number(process.env.DEMO_PORT ?? 8788);
  const embedded = process.env.DEMO_DATABASE_URL
    ? null
    : await startPostgres({ port: Number(process.env.DEMO_PG_PORT ?? 55440), verbose: process.env.DEMO_PG_VERBOSE === '1' });
  const databaseUrl = process.env.DEMO_DATABASE_URL ?? embedded.url;
  const service = new CheckoutService({ databaseUrl });
  await service.start();
  const server = createHttpServer(service);
  server.listen(port, '127.0.0.1', () => {
    console.log(`checkout-api demo on http://127.0.0.1:${port} (PostgreSQL on ${embedded ? `127.0.0.1:${embedded.port}` : 'DEMO_DATABASE_URL'})`);
    console.log('Local isolated reproduction only. Routes: POST /checkout, GET /health, GET /diagnostics, POST /admin/restart, POST /admin/deploy');
  });
  const shutdown = async () => {
    server.close();
    await service.close();
    if (embedded) await embedded.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
