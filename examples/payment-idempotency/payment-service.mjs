#!/usr/bin/env node
/**
 * payments-gateway — an isolated payment service with a real duplicate-charge bug.
 *
 * This is a CONTROLLED REPRODUCTION for the Relapse real-world demo. It is not
 * production software and it must never be deployed facing real customers.
 *
 * The bug is realistic: a payment request writes a pending charge, then calls
 * the card processor. The processor authorizes the charge but the response is
 * lost to a timeout. The client retries with the same idempotency key. The
 * buggy handler does not reuse the pending charge and does not send the client
 * key to the processor, so the retry writes a second charge and authorizes it
 * again. The customer is charged twice.
 *
 * Everything here is real inside the isolated environment:
 *   - real PostgreSQL (embedded by default, or DEMO_DATABASE_URL)
 *   - real charge rows and real processor authorization rows
 *   - a real restart (in-memory timeout state cleared; bug remains)
 *   - a real fixed build (one charge per idempotency key, unique index, the
 *     client key is sent to the processor so the authorization is reused)
 *
 * The two remediation actions the demo drives are:
 *   restart_service          restart the service (clears memory; bug remains)
 *   fix_charge_idempotency   deploy the fixed handler and unique index
 */
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import postgres from 'postgres';

export class ProcessorTimeoutError extends Error {
  constructor(orderId) {
    super(`payment processor timeout for order ${orderId}: no response within 2000 ms (the authorization may have completed)`);
    this.name = 'ProcessorTimeoutError';
    this.code = 'PROCESSOR_TIMEOUT';
  }
}

/** The card processor. First attempt per order times out after authorizing; later attempts return the stored authorization. */
class CardProcessor {
  constructor() {
    this.timedOutOrders = new Set();
  }

  reset() {
    this.timedOutOrders.clear();
  }

  /** Authorize a charge. The idempotency key is the processor-side dedupe key. */
  async charge(admin, { processorKey, orderId, amountCents }) {
    await admin`
      insert into processor_authorizations (idempotency_key, order_id, amount_cents)
      values (${processorKey}, ${orderId}, ${amountCents})
      on conflict (idempotency_key) do nothing
    `;
    if (!this.timedOutOrders.has(orderId)) {
      // The processor authorized the charge, then the response was lost.
      this.timedOutOrders.add(orderId);
      throw new ProcessorTimeoutError(orderId);
    }
    const [row] = await admin`
      select id, idempotency_key, authorized_at from processor_authorizations where idempotency_key = ${processorKey}
    `;
    return { authorizationId: row.id, processorKey: row.idempotency_key, authorizedAt: row.authorized_at };
  }
}

export class PaymentService {
  /**
   * @param {object} options
   * @param {string} options.databaseUrl
   * @param {string} [options.version] release version reported to Relapse
   */
  constructor({ databaseUrl, version = 'v2', applicationName = 'payments-gateway-demo' }) {
    this.databaseUrl = databaseUrl;
    this.version = version;
    this.applicationName = applicationName;
    this.mode = 'leaky';
    this.totals = { ok: 0, timeout: 0, failed: 0 };
    this.processor = new CardProcessor();
    this.sql = null;
    this.admin = null;
  }

  #makePool() {
    return postgres(this.databaseUrl, {
      max: 5,
      idle_timeout: 20,
      connect_timeout: 10,
      connection: { application_name: this.applicationName },
    });
  }

  async start() {
    this.admin = postgres(this.databaseUrl, {
      max: 1,
      idle_timeout: 20,
      connect_timeout: 10,
      connection: { application_name: `${this.applicationName}-inspector` },
    });
    await this.#setupSchema();
    this.sql = this.#makePool();
  }

  async #setupSchema() {
    await this.admin`
      create table if not exists charges (
        id serial primary key,
        order_id text not null,
        idempotency_key text not null,
        amount_cents integer not null,
        status text not null,
        created_at timestamptz not null default now()
      )
    `;
    await this.admin`
      create table if not exists processor_authorizations (
        id serial,
        idempotency_key text primary key,
        order_id text not null,
        amount_cents integer not null,
        authorized_at timestamptz not null default now()
      )
    `;
  }

  /**
   * The buggy handler. It inserts a new charge on every attempt, leaves the
   * pending row when the processor times out, and generates a fresh processor
   * key per attempt, so a client retry authorizes a second charge.
   */
  async #payLeaky({ orderId, idempotencyKey, amountCents }) {
    const [charge] = await this.sql`
      insert into charges (order_id, idempotency_key, amount_cents, status)
      values (${orderId}, ${idempotencyKey}, ${amountCents}, 'pending')
      returning id
    `;
    const processorKey = `${idempotencyKey}:attempt-${charge.id}`;
    try {
      await this.processor.charge(this.admin, { processorKey, orderId, amountCents });
    } catch (error) {
      if (error instanceof ProcessorTimeoutError) {
        this.totals.timeout += 1;
        return { status: 504, error: error.message, code: error.code, chargeId: charge.id, statusAfter: 'pending' };
      }
      throw error;
    }
    await this.sql`update charges set status = 'captured' where id = ${charge.id}`;
    this.totals.ok += 1;
    return { status: 200, chargeId: charge.id, orderId, amountCents, statusAfter: 'captured' };
  }

  /**
   * The fixed handler. One charge per idempotency key: an existing captured
   * charge is returned as-is, an existing pending charge is completed with the
   * same processor key, and a new request inserts one row and calls the
   * processor with the client's key (the processor deduplicates it).
   */
  async #payFixed({ orderId, idempotencyKey, amountCents }) {
    const inserted = await this.sql`
      insert into charges (order_id, idempotency_key, amount_cents, status)
      values (${orderId}, ${idempotencyKey}, ${amountCents}, 'pending')
      on conflict (idempotency_key) do nothing
      returning id
    `;
    const [charge] = inserted.length
      ? inserted
      : await this.sql`select id, status from charges where idempotency_key = ${idempotencyKey}`;
    if (!charge) throw new Error('charge row is missing after idempotent insert');
    const [current] = await this.sql`select id, status, order_id, amount_cents from charges where id = ${charge.id}`;
    if (current.status === 'captured') {
      this.totals.ok += 1;
      return { status: 200, chargeId: current.id, orderId, amountCents, statusAfter: 'captured', reused: true };
    }
    try {
      await this.processor.charge(this.admin, { processorKey: idempotencyKey, orderId, amountCents });
    } catch (error) {
      if (error instanceof ProcessorTimeoutError) {
        this.totals.timeout += 1;
        return { status: 504, error: error.message, code: error.code, chargeId: current.id, statusAfter: 'pending' };
      }
      throw error;
    }
    await this.sql`update charges set status = 'captured' where id = ${current.id}`;
    this.totals.ok += 1;
    return { status: 200, chargeId: current.id, orderId, amountCents, statusAfter: 'captured' };
  }

  /** Run one payment. Returns an HTTP-style result instead of throwing. */
  async pay({ orderId, idempotencyKey, amountCents = 2500 }) {
    if (!orderId || !idempotencyKey) return { status: 422, error: 'orderId and idempotencyKey are required' };
    try {
      return this.mode === 'fixed'
        ? await this.#payFixed({ orderId, idempotencyKey, amountCents })
        : await this.#payLeaky({ orderId, idempotencyKey, amountCents });
    } catch (error) {
      this.totals.failed += 1;
      return { status: 500, error: error instanceof Error ? error.message : String(error) };
    }
  }

  health() {
    return { service: 'payments-gateway', version: this.version, mode: this.mode, totals: { ...this.totals } };
  }

  /** Real database evidence: orders with more than one charge, plus authorization counts. */
  async inspectDuplicates() {
    const rows = await this.admin`
      select order_id, count(*)::int as charges, count(distinct idempotency_key)::int as distinct_keys,
             count(*) filter (where status = 'captured')::int as captured
      from charges
      group by order_id
      having count(*) > 1
      order by order_id
    `;
    const [chargeTotals] = await this.admin`
      select count(*)::int as total,
             count(*) filter (where status = 'captured')::int as captured,
             count(*) filter (where status = 'pending')::int as pending,
             count(distinct order_id)::int as orders
      from charges
    `;
    const [authTotals] = await this.admin`
      select count(*)::int as total, count(distinct order_id)::int as orders
      from processor_authorizations
    `;
    return {
      duplicateOrders: rows.map((row) => ({
        orderId: row.order_id,
        charges: Number(row.charges),
        distinctKeys: Number(row.distinct_keys),
        captured: Number(row.captured),
      })),
      duplicateCharges: rows.reduce((sum, row) => sum + Number(row.charges) - 1, 0),
      totals: {
        charges: Number(chargeTotals.total),
        captured: Number(chargeTotals.captured),
        pending: Number(chargeTotals.pending),
        orders: Number(chargeTotals.orders),
        authorizations: Number(authTotals.total),
        authorizedOrders: Number(authTotals.orders),
      },
    };
  }

  /** Real database evidence scoped to one batch of orders (by order id prefix). */
  async inspectOrders(prefix) {
    const pattern = `${prefix}%`;
    const rows = await this.admin`
      select order_id, count(*)::int as charges, count(distinct idempotency_key)::int as distinct_keys,
             count(*) filter (where status = 'captured')::int as captured
      from charges
      where order_id like ${pattern}
      group by order_id
      order by order_id
    `;
    const [auth] = await this.admin`
      select count(*)::int as total from processor_authorizations where order_id like ${pattern}
    `;
    return {
      orders: rows.length,
      charges: rows.reduce((sum, row) => sum + Number(row.charges), 0),
      captured: rows.reduce((sum, row) => sum + Number(row.captured), 0),
      duplicateOrders: rows.filter((row) => Number(row.charges) > 1).length,
      duplicateCharges: rows.reduce((sum, row) => sum + Number(row.charges) - 1, 0),
      authorizations: Number(auth.total),
    };
  }

  /**
   * Deploy a build. Closing the old pool ends in-flight work. The fixed build
   * removes duplicate rows left by the bug (keeps the earliest row per
   * idempotency key) and enforces a unique index. The leaky rollback drops the
   * index so the bug can return.
   */
  async deploy({ mode }) {
    if (mode !== 'leaky' && mode !== 'fixed') throw new Error('deploy mode must be "leaky" or "fixed"');
    if (this.sql) await this.sql.end({ timeout: 1 }).catch(() => {});
    if (mode === 'fixed') {
      await this.admin`
        with ranked as (
          select id, row_number() over (partition by idempotency_key order by created_at, id) as rn
          from charges
        )
        delete from charges where id in (select id from ranked where rn > 1)
      `;
      await this.admin`create unique index if not exists charges_idempotency_key_uq on charges (idempotency_key)`;
    } else {
      await this.admin`drop index if exists charges_idempotency_key_uq`;
    }
    this.mode = mode;
    this.processor.reset();
    this.sql = this.#makePool();
    return this.health();
  }

  /** Restart the service without changing the deployed code. */
  async restart() {
    return this.deploy({ mode: this.mode });
  }

  /** Clear demo data before an arm starts. Isolation for the experiment only. */
  async resetData() {
    await this.admin`truncate charges, processor_authorizations restart identity`;
    this.processor.reset();
    this.totals = { ok: 0, timeout: 0, failed: 0 };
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
      if (req.method === 'GET' && url.pathname === '/diagnostics') return send(200, await service.inspectDuplicates());
      if (req.method === 'POST' && url.pathname === '/pay') {
        const body = await readJson(req);
        const result = await service.pay(body);
        return send(result.status, result);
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
  const { startPostgres } = await import('../checkout-api/postgres-env.mjs');
  const port = Number(process.env.DEMO_PORT ?? 8790);
  const embedded = process.env.DEMO_DATABASE_URL
    ? null
    : await startPostgres({ port: Number(process.env.DEMO_PG_PORT ?? 55442), database: 'payment_demo' });
  const databaseUrl = process.env.DEMO_DATABASE_URL ?? embedded.url;
  const service = new PaymentService({ databaseUrl });
  await service.start();
  const server = createHttpServer(service);
  server.listen(port, '127.0.0.1', () => {
    console.log(`payments-gateway demo on http://127.0.0.1:${port} (PostgreSQL on ${embedded ? `127.0.0.1:${embedded.port}` : 'DEMO_DATABASE_URL'})`);
    console.log('Local isolated reproduction only. Routes: POST /pay, GET /health, GET /diagnostics, POST /admin/restart, POST /admin/deploy');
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
